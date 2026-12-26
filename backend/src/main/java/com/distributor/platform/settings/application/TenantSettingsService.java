package com.distributor.platform.settings.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.ETags;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Settings of the calling tenant: one row, versioned for If-Match, every change audited. */
@Service
public class TenantSettingsService {

  /** The settings with their ETag version. */
  public record Settings(long version, ObjectNode body) {}

  private static final Pattern PREFIX = Pattern.compile("^[A-Z0-9]{1,6}$");
  private static final Set<String> ALLOWED =
      Set.of(
          "creditCheckEnabled",
          "creditNoteNoPrefix",
          "fiscalYearStartMonth",
          "goLiveDate",
          "invoiceNoPrefix",
          "manualDiscountCapBps",
          "orderNoPrefix",
          "portalShowBalance",
          "pricesIncludeTax",
          "returnWindowDays",
          "smsDailyCap",
          "smsOnDispatch");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final AuditWriter audit;

  public TenantSettingsService(JdbcClient jdbc, JsonMapper json, AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.audit = audit;
  }

  @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_READ + "')")
  @Transactional(readOnly = true)
  public Settings get() {
    return load(false);
  }

  @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_MANAGE + "')")
  @Transactional
  public Settings update(@Nullable String ifMatch, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Settings current = load(true);
    ETags.requireMatch(ifMatch, current.version());
    Map<String, @Nullable Object> columns = parse(body);
    if (columns.isEmpty()) {
      throw ApiException.validation(
          FieldError.atPointer("", "REQUIRED", "Send at least one setting."));
    }
    StringBuilder set =
        new StringBuilder("updated_at = now(), updated_by = :actor, version = version + 1");
    Map<String, @Nullable Object> params = new LinkedHashMap<>(columns);
    params.put("actor", caller.id());
    columns
        .keySet()
        .forEach(column -> set.append(", ").append(column).append(" = :").append(column));
    jdbc.sql("UPDATE core.tenant_settings SET " + set).params(params).update();
    Settings updated = load(false);
    Map<String, @Nullable Object> before = new LinkedHashMap<>();
    Map<String, @Nullable Object> after = new LinkedHashMap<>();
    for (String name : body.propertyNames()) {
      before.put(name, valueOf(current.body().get(name)));
      after.put(name, valueOf(updated.body().get(name)));
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "tenant_settings.updated",
        "tenant_settings",
        caller.tenantId() == null ? caller.id() : caller.tenantId(),
        before,
        after,
        null,
        null);
    return updated;
  }

  private static @Nullable Object valueOf(@Nullable JsonNode node) {
    if (node == null || node.isNull()) {
      return null;
    }
    if (node.isBoolean()) {
      return node.asBoolean();
    }
    if (node.isIntegralNumber()) {
      return node.asLong();
    }
    return node.asString();
  }

  private Map<String, @Nullable Object> parse(JsonNode body) {
    List<FieldError> errors = new ArrayList<>();
    Map<String, @Nullable Object> out = new LinkedHashMap<>();
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_FORMAT", "Send a JSON object."));
    }
    for (String name : body.propertyNames()) {
      JsonNode value = body.get(name);
      String at = "/" + name;
      if (!ALLOWED.contains(name)) {
        errors.add(FieldError.atPointer(at, "UNKNOWN_PROPERTY", null));
        continue;
      }
      switch (name) {
        case "creditCheckEnabled" -> bool(value, at, "credit_check_enabled", out, errors);
        case "portalShowBalance" -> bool(value, at, "retailer_balance_visible", out, errors);
        case "pricesIncludeTax" -> bool(value, at, "prices_include_tax", out, errors);
        case "smsOnDispatch" -> bool(value, at, "dispatch_sms_enabled", out, errors);
        case "creditNoteNoPrefix" -> prefix(value, at, "credit_note_no_prefix", out, errors);
        case "invoiceNoPrefix" -> prefix(value, at, "invoice_no_prefix", out, errors);
        case "orderNoPrefix" -> prefix(value, at, "order_no_prefix", out, errors);
        case "fiscalYearStartMonth" ->
            number(value, at, "fiscal_year_start_month", 1, 12, out, errors);
        case "returnWindowDays" -> number(value, at, "return_window_days", 0, 365, out, errors);
        case "smsDailyCap" -> number(value, at, "sms_daily_cap_count", 0, 10_000_000, out, errors);
        case "manualDiscountCapBps" -> {
          if (number(value, at, "max_manual_discount_pct", 0, 10000, out, errors)) {
            out.put(
                "max_manual_discount_pct",
                BigDecimal.valueOf(value.asLong())
                    .movePointLeft(2)
                    .setScale(2, RoundingMode.UNNECESSARY));
          }
        }
        case "goLiveDate" -> {
          if (value.isNull()) {
            out.put("go_live_date", null);
          } else {
            try {
              out.put("go_live_date", LocalDate.parse(value.asString()));
            } catch (DateTimeParseException e) {
              errors.add(FieldError.atPointer(at, "INVALID_FORMAT", "Use a date like 2027-01-31."));
            }
          }
        }
        default -> errors.add(FieldError.atPointer(at, "UNKNOWN_PROPERTY", null));
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    return out;
  }

  private static void bool(
      JsonNode value,
      String at,
      String column,
      Map<String, @Nullable Object> out,
      List<FieldError> errors) {
    if (!value.isBoolean()) {
      errors.add(FieldError.atPointer(at, "INVALID_FORMAT", "Use true or false."));
    } else {
      out.put(column, value.asBoolean());
    }
  }

  private static void prefix(
      JsonNode value,
      String at,
      String column,
      Map<String, @Nullable Object> out,
      List<FieldError> errors) {
    if (!value.isString() || !PREFIX.matcher(value.asString()).matches()) {
      errors.add(
          FieldError.atPointer(at, "INVALID_FORMAT", "Use 1 to 6 capital letters or digits."));
    } else {
      out.put(column, value.asString());
    }
  }

  private static boolean number(
      JsonNode value,
      String at,
      String column,
      long min,
      long max,
      Map<String, @Nullable Object> out,
      List<FieldError> errors) {
    if (!value.isIntegralNumber()) {
      errors.add(FieldError.atPointer(at, "INVALID_FORMAT", "Use a whole number."));
      return false;
    }
    long n = value.asLong();
    if (n < min) {
      errors.add(FieldError.atPointer(at, "MIN_VALUE", null));
      return false;
    }
    if (n > max) {
      errors.add(FieldError.atPointer(at, "MAX_VALUE", null));
      return false;
    }
    out.put(column, (int) n);
    return true;
  }

  private Settings load(boolean lock) {
    return jdbc.sql(
            "SELECT t.name, t.country_code, t.time_zone, t.default_currency, s.*,"
                + " (SELECT id FROM core.price_lists WHERE is_default AND status = 'ACTIVE') AS default_price_list_id"
                + " FROM core.tenant_settings s JOIN core.tenants t ON t.id = s.tenant_id"
                + (lock ? " FOR UPDATE OF s" : ""))
        .query(this::map)
        .single();
  }

  private Settings map(ResultSet rs, int row) throws SQLException {
    ObjectNode node = json.createObjectNode();
    node.put("name", rs.getString("name"));
    node.put("countryCode", rs.getString("country_code"));
    node.put("timeZone", rs.getString("time_zone"));
    node.put("currency", rs.getString("default_currency"));
    java.sql.Date live = rs.getDate("go_live_date");
    if (live == null) {
      node.putNull("goLiveDate");
    } else {
      node.put("goLiveDate", live.toLocalDate().toString());
    }
    node.put(
        "manualDiscountCapBps",
        rs.getBigDecimal("max_manual_discount_pct").movePointRight(2).intValueExact());
    node.put("pricesIncludeTax", rs.getBoolean("prices_include_tax"));
    node.put("portalShowBalance", rs.getBoolean("retailer_balance_visible"));
    node.put("smsOnDispatch", rs.getBoolean("dispatch_sms_enabled"));
    node.put("creditCheckEnabled", rs.getBoolean("credit_check_enabled"));
    node.put("returnWindowDays", rs.getInt("return_window_days"));
    node.put("smsDailyCap", rs.getInt("sms_daily_cap_count"));
    node.put("orderNoPrefix", rs.getString("order_no_prefix"));
    node.put("invoiceNoPrefix", rs.getString("invoice_no_prefix"));
    node.put("creditNoteNoPrefix", rs.getString("credit_note_no_prefix"));
    node.put("fiscalYearStartMonth", rs.getInt("fiscal_year_start_month"));
    String list = rs.getString("default_price_list_id");
    if (list == null) {
      node.putNull("defaultPriceListId");
    } else {
      node.put("defaultPriceListId", list);
    }
    long version = rs.getLong("version");
    node.put("version", version);
    return new Settings(version, node);
  }
}
