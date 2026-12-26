package com.distributor.platform.console.application;

import com.distributor.platform.auth.application.InvitationService;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.tenant.TenantInfo;
import com.distributor.platform.common.web.CursorCodec;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.console.infrastructure.ConsoleDatabase;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.DateTimeException;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Currency;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Tenants of this cell for the platform console (BE-1.06). Reads go through the platform_console
 * role. Creation runs on the app role with the new tenant as the tenant context, so row-level
 * security applies to every row it writes, exactly as for a tenant's own requests.
 */
@Service
public class TenantService {

  /** Subdomains that must never be a tenant: they collide with platform host names. */
  static final Set<String> RESERVED =
      Set.of(
          "www",
          "api",
          "app",
          "shop",
          "console",
          "admin",
          "status",
          "mail",
          "static",
          "assets",
          "cdn",
          "auth",
          "login",
          "help",
          "support",
          "docs",
          "blog",
          "test",
          "demo-reserved");

  /** What the console sends to create a tenant. */
  public record NewTenant(
      String slug,
      String name,
      String country,
      String timeZone,
      String currency,
      @Nullable String locale,
      String plan,
      String ownerEmail,
      String ownerName) {}

  /**
   * Result of a create: the tenant and whether this call created it (false on an idempotent
   * replay).
   */
  public record Created(TenantView tenant, boolean created) {}

  private static final String COLUMNS =
      "id, subdomain, name, country_code, region, cell_id, time_zone, default_currency, locale, plan, status, created_at";

  private final ConsoleDatabase console;
  private final JdbcClient appJdbc;
  private final TransactionTemplate transactions;
  private final InvitationService invitations;
  private final AuditWriter audit;
  private final CursorCodec cursors;
  private final AppProperties.Cell cell;

  public TenantService(
      ConsoleDatabase console,
      JdbcClient appJdbc,
      PlatformTransactionManager transactionManager,
      InvitationService invitations,
      AuditWriter audit,
      CursorCodec cursors,
      AppProperties properties) {
    this.console = console;
    this.appJdbc = appJdbc;
    this.transactions = new TransactionTemplate(transactionManager);
    this.invitations = invitations;
    this.audit = audit;
    this.cursors = cursors;
    this.cell = properties.cell();
  }

  @PreAuthorize("hasAuthority('" + Permissions.PLATFORM_TENANTS_READ + "')")
  public Page<TenantView> list(
      @Nullable String status, @Nullable String q, int limit, @Nullable String cursor) {
    List<?> filters = Arrays.asList(status, q);
    CursorCodec.Position after = cursors.decode(cursor, filters);
    StringBuilder sql = new StringBuilder("SELECT " + COLUMNS + " FROM core.tenants WHERE true");
    Map<String, Object> params = new LinkedHashMap<>();
    if (status != null) {
      sql.append(" AND status = :status");
      params.put("status", status);
    }
    if (q != null && !q.isBlank()) {
      sql.append(" AND (name ILIKE :q OR subdomain::text ILIKE :q)");
      params.put(
          "q", "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
    }
    if (after != null) {
      sql.append(" AND (created_at, id) < (:afterAt, :afterId)");
      params.put("afterAt", after.createdAt().atOffset(java.time.ZoneOffset.UTC));
      params.put("afterId", after.id());
    }
    sql.append(" ORDER BY created_at DESC, id DESC LIMIT :limit");
    params.put("limit", limit + 1);
    List<TenantView> rows =
        new ArrayList<>(
            console.jdbc().sql(sql.toString()).params(params).query(TenantService::map).list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      TenantView last = rows.get(rows.size() - 1);
      next = cursors.encode(new CursorCodec.Position(last.createdAt(), last.id()), filters);
    }
    return new Page<>(List.copyOf(rows), next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PLATFORM_TENANTS_READ + "')")
  public TenantView get(UUID id) {
    return find("id = :value", id).orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND));
  }

