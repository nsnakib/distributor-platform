package com.distributor.platform.settings.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.tenant.TenantContext;
import java.time.Clock;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Onboarding checklist and the go-live flag (BE-7.06; D6, D36). The checklist reads the data the
 * tenant has already set up; going live sets the date after which opening stock and opening
 * balances can no longer be imported.
 */
@Service
public class OnboardingService {

  private record Step(String key, boolean required, String sql) {}

  private static final List<Step> STEPS =
      List.of(
          new Step(
              "WAREHOUSE", true, "SELECT count(*) FROM core.warehouses WHERE status = 'ACTIVE'"),
          new Step("PRODUCTS", true, "SELECT count(*) FROM core.products WHERE status = 'ACTIVE'"),
          new Step(
              "PRICE_LIST", true, "SELECT count(*) FROM core.price_lists WHERE status = 'ACTIVE'"),
          new Step("ROUTES", true, "SELECT count(*) FROM core.routes WHERE status = 'ACTIVE'"),
          new Step(
              "RETAILERS", true, "SELECT count(*) FROM core.retailers WHERE status = 'ACTIVE'"),
          new Step(
              "TEAM",
              false,
              "SELECT count(*) - 1 FROM core.users WHERE status IN ('ACTIVE','INVITED')"),
          new Step(
              "OPENING_STOCK",
              false,
              "SELECT count(*) FROM core.stock_movements WHERE movement_type = 'OPENING_BALANCE'"),
          new Step(
              "OPENING_BALANCES",
              false,
              "SELECT count(*) FROM core.receivable_entries WHERE entry_type = 'OPENING_BALANCE'"));

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final AuditWriter audit;
  private final Clock clock;

  public OnboardingService(JdbcClient jdbc, JsonMapper json, AuditWriter audit, Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.audit = audit;
    this.clock = clock;
  }

  @PreAuthorize("hasAuthority('settings.read')")
  @Transactional(readOnly = true)
  public ObjectNode checklist() {
    return build();
  }

  @PreAuthorize("hasAuthority('settings.manage')")
  @Transactional
  public ObjectNode goLive(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    LocalDate date = LocalDate.now(clock);
    if (body.isObject()) {
      for (String name : body.propertyNames()) {
        if (!name.equals("goLiveDate")) {
          throw ApiException.validation(
              FieldError.atPointer("/" + name, "UNKNOWN_FIELD", "This field does not exist."));
        }
      }
      JsonNode value = body.get("goLiveDate");
      if (value != null) {
        try {
          date = LocalDate.parse(value.asString());
        } catch (DateTimeParseException | tools.jackson.core.JacksonException e) {
          throw ApiException.validation(
              FieldError.atPointer("/goLiveDate", "INVALID_FORMAT", "Use a date like 2026-12-01."));
        }
      }
    }
    ObjectNode current = build();
    List<String> missing = new ArrayList<>();
    for (JsonNode step : current.get("steps")) {
      if (step.get("required").asBoolean() && !step.get("done").asBoolean()) {
        missing.add(step.get("key").asString());
      }
    }
    if (!missing.isEmpty()) {
      throw ApiException.withData(ErrorCode.ONBOARDING_INCOMPLETE, Map.of("missingSteps", missing));
    }
    if (!current.get("goLiveDate").isNull()) {
      throw ApiException.validation(
          FieldError.atPointer("", "ALREADY_LIVE", "This business is already live."));
    }
    jdbc.sql(
            "UPDATE core.tenant_settings SET go_live_date = :date, updated_at = now(), updated_by = :actor,"
                + " version = version + 1 WHERE tenant_id = :t")
        .param("date", java.sql.Date.valueOf(date))
        .param("actor", caller.id())
        .param("t", TenantContext.requireTenantId())
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "tenant_settings.went_live",
        "tenant_settings",
        TenantContext.requireTenantId(),
        null,
        Map.of("goLiveDate", date.toString()),
        null,
        null);
    return build();
  }

  private ObjectNode build() {
    ObjectNode node = json.createObjectNode();
    ArrayNode steps = node.putArray("steps");
    boolean ready = true;
    for (Step step : STEPS) {
      long count = Math.max(0, jdbc.sql(step.sql()).query(Long.class).single());
      boolean done = count > 0;
      ObjectNode row = steps.addObject();
      row.put("key", step.key());
      row.put("required", step.required());
      row.put("done", done);
      row.put("count", count);
      if (step.required() && !done) {
        ready = false;
      }
    }
    java.sql.Date live =
        jdbc.sql("SELECT go_live_date FROM core.tenant_settings")
            .query((rs, n) -> rs.getDate(1))
            .optional()
            .orElse(null);
    if (live == null) {
      node.putNull("goLiveDate");
    } else {
      node.put("goLiveDate", live.toLocalDate().toString());
    }
    node.put("live", live != null && !LocalDate.now(clock).isBefore(live.toLocalDate()));
    node.put("readyToGoLive", ready && live == null);
    return node;
  }
}