  /**
   * Creates the tenant (PROVISIONING), its settings and the first Owner's invitation in one
   * transaction. The Idempotency-Key is stored on the tenant: the same key with the same body
   * returns the same tenant; with another body it is 422 IDEMPOTENCY_KEY_REUSED.
   */
  @PreAuthorize("hasAuthority('" + Permissions.PLATFORM_TENANTS_MANAGE + "')")
  public Created create(
      NewTenant request,
      String idempotencyKey,
      CurrentUser admin,
      @Nullable String ip,
      @Nullable String requestId) {
    String slug = request.slug().toLowerCase(Locale.ROOT);
    String locale = request.locale() == null ? "en" : request.locale();
    byte[] requestHash = hash(request, locale);
    Optional<Existing> existing = findByKey(idempotencyKey);
    if (existing.isPresent()) {
      if (!MessageDigest.isEqual(
          java.util.HexFormat.of().parseHex(existing.get().requestHashHex()), requestHash)) {
        throw new ApiException(ErrorCode.IDEMPOTENCY_KEY_REUSED);
      }
      return new Created(existing.get().tenant(), false);
    }
    validate(slug, request);
    if (find("subdomain = :value", slug).isPresent()) {
      throw ApiException.withData(ErrorCode.CONFLICT_DUPLICATE, Map.of("field", "slug"));
    }
    UUID id = Ids.newId();
    TenantInfo info =
        new TenantInfo(
            id,
            slug,
            request.name().trim(),
            "PROVISIONING",
            cell.id(),
            request.timeZone(),
            request.currency(),
            locale);
    TenantContext.callAs(
        new TenantContext.Values(id, admin.id(), requestId, "platform:" + admin.id()),
        () ->
            transactions.execute(status -> {
              appJdbc
                  .sql(
                      "INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone,"
                          + " default_currency, locale, plan, status, provisioning_key, provisioning_request_hash)"
                          + " VALUES (:id, :name, :slug, :country, :region, :cell, :tz, :currency, :locale, :plan,"
                          + " 'PROVISIONING', :key, :hash)")
                  .param("id", id)
                  .param("name", info.name())
                  .param("slug", slug)
                  .param("country", request.country())
                  .param("region", cell.region())
                  .param("cell", cell.id())
                  .param("tz", request.timeZone())
                  .param("currency", request.currency())
                  .param("locale", locale)
                  .param("plan", request.plan())
                  .param("key", idempotencyKey)
                  .param("hash", requestHash)
                  .update();
              appJdbc
                  .sql("INSERT INTO core.tenant_settings (tenant_id) VALUES (:id)")
                  .param("id", id)
                  .update();
              UUID invitation =
                  invitations.inviteOwner(
                      info, request.ownerEmail(), request.ownerName(), admin.id());
              audit.record(
                  AuditWriter.Actor.platformAdmin(admin.id()),
                  "platform.tenant.created",
                  "tenant",
                  id,
                  null,
                  Map.of("slug", slug, "plan", request.plan(), "ownerInvitationId", invitation),
                  null,
                  ip);
              return id;
            }));
    return new Created(get(id), true);
  }

  private void validate(String slug, NewTenant request) {
    List<FieldError> errors = new ArrayList<>();
    if (RESERVED.contains(slug)) {
      errors.add(FieldError.atPointer("/slug", "INVALID_VALUE", "This address is reserved."));
    }
    try {
      ZoneId.of(request.timeZone());
    } catch (DateTimeException e) {
      errors.add(FieldError.atPointer("/timeZone", "INVALID_VALUE", "Unknown time zone."));
    }
    try {
      Currency.getInstance(request.currency());
    } catch (IllegalArgumentException e) {
      errors.add(FieldError.atPointer("/currency", "INVALID_VALUE", "Unknown currency."));
    }
    if (!Arrays.asList(Locale.getISOCountries()).contains(request.country())) {
      errors.add(FieldError.atPointer("/country", "INVALID_VALUE", "Unknown country."));
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
  }

  private record Existing(TenantView tenant, String requestHashHex) {}

  private Optional<Existing> findByKey(String key) {
    return console
        .jdbc()
        .sql(
            "SELECT "
                + COLUMNS
                + ", provisioning_request_hash FROM core.tenants WHERE provisioning_key = :key")
        .param("key", key)
        .query((rs, i) ->
            new Existing(
                map(rs, i),
                java.util.HexFormat.of()
                    .formatHex(Objects.requireNonNull(rs.getBytes("provisioning_request_hash")))))
        .optional();
  }

  private Optional<TenantView> find(String condition, Object value) {
    return console
        .jdbc()
        .sql("SELECT " + COLUMNS + " FROM core.tenants WHERE " + condition)
        .param("value", value)
        .query(TenantService::map)
        .optional();
  }

  private static TenantView map(ResultSet rs, int row) throws SQLException {
    return new TenantView(
        Objects.requireNonNull(rs.getObject("id", UUID.class)),
        Objects.requireNonNull(rs.getString("subdomain")),
        Objects.requireNonNull(rs.getString("name")),
        Objects.requireNonNull(rs.getString("country_code")),
        Objects.requireNonNull(rs.getString("region")),
        Objects.requireNonNull(rs.getString("cell_id")),
        Objects.requireNonNull(rs.getString("time_zone")),
        Objects.requireNonNull(rs.getString("default_currency")),
        Objects.requireNonNull(rs.getString("locale")),
        Objects.requireNonNull(rs.getString("plan")),
        Objects.requireNonNull(rs.getString("status")),
        Objects.requireNonNull(rs.getObject("created_at", OffsetDateTime.class)).toInstant());
  }

  private static byte[] hash(NewTenant r, String locale) {
    String canonical =
        String.join(
            "\u0000",
            r.slug().toLowerCase(Locale.ROOT),
            r.name(),
            r.country(),
            r.timeZone(),
            r.currency(),
            locale,
            r.plan(),
            r.ownerEmail().trim().toLowerCase(Locale.ROOT),
            r.ownerName());
    try {
      return MessageDigest.getInstance("SHA-256")
          .digest(canonical.getBytes(StandardCharsets.UTF_8));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
