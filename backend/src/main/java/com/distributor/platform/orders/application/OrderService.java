package com.distributor.platform.orders.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.messaging.Outbox;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.fulfilment.application.PickTaskService;
import com.distributor.platform.orders.domain.OrderStatus;
import com.distributor.platform.stock.application.StockService;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Orders: create, edit, submit, approve, reject, cancel and the read side (API design 6.9). Every
 * state change goes through {@link OrderStatus}, writes one history row and one audit entry, and
 * stock moves only through {@link StockService} in the same transaction.
 */
@Service
public class OrderService {

  private static final Set<String> CREATE_FIELDS =
      Set.of("retailerId", "warehouseId", "note", "requestedDeliveryDate", "lines", "submit");
  private static final Set<String> PATCH_FIELDS =
      Set.of("warehouseId", "note", "requestedDeliveryDate", "lines");
  private static final Set<String> LINE_FIELDS =
      Set.of("productId", "unitId", "quantity", "manualDiscountBps");
  private static final Set<String> LIST_PARAMS =
      Set.of(
          "status",
          "retailerId",
          "routeId",
          "warehouseId",
          "source",
          "createdById",
          "holdReason",
          "createdFrom",
          "createdTo",
          "q",
          "sort",
          "limit",
          "cursor");
  private static final Set<String> HOLD_REASONS =
      Set.of("CREDIT_LIMIT", "DISCOUNT_CAP", "POSSIBLE_DUPLICATE");
  private static final String COLUMNS =
      "o.id, o.order_no, o.status, o.source, o.retailer_id, r.code AS retailer_code, r.name AS retailer_name,"
          + " o.warehouse_id, o.route_id, o.price_list_id, o.placed_by, o.currency, o.prices_include_tax,"
          + " o.subtotal_minor, o.discount_minor, o.tax_minor, o.total_minor, o.hold_reasons, o.hold_decided_by,"
          + " o.status_reason, o.requested_delivery_date, o.notes, o.submitted_at, o.accepted_at, o.closed_at,"
          + " o.created_by, o.created_at, o.updated_at, o.version";

  /** The locked header of an order. */
  private record Head(
      UUID id,
      OrderStatus status,
      UUID retailerId,
      UUID warehouseId,
      UUID priceListId,
      String source,
      UUID placedBy,
      boolean includesTax,
      long totalMinor,
      long version,
      @Nullable String orderNo,
      List<String> holdReasons) {}

  private record Line(
      UUID id,
      UUID productId,
      UUID unitId,
      long factor,
      long quantity,
      boolean free,
      int manualBps) {
    long base() {
      return quantity * factor;
    }
  }

  private record Outcome(OrderStatus status, ArrayNode warnings) {}

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final OrderPricer pricer;
  private final StockService stock;
  private final AuditWriter audit;
  private final Outbox outbox;
  private final KeysetCursor cursors;
  private final Clock clock;

  private final PickTaskService pickTasks;

  public OrderService(
      JdbcClient jdbc,
      JsonMapper json,
      OrderPricer pricer,
      StockService stock,
      AuditWriter audit,
      Outbox outbox,
      KeysetCursor cursors,
      Clock clock,
      PickTaskService pickTasks) {
    this.pickTasks = pickTasks;
    this.clock = clock;
    this.jdbc = jdbc;
    this.json = json;
    this.pricer = pricer;
    this.stock = stock;
    this.audit = audit;
    this.outbox = outbox;
    this.cursors = cursors;
  }

  // ------------------------------------------------------------------------------------------
  // Reads
  // ------------------------------------------------------------------------------------------

  @PreAuthorize(
      "hasAnyAuthority('" + Permissions.ORDERS_READ + "','" + Permissions.PORTAL_ORDERS_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    CurrentUser caller = CurrentUsers.require();
    params.keySet().stream()
        .filter(n -> !LIST_PARAMS.contains(n))
        .findFirst()
        .ifPresent(n -> {
          throw ApiException.validation(
              FieldError.atParameter(n, "UNKNOWN_FIELD", "This filter does not exist."));
        });
    String sort = params.get("sort");
    if (sort != null && !sort.equals("-createdAt")) {
      throw ApiException.validation(
          FieldError.atParameter("sort", "INVALID_VALUE", "Orders sort by -createdAt only."));
    }
    int limit;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    Where where = scope(caller);
    String status = params.get("status");
    if (status != null) {
      try {
        where.and("o.status = ?", OrderStatus.valueOf(status).name());
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
    }
    uuidFilter(params, "retailerId", "o.retailer_id", where);
    uuidFilter(params, "routeId", "o.route_id", where);
    uuidFilter(params, "warehouseId", "o.warehouse_id", where);
    String source = params.get("source");
    if (source != null) {
      if (!Set.of("STAFF", "PORTAL").contains(source)) {
        throw ApiException.validation(FieldError.atParameter("source", "INVALID_VALUE", null));
      }
      where.and("o.source = ?", source);
    }
    String createdBy = params.get("createdById");
    if (createdBy != null) {
      if (createdBy.equals("me")) {
        where.and("o.placed_by = ?", caller.id());
      } else {
        uuidFilter(params, "createdById", "o.placed_by", where);
      }
    }
    String hold = params.get("holdReason");
    if (hold != null) {
      if (!HOLD_REASONS.contains(hold)) {
        throw ApiException.validation(FieldError.atParameter("holdReason", "INVALID_VALUE", null));
      }
      where.and("? = ANY (o.hold_reasons)", hold);
    }
    instantFilter(params, "createdFrom", "o.created_at >= ?", where);
    instantFilter(params, "createdTo", "o.created_at < ?", where);
    String q = params.get("q");
    if (q != null && !q.isBlank()) {
      where.and(
          "o.order_no ILIKE ?",
          q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
    }
    String fingerprint =
        "orders|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .toList();
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 1);
      String ts = where.param(Timestamp.from(Instant.parse(at.keys().get(0))));
      String id = where.param(at.id());
      where.and("(o.created_at, o.id) < (" + ts + ", " + id + ")");
    }
    List<ObjectNode> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT "
                        + COLUMNS
                        + " FROM core.orders o JOIN core.retailers r ON r.id = o.retailer_id WHERE "
                        + where.sql()
                        + " ORDER BY o.created_at DESC, o.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> header(rs, caller))
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      ObjectNode last = rows.get(rows.size() - 1);
      next =
          cursors.encode(
              List.of(last.get("createdAt").asString()),
              UUID.fromString(last.get("id").asString()),
              fingerprint);
    }
    return new Page<>(rows, next);
  }

  @PreAuthorize(
      "hasAnyAuthority('" + Permissions.ORDERS_READ + "','" + Permissions.PORTAL_ORDERS_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    return view(id, CurrentUsers.require());
  }

  @PreAuthorize(
      "hasAnyAuthority('" + Permissions.ORDERS_READ + "','" + Permissions.PORTAL_ORDERS_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode history(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    visible(id, caller);
    ArrayNode items = json.createArrayNode();
    jdbc.sql(
            "SELECT created_at, from_status, to_status, actor_type, actor_id, actor_label, reason, hold_reasons"
                + " FROM core.order_status_history WHERE order_id = :id ORDER BY created_at, id")
        .param("id", id)
        .query((rs, n) -> {
          ObjectNode item = json.createObjectNode();
          item.put("at", instant(rs, "created_at"));
          putNullable(item, "from", rs.getString("from_status"));
          item.put("to", rs.getString("to_status"));
          item.put("actorType", rs.getString("actor_type"));
          putNullable(item, "actorId", rs.getString("actor_id"));
          putNullable(item, "actorLabel", rs.getString("actor_label"));
          putNullable(item, "reason", rs.getString("reason"));
          ArrayNode holds = item.putArray("holdReasons");
          strings(rs, "hold_reasons").forEach(holds::add);
          return item;
        })
        .list()
        .forEach(items::add);
    ObjectNode out = json.createObjectNode();
    out.set("items", items);
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Create and edit
  // ------------------------------------------------------------------------------------------

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.ORDERS_CREATE
          + "','"
          + Permissions.PORTAL_ORDERS_CREATE
          + "')")
  @Transactional
  public ObjectNode create(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    unknown(body, CREATE_FIELDS, errors);
    boolean portal = caller.retailerId() != null;
    UUID retailerId = caller.retailerId();
    if (!portal) {
      retailerId = uuid(body.path("retailerId"), "/retailerId", errors);
    } else if (body.has("retailerId")
        && !Objects.equals(uuid(body.path("retailerId"), "/retailerId", errors), retailerId)) {
      throw ApiException.notFound();
    }
    UUID warehouseOverride = optionalUuid(body.path("warehouseId"), "/warehouseId", errors);
    String note = text(body.path("note"), "/note", 500, errors);
    LocalDate delivery = date(body.path("requestedDeliveryDate"), "/requestedDeliveryDate", errors);
    List<OrderPricer.Input> inputs = parseLines(body.path("lines"), portal, errors);
    boolean submit = body.path("submit").asBoolean(false);
    if (!errors.isEmpty() || retailerId == null) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    Where scope = DataScopes.ownRoutes(caller, "r.route_id");
    Where where = new Where().and("r.id = ?", retailerId);
    if (scope != null) {
      where.merge(scope);
    }
    record Retailer(UUID routeId, @Nullable UUID priceListId, UUID routeWarehouse) {}
    Retailer retailer =
        jdbc.sql(
                "SELECT r.route_id, r.price_list_id, ro.warehouse_id FROM core.retailers r JOIN core.routes ro"
                    + " ON ro.id = r.route_id WHERE "
                    + where.sql())
            .params(where.params())
            .query((rs, n) ->
                new Retailer(
                    UUID.fromString(rs.getString(1)),
                    rs.getString(2) == null ? null : UUID.fromString(rs.getString(2)),
                    UUID.fromString(rs.getString(3))))
            .optional()
            .orElseThrow(ApiException::notFound);
    UUID warehouseId = warehouseOverride == null ? retailer.routeWarehouse() : warehouseOverride;
    if (jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.warehouses WHERE id = :id AND status = 'ACTIVE')")
            .param("id", warehouseId)
            .query(Boolean.class)
            .single()
        == false) {
      throw ApiException.validation(
          FieldError.atPointer(
              "/warehouseId", "INVALID_REFERENCE", "The warehouse is not available."));
    }
    UUID priceListId =
        retailer.priceListId() != null
            ? retailer.priceListId()
            : jdbc.sql("SELECT id FROM core.price_lists WHERE is_default AND status = 'ACTIVE'")
                .query((rs, n) -> UUID.fromString(rs.getString(1)))
                .optional()
                .orElseThrow(() ->
                    ApiException.validation(
                        FieldError.atPointer(
                            "/retailerId", "NO_PRICE_LIST", "No default price list is set.")));
    String currency =
        jdbc.sql("SELECT currency FROM core.price_lists WHERE id = :id")
            .param("id", priceListId)
            .query(String.class)
            .single();
    boolean includesTax =
        jdbc.sql("SELECT prices_include_tax FROM core.tenant_settings")
            .query(Boolean.class)
            .single();
    UUID id = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.orders (id, tenant_id, retailer_id, warehouse_id, route_id, price_list_id, source,"
                + " placed_by, currency, prices_include_tax, requested_delivery_date, notes, created_by, updated_by)"
                + " VALUES (:id, :t, :retailer, :warehouse, :route, :list, :source, :actor, :currency, :tax, :delivery,"
                + " :note, :actor, :actor)")
        .param("id", id)
        .param("t", TenantContext.requireTenantId())
        .param("retailer", retailerId)
        .param("warehouse", warehouseId)
        .param("route", retailer.routeId())
        .param("list", priceListId)
        .param("source", portal ? "PORTAL" : "STAFF")
        .param("actor", caller.id())
        .param("currency", currency)
        .param("tax", includesTax)
        .param("delivery", delivery == null ? null : java.sql.Date.valueOf(delivery))
        .param("note", note)
        .update();
    pricer.store(
        id, pricer.price(priceListId, includesTax, LocalDate.now(clock), inputs), caller.id());
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "order.created",
        "order",
        id,
        null,
        Map.of("retailerId", retailerId.toString(), "lines", inputs.size()),
        null,
        null);
    ObjectNode out;
    if (submit) {
      Head head = lock(id, caller);
      out = view(id, caller, submitLocked(head, caller).warnings());
    } else {
      out = view(id, caller);
    }
    return out;
  }

  @PreAuthorize("hasAuthority('" + Permissions.ORDERS_CREATE + "')")
  @Transactional
  public ObjectNode patch(UUID id, JsonNode body, @Nullable String ifMatch) {
    CurrentUser caller = CurrentUsers.require();
    Head head = lock(id, caller);
    if (!head.status().isEditable()) {
      throw ApiException.withData(
          ErrorCode.ORDER_NOT_EDITABLE, Map.of("currentStatus", head.status().name()));
    }
    ETags.requireMatch(ifMatch, head.version());
    List<FieldError> errors = new ArrayList<>();
    unknown(body, PATCH_FIELDS, errors);
    boolean portal = caller.retailerId() != null;
    UUID warehouse = optionalUuid(body.path("warehouseId"), "/warehouseId", errors);
    String note = body.has("note") ? text(body.path("note"), "/note", 500, errors) : null;
    LocalDate delivery =
        body.has("requestedDeliveryDate")
            ? date(body.path("requestedDeliveryDate"), "/requestedDeliveryDate", errors)
            : null;
    List<OrderPricer.Input> inputs =
        body.has("lines") ? parseLines(body.path("lines"), portal, errors) : null;
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (warehouse != null
        && !jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.warehouses WHERE id = :id AND status = 'ACTIVE')")
            .param("id", warehouse)
            .query(Boolean.class)
            .single()) {
      throw ApiException.validation(
          FieldError.atPointer(
              "/warehouseId", "INVALID_REFERENCE", "The warehouse is not available."));
    }
    jdbc.sql(
            "UPDATE core.orders SET warehouse_id = coalesce(:warehouse, warehouse_id),"
                + " notes = CASE WHEN :setNote THEN :note ELSE notes END,"
                + " requested_delivery_date = CASE WHEN :setDate THEN :delivery ELSE requested_delivery_date END,"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("warehouse", warehouse)
        .param("setNote", body.has("note"))
        .param("note", note)
        .param("setDate", body.has("requestedDeliveryDate"))
        .param("delivery", delivery == null ? null : java.sql.Date.valueOf(delivery))
        .param("actor", caller.id())
        .param("id", id)
        .update();
    if (inputs != null) {
      pricer.store(
          id,
          pricer.price(head.priceListId(), head.includesTax(), LocalDate.now(clock), inputs),
          caller.id());
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "order.updated",
        "order",
        id,
        null,
        Map.of("fields", String.join(",", body.propertyNames())),
        null,
        null);
    if (head.status() == OrderStatus.ON_HOLD) {
      Outcome outcome = evaluate(lock(id, caller), caller, false);
      return view(id, caller, outcome.warnings());
    }
    return view(id, caller);
  }

  // ------------------------------------------------------------------------------------------
  // Transitions
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.ORDERS_CREATE + "')")
  @Transactional
  public ObjectNode submit(UUID id, @Nullable String ifMatch) {
    CurrentUser caller = CurrentUsers.require();
    Head head = lock(id, caller);
    if (ifMatch != null && !ifMatch.isBlank()) {
      ETags.requireMatch(ifMatch, head.version());
    }
    return view(id, caller, submitLocked(head, caller).warnings());
  }

  @PreAuthorize("hasAuthority('" + Permissions.ORDERS_APPROVE + "')")
  @Transactional
  public ObjectNode approve(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Head head = lock(id, caller);
    String note = text(body.path("note"), "/note", 500, new ArrayList<>());
    transition(head, OrderStatus.Action.APPROVE);
    if (head.placedBy().equals(caller.id()) && !caller.roles().contains(Role.OWNER)) {
      throw new ApiException(ErrorCode.ORDER_SELF_APPROVAL);
    }
    reserveAll(head, caller);
    pickTasks.createFor(id, head.warehouseId(), caller.id());
    jdbc.sql(
            "UPDATE core.orders SET status = 'ACCEPTED', hold_reasons = '{}', hold_decided_by = :actor,"
                + " accepted_at = now(), updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    history(id, "ON_HOLD", "ACCEPTED", caller, note.isEmpty() ? null : note, List.of());
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "order.approved",
        "order",
        id,
        Map.of("status", "ON_HOLD"),
        Map.of("status", "ACCEPTED"),
        note.isEmpty() ? null : note,
        null);
    return view(id, caller);
  }

  @PreAuthorize("hasAuthority('" + Permissions.ORDERS_APPROVE + "')")
  @Transactional
  public ObjectNode reject(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Head head = lock(id, caller);
    transition(head, OrderStatus.Action.REJECT);
    String reason = requiredReason(body);
    jdbc.sql(
            "UPDATE core.orders SET status = 'REJECTED', hold_reasons = '{}', hold_decided_by = :actor,"
                + " status_reason = :reason, closed_at = now(), updated_at = now(), updated_by = :actor,"
                + " version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("reason", reason)
        .param("id", id)
        .update();
    history(id, head.status().name(), "REJECTED", caller, reason, List.of());
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "order.rejected",
        "order",
        id,
        Map.of("status", head.status().name()),
        Map.of("status", "REJECTED"),
        reason,
        null);
    return view(id, caller);
  }

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.ORDERS_CREATE
          + "','"
          + Permissions.ORDERS_APPROVE
          + "','"
          + Permissions.ORDERS_CANCEL_ACCEPTED
          + "','"
          + Permissions.ORDERS_CANCEL_FULFILMENT
          + "','"
          + Permissions.PORTAL_ORDERS_CREATE
          + "')")
  @Transactional
  public ObjectNode cancel(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Head head = lock(id, caller);
    transition(head, OrderStatus.Action.CANCEL);
    boolean reserved =
        Set.of(OrderStatus.ACCEPTED, OrderStatus.PICKING, OrderStatus.PACKED)
            .contains(head.status());
    boolean early = head.status() == OrderStatus.DRAFT || head.status() == OrderStatus.ON_HOLD;
    Set<String> permissions = caller.permissions();
    boolean allowed =
        switch (head.status()) {
          case DRAFT, SUBMITTED, ON_HOLD ->
              permissions.contains(Permissions.ORDERS_APPROVE)
                  || (permissions.contains(Permissions.ORDERS_CREATE)
                      && (head.placedBy().equals(caller.id()) || caller.retailerId() != null))
                  || (permissions.contains(Permissions.PORTAL_ORDERS_CREATE)
                      && caller.retailerId() != null);
          case ACCEPTED, DELIVERY_FAILED ->
              permissions.contains(Permissions.ORDERS_CANCEL_ACCEPTED);
          case PICKING, PACKED -> permissions.contains(Permissions.ORDERS_CANCEL_FULFILMENT);
          default -> false;
        };
    if (!allowed) {
      throw new ApiException(ErrorCode.PERMISSION_DENIED);
    }
    String reason = early ? optionalReason(body) : requiredReason(body);
    if (reserved) {
      // After packing, only what was picked is still reserved; the short part was released then.
      List<StockService.Need> needs =
          head.status() == OrderStatus.PACKED ? pickedNeeds(id) : needs(id);
      pickTasks.cancelForOrder(id, caller.id());
      stock.release(
          head.warehouseId(),
          needs,
          new StockService.Ref("ORDER", id),
          AuditWriter.Actor.user(caller.id()));
    }
    jdbc.sql(
            "UPDATE core.orders SET status = 'CANCELLED', hold_reasons = '{}', status_reason = :reason,"
                + " closed_at = now(), updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("reason", reason)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    history(id, head.status().name(), "CANCELLED", caller, reason, List.of());
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "order.cancelled",
        "order",
        id,
        Map.of("status", head.status().name()),
        Map.of("status", "CANCELLED"),
        reason,
        null);
    return view(id, caller);
  }

  // ------------------------------------------------------------------------------------------
  // Submit and evaluation
  // ------------------------------------------------------------------------------------------

  private Outcome submitLocked(Head head, CurrentUser caller) {
    transition(head, OrderStatus.Action.SUBMIT);
    return evaluate(head, caller, true);
  }

  /**
   * Runs the submit rules on a DRAFT (first = true) or an edited ON_HOLD order. Hard checks and the
   * stock check throw and leave the order as it was; the soft rules decide ACCEPTED or ON_HOLD.
   */
  private Outcome evaluate(Head head, CurrentUser caller, boolean first) {
    UUID id = head.id();
    List<OrderPricer.Input> inputs = paidInputs(id);
    if (inputs.isEmpty()) {
      throw new ApiException(ErrorCode.ORDER_EMPTY);
    }
    String retailerStatus =
        jdbc.sql("SELECT status FROM core.retailers WHERE id = :id")
            .param("id", head.retailerId())
            .query(String.class)
            .single();
    if (!retailerStatus.equals("ACTIVE")) {
      throw new ApiException(ErrorCode.ORDER_RETAILER_BLOCKED);
    }
    pricer.store(
        id,
        pricer.price(head.priceListId(), head.includesTax(), LocalDate.now(clock), inputs),
        caller.id());
    ArrayNode warnings = json.createArrayNode();
    reduceFreeGoods(head, warnings);
    long total =
        jdbc.sql("SELECT total_minor FROM core.orders WHERE id = :id")
            .param("id", id)
            .query(Long.class)
            .single();
    List<String> reasons = new ArrayList<>();
    var credit =
        jdbc.sql("SELECT * FROM core.credit_check(:r, :o, :t)")
            .param("r", head.retailerId())
            .param("o", id)
            .param("t", total)
            .query((rs, n) -> rs.getBoolean("within_limit"))
            .single();
    if (!credit) {
      reasons.add("CREDIT_LIMIT");
    }
    if (highestManualBps(id) > capBps()) {
      reasons.add("DISCOUNT_CAP");
    }
    byte[] hash = contentHash(paidInputs(id));
    boolean duplicate =
        jdbc.sql("SELECT core.find_possible_duplicate(:r, :h, :o, now())")
            .param("r", head.retailerId())
            .param("h", hash)
            .param("o", id)
            .query((rs, n) -> rs.getString(1) != null)
            .single();
    if (duplicate) {
      reasons.add("POSSIBLE_DUPLICATE");
    }
    boolean accepted = reasons.isEmpty();
    String orderNo = head.orderNo();
    if (first) {
      long number =
          jdbc.sql("SELECT core.next_document_number('ORDER', '')").query(Long.class).single();
      String prefix =
          jdbc.sql("SELECT order_no_prefix FROM core.tenant_settings").query(String.class).single();
      orderNo = String.format("%s-%06d", prefix, number);
    }
    if (accepted) {
      reserveAll(head, caller);
      pickTasks.createFor(id, head.warehouseId(), caller.id());
    }
    jdbc.sql(
            "UPDATE core.orders SET status = :status, hold_reasons = CAST(:holds AS text[]), content_hash = :hash,"
                + " order_no = :no, submitted_at = coalesce(submitted_at, now()),"
                + " accepted_at = CASE WHEN :accepted THEN now() ELSE accepted_at END,"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("status", accepted ? "ACCEPTED" : "ON_HOLD")
        .param("holds", reasons.toArray(String[]::new))
        .param("hash", hash)
        .param("no", orderNo)
        .param("accepted", accepted)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    OrderStatus result = accepted ? OrderStatus.ACCEPTED : OrderStatus.ON_HOLD;
    if (first) {
      history(id, "DRAFT", "SUBMITTED", caller, null, List.of());
      history(id, "SUBMITTED", result.name(), caller, null, reasons);
    } else if (accepted) {
      history(id, "ON_HOLD", "ACCEPTED", caller, "Edited and re-evaluated", List.of());
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        first ? "order.submitted" : "order.re-evaluated",
        "order",
        id,
        Map.of("status", head.status().name()),
        Map.of("status", result.name(), "holdReasons", String.join(",", reasons)),
        null,
        null);
    if (!accepted && first) {
      outbox.publish(
          "order",
          id,
          "order.on_hold.v1",
          Map.of("actorId", caller.id().toString(), "orderNo", String.valueOf(orderNo)));
    }
    return new Outcome(result, warnings);
  }

  /** Paid lines must fit; free lines shrink to what is left (D21, D48). */
  private void reduceFreeGoods(Head head, ArrayNode warnings) {
    List<Line> lines = lines(head.id());
    Map<UUID, long[]> balances =
        stock.balances(
            head.warehouseId(), lines.stream().map(Line::productId).distinct().toList(), true);
    Map<UUID, Long> paid = new HashMap<>();
    for (Line line : lines) {
      if (!line.free()) {
        paid.merge(line.productId(), line.base(), Long::sum);
      }
    }
    List<FieldError> short_ = new ArrayList<>();
    Map<UUID, Long> remaining = new HashMap<>();
    int index = 0;
    for (Line line : lines) {
      if (line.free()) {
        continue;
      }
      long[] balance = Objects.requireNonNull(balances.get(line.productId()));
      long available = balance[0] - balance[1];
      if (available < Objects.requireNonNull(paid.get(line.productId()))) {
        short_.add(
            new FieldError(
                "/lines/" + index + "/quantity",
                null,
                "STOCK_INSUFFICIENT",
                null,
                Map.of(
                    "productId", line.productId().toString(),
                    "requestedBase", paid.get(line.productId()),
                    "availableBase", Math.max(0, available))));
      }
      remaining.put(line.productId(), available - paid.get(line.productId()));
      index++;
    }
    if (!short_.isEmpty()) {
      throw new ApiException(ErrorCode.STOCK_INSUFFICIENT, null, Map.of(), short_, null);
    }
    for (Line line : lines) {
      if (!line.free()) {
        continue;
      }
      long left = Math.max(0, remaining.getOrDefault(line.productId(), 0L));
      if (line.base() <= left) {
        remaining.put(line.productId(), left - line.base());
        continue;
      }
      long units = left / line.factor();
      if (units == 0) {
        jdbc.sql("DELETE FROM core.order_lines WHERE id = :id").param("id", line.id()).update();
      } else {
        jdbc.sql("UPDATE core.order_lines SET qty_ordered = :q WHERE id = :id")
            .param("q", units)
            .param("id", line.id())
            .update();
      }
      remaining.put(line.productId(), left - units * line.factor());
      ObjectNode warning = warnings.addObject();
      warning.put("code", "FREE_GOODS_REDUCED");
      warning.put("detail", "A free-goods line was reduced to the stock available.");
      warning.put("pointer", "/lines");
      ObjectNode data = warning.putObject("data");
      data.put("productId", line.productId().toString());
      data.put("requestedBase", line.base());
      data.put("allocatedBase", units * line.factor());
    }
  }

  private void reserveAll(Head head, CurrentUser caller) {
    stock.reserve(
        head.warehouseId(),
        needs(head.id()),
        new StockService.Ref("ORDER", head.id()),
        AuditWriter.Actor.user(caller.id()));
  }

  private List<StockService.Need> pickedNeeds(UUID orderId) {
    return jdbc.sql(
            "SELECT product_id, sum(coalesce(qty_picked_base, 0)) AS qty FROM core.order_lines"
                + " WHERE order_id = :id GROUP BY product_id HAVING sum(coalesce(qty_picked_base, 0)) > 0"
                + " ORDER BY product_id")
        .param("id", orderId)
        .query((rs, n) ->
            new StockService.Need(UUID.fromString(rs.getString("product_id")), rs.getLong("qty")))
        .list();
  }

  private List<StockService.Need> needs(UUID orderId) {
    Map<UUID, Long> byProduct = new LinkedHashMap<>();
    lines(orderId).forEach(l -> byProduct.merge(l.productId(), l.base(), Long::sum));
    return byProduct.entrySet().stream()
        .map(e -> new StockService.Need(e.getKey(), e.getValue()))
        .toList();
  }

  private int capBps() {
    BigDecimal pct =
        jdbc.sql("SELECT max_manual_discount_pct FROM core.tenant_settings")
            .query(BigDecimal.class)
            .single();
    return pct.movePointRight(2).intValue();
  }

  private int highestManualBps(UUID orderId) {
    return jdbc.sql(
            "SELECT coalesce(max(manual_discount_bp), 0) FROM core.order_lines WHERE order_id = :id")
        .param("id", orderId)
        .query(Integer.class)
        .single();
  }

  private static byte[] contentHash(List<OrderPricer.Input> inputs) {
    String canonical =
        inputs.stream()
            .map(i -> i.productId() + ":" + i.unitId() + ":" + i.quantity())
            .sorted()
            .reduce((a, b) -> a + ";" + b)
            .orElse("");
    try {
      return MessageDigest.getInstance("SHA-256")
          .digest(canonical.getBytes(StandardCharsets.UTF_8));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Loading
  // ------------------------------------------------------------------------------------------

  private Where scope(CurrentUser caller) {
    Where where = new Where().and("true");
    if (caller.retailerId() != null) {
      where.and("o.retailer_id = ?", caller.retailerId());
    }
    Where routes = DataScopes.ownRoutes(caller, "o.route_id");
    if (routes != null) {
      where.merge(routes);
    }
    return where;
  }

  private void visible(UUID id, CurrentUser caller) {
    Where where = scope(caller).and("o.id = ?", id);
    boolean found =
        jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.orders o WHERE " + where.sql() + ")")
            .params(where.params())
            .query(Boolean.class)
            .single();
    if (!found) {
      throw ApiException.notFound();
    }
  }

  private Head lock(UUID id, CurrentUser caller) {
    Where where = scope(caller).and("o.id = ?", id);
    return jdbc.sql(
            "SELECT o.id, o.status, o.retailer_id, o.warehouse_id, o.price_list_id, o.source, o.placed_by,"
                + " o.prices_include_tax, o.total_minor, o.version, o.order_no, o.hold_reasons FROM core.orders o"
                + " WHERE "
                + where.sql()
                + " FOR UPDATE OF o")
        .params(where.params())
        .query((rs, n) ->
            new Head(
                UUID.fromString(rs.getString("id")),
                OrderStatus.valueOf(rs.getString("status")),
                UUID.fromString(rs.getString("retailer_id")),
                UUID.fromString(rs.getString("warehouse_id")),
                UUID.fromString(rs.getString("price_list_id")),
                rs.getString("source"),
                UUID.fromString(rs.getString("placed_by")),
                rs.getBoolean("prices_include_tax"),
                rs.getLong("total_minor"),
                rs.getLong("version"),
                rs.getString("order_no"),
                strings(rs, "hold_reasons")))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  private void transition(Head head, OrderStatus.Action action) {
    OrderStatus from = head.status();
    // SUBMITTED is transient inside submit, so reject/approve/cancel start from the stored states.
    if (from.after(action).isEmpty()) {
      throw ApiException.withData(
          ErrorCode.ORDER_INVALID_TRANSITION,
          Map.of(
              "currentStatus",
              from.name(),
              "allowedActions",
              allowedActions(from, Set.of(Permissions.ORDERS_APPROVE)).stream().toList()));
    }
  }

  private List<Line> lines(UUID orderId) {
    return jdbc.sql(
            "SELECT id, product_id, unit_id, unit_factor, qty_ordered, is_free, manual_discount_bp"
                + " FROM core.order_lines WHERE order_id = :id ORDER BY line_no")
        .param("id", orderId)
        .query((rs, n) ->
            new Line(
                UUID.fromString(rs.getString("id")),
                UUID.fromString(rs.getString("product_id")),
                UUID.fromString(rs.getString("unit_id")),
                rs.getLong("unit_factor"),
                rs.getLong("qty_ordered"),
                rs.getBoolean("is_free"),
                rs.getInt("manual_discount_bp")))
        .list();
  }

  private List<OrderPricer.Input> paidInputs(UUID orderId) {
    return lines(orderId).stream()
        .filter(l -> !l.free())
        .map(l -> new OrderPricer.Input(l.productId(), l.unitId(), l.quantity(), l.manualBps()))
        .toList();
  }

  private void history(
      UUID orderId,
      String from,
      String to,
      CurrentUser caller,
      @Nullable String reason,
      List<String> holds) {
    jdbc.sql(
            "INSERT INTO core.order_status_history (id, tenant_id, order_id, from_status, to_status, actor_type,"
                + " actor_id, reason, hold_reasons, request_id) VALUES (:id, :t, :order, :from, :to, 'USER', :actor,"
                + " :reason, CAST(:holds AS text[]), :request)")
        .param("id", Ids.newId())
        .param("t", TenantContext.requireTenantId())
        .param("order", orderId)
        .param("from", from)
        .param("to", to)
        .param("actor", caller.id())
        .param("reason", reason)
        .param("holds", holds.toArray(String[]::new))
        .param("request", TenantContext.current().map(TenantContext.Values::requestId).orElse(null))
        .update();
  }

  // ------------------------------------------------------------------------------------------
  // Views
  // ------------------------------------------------------------------------------------------

  private ObjectNode view(UUID id, CurrentUser caller) {
    return view(id, caller, json.createArrayNode());
  }

  private ObjectNode view(UUID id, CurrentUser caller, ArrayNode warnings) {
    Where where = scope(caller).and("o.id = ?", id);
    ObjectNode node =
        jdbc.sql(
                "SELECT "
                    + COLUMNS
                    + " FROM core.orders o JOIN core.retailers r ON r.id = o.retailer_id WHERE "
                    + where.sql())
            .params(where.params())
            .query((rs, n) -> header(rs, caller))
            .optional()
            .orElseThrow(ApiException::notFound);
    String currency = node.get("total").get("currency").asString();
    ArrayNode lines = node.putArray("lines");
    jdbc.sql(
            "SELECT l.id, l.line_no, l.product_id, l.sku_snapshot, l.product_name_snapshot, l.unit_id, u.unit_name,"
                + " l.qty_ordered, l.qty_ordered_base, l.unit_price_minor, l.discount_rule_id, d.name AS rule_name,"
                + " d.rule_type, l.rule_discount_minor, l.manual_discount_bp, l.manual_discount_minor, l.tax_category,"
                + " l.tax_rate_bp, l.tax_minor, l.is_free, l.parent_line_id FROM core.order_lines l"
                + " JOIN core.product_units u ON u.id = l.unit_id LEFT JOIN core.discount_rules d"
                + " ON d.id = l.discount_rule_id WHERE l.order_id = :id ORDER BY l.line_no")
        .param("id", id)
        .query((rs, n) -> {
          ObjectNode line = json.createObjectNode();
          long price = rs.getLong("unit_price_minor");
          long quantity = rs.getLong("qty_ordered");
          long gross = price * quantity;
          long rule = rs.getLong("rule_discount_minor");
          long manual = rs.getLong("manual_discount_minor");
          line.put("id", rs.getString("id"));
          line.put("lineNo", rs.getInt("line_no"));
          line.put("productId", rs.getString("product_id"));
          line.put("sku", rs.getString("sku_snapshot"));
          line.put("productName", rs.getString("product_name_snapshot"));
          line.put("unitId", rs.getString("unit_id"));
          line.put("unitName", rs.getString("unit_name"));
          line.put("quantity", quantity);
          line.put("quantityBase", rs.getLong("qty_ordered_base"));
          line.set("unitPrice", money(price, currency));
          line.set("grossAmount", money(gross, currency));
          if (rs.getString("discount_rule_id") == null) {
            line.putNull("discountRule");
          } else {
            ObjectNode ruleNode = line.putObject("discountRule");
            ruleNode.put("id", rs.getString("discount_rule_id"));
            ruleNode.put("type", rs.getString("rule_type"));
            ruleNode.put("name", rs.getString("rule_name"));
          }
          line.set("ruleDiscount", money(rule, currency));
          line.put("manualDiscountBps", rs.getInt("manual_discount_bp"));
          line.set("manualDiscount", money(manual, currency));
          line.set("netAmount", money(gross - rule - manual, currency));
          line.put("taxCategory", rs.getString("tax_category"));
          line.put("taxRateBps", rs.getInt("tax_rate_bp"));
          line.set("taxAmount", money(rs.getLong("tax_minor"), currency));
          line.put("isFree", rs.getBoolean("is_free"));
          putNullable(line, "parentLineId", rs.getString("parent_line_id"));
          return line;
        })
        .list()
        .forEach(lines::add);
    if (node.get("status").asString().equals("ON_HOLD")) {
      List<ObjectNode> details = holdDetails(id, node, currency);
      ArrayNode holds = (ArrayNode) node.get("holdReasons");
      holds.removeAll();
      details.forEach(holds::add);
    }
    node.set("warnings", warnings);
    return node;
  }

  /** Header fields shared by the list and the single order (no lines). */
  private ObjectNode header(ResultSet rs, CurrentUser caller) throws SQLException {
    ObjectNode node = json.createObjectNode();
    String currency = rs.getString("currency").trim();
    OrderStatus status = OrderStatus.valueOf(rs.getString("status"));
    node.put("id", rs.getString("id"));
    putNullable(node, "orderNo", rs.getString("order_no"));
    node.put("status", status.name());
    node.put("source", rs.getString("source"));
    ObjectNode retailer = node.putObject("retailer");
    retailer.put("id", rs.getString("retailer_id"));
    retailer.put("code", rs.getString("retailer_code"));
    retailer.put("name", rs.getString("retailer_name"));
    node.put("warehouseId", rs.getString("warehouse_id"));
    node.put("routeId", rs.getString("route_id"));
    node.put("priceListId", rs.getString("price_list_id"));
    node.set("grossTotal", money(rs.getLong("subtotal_minor"), currency));
    node.set("discountTotal", money(rs.getLong("discount_minor"), currency));
    node.set("taxTotal", money(rs.getLong("tax_minor"), currency));
    node.set("total", money(rs.getLong("total_minor"), currency));
    node.put("pricesIncludeTax", rs.getBoolean("prices_include_tax"));
    ArrayNode holds = node.putArray("holdReasons");
    for (String reason : strings(rs, "hold_reasons")) {
      ObjectNode hold = holds.addObject();
      hold.put("reason", reason);
      hold.put("detail", reason);
      hold.putObject("data");
    }
    putNullable(node, "statusReason", rs.getString("status_reason"));
    putNullable(node, "note", rs.getString("notes"));
    java.sql.Date delivery = rs.getDate("requested_delivery_date");
    if (delivery == null) {
      node.putNull("requestedDeliveryDate");
    } else {
      node.put("requestedDeliveryDate", delivery.toLocalDate().toString());
    }
    putInstant(node, "submittedAt", rs, "submitted_at");
    putInstant(node, "acceptedAt", rs, "accepted_at");
    putInstant(node, "closedAt", rs, "closed_at");
    putNullable(node, "approvedBy", rs.getString("hold_decided_by"));
    ArrayNode actions = node.putArray("allowedActions");
    allowedActions(status, caller.permissions()).forEach(actions::add);
    putNullable(node, "createdBy", rs.getString("created_by"));
    node.put("createdAt", instant(rs, "created_at"));
    node.put("updatedAt", instant(rs, "updated_at"));
    node.put("version", rs.getLong("version"));
    return node;
  }

  private static List<String> allowedActions(OrderStatus status, Set<String> permissions) {
    boolean approve = permissions.contains(Permissions.ORDERS_APPROVE);
    return switch (status) {
      case DRAFT -> List.of("submit", "cancel", "edit");
      case ON_HOLD ->
          approve ? List.of("approve", "reject", "cancel", "edit") : List.of("cancel", "edit");
      case ACCEPTED, PICKING, PACKED -> List.of("cancel");
      case DELIVERY_FAILED ->
          permissions.contains(Permissions.ORDERS_RESCHEDULE)
              ? List.of("cancel", "reschedule")
              : List.of("cancel");
      default -> List.of();
    };
  }

  /** Detail and figures for each hold reason, read without locking. */
  private List<ObjectNode> holdDetails(UUID id, ObjectNode order, String currency) {
    List<ObjectNode> out = new ArrayList<>();
    ArrayNode reasons = (ArrayNode) order.get("holdReasons");
    List<String> names = new ArrayList<>();
    reasons.forEach(r -> names.add(r.get("reason").asString()));
    for (String reason : names) {
      ObjectNode hold = json.createObjectNode();
      hold.put("reason", reason);
      ObjectNode data = hold.putObject("data");
      switch (reason) {
        case "CREDIT_LIMIT" -> {
          long total = order.get("total").get("amountMinor").asLong();
          jdbc.sql(
                  "SELECT r.credit_limit_minor, rb.balance_minor, coalesce((SELECT sum(x.total_minor) FROM"
                      + " core.orders x WHERE x.retailer_id = r.id AND x.id <> :o AND x.status IN"
                      + " ('ACCEPTED','PICKING','PACKED','DISPATCHED')), 0) AS open_minor FROM core.retailers r"
                      + " JOIN core.retailer_balances rb ON rb.retailer_id = r.id JOIN core.orders o ON o.retailer_id = r.id"
                      + " WHERE o.id = :o")
              .param("o", id)
              .query((rs, n) -> {
                long limit = rs.getLong(1);
                boolean none = rs.wasNull();
                long balance = rs.getLong(2);
                long open = rs.getLong(3);
                if (!none) {
                  data.set("creditLimit", money(limit, currency));
                  data.set("excess", money(Math.max(0, balance + open + total - limit), currency));
                }
                data.set("currentBalance", money(balance, currency));
                data.set("openOrdersValue", money(open, currency));
                data.set("orderValue", money(total, currency));
                return null;
              })
              .optional();
          hold.put("detail", "Balance plus open orders plus this order exceeds the credit limit.");
        }
        case "DISCOUNT_CAP" -> {
          data.put("capBps", capBps());
          data.put("highestManualDiscountBps", highestManualBps(id));
          hold.put("detail", "A manual discount is above the tenant cap.");
        }
        default -> {
          hold.put(
              "detail",
              "The same retailer placed the same products and quantities in the last 10 minutes.");
          jdbc.sql(
                  "SELECT core.find_possible_duplicate(o.retailer_id, o.content_hash, o.id, o.submitted_at)"
                      + " FROM core.orders o WHERE o.id = :id")
              .param("id", id)
              .query((rs, n) -> {
                String other = rs.getString(1);
                if (other != null) {
                  data.put("orderId", other);
                }
                return null;
              })
              .optional();
        }
      }
      out.add(hold);
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Request parsing
  // ------------------------------------------------------------------------------------------

  private static void unknown(JsonNode body, Set<String> allowed, List<FieldError> errors) {
    body.propertyNames()
        .forEach(name -> {
          if (!allowed.contains(name)) {
            errors.add(FieldError.atPointer("/" + name, "UNKNOWN_PROPERTY", null));
          }
        });
  }

  private List<OrderPricer.Input> parseLines(
      JsonNode lines, boolean portal, List<FieldError> errors) {
    List<OrderPricer.Input> out = new ArrayList<>();
    if (!lines.isArray()) {
      errors.add(FieldError.atPointer("/lines", "REQUIRED", "Send at least one line."));
      return out;
    }
    if (lines.isEmpty()) {
      errors.add(FieldError.atPointer("/lines", "REQUIRED", "Send at least one line."));
      return out;
    }
    if (lines.size() > 200) {
      errors.add(FieldError.atPointer("/lines", "MAX_ITEMS", "An order has at most 200 lines."));
      return out;
    }
    for (int i = 0; i < lines.size(); i++) {
      JsonNode line = lines.get(i);
      String at = "/lines/" + i;
      line.propertyNames()
          .forEach(name -> {
            if (!LINE_FIELDS.contains(name)) {
              errors.add(FieldError.atPointer(at + "/" + name, "UNKNOWN_PROPERTY", null));
            }
          });
      UUID product = uuid(line.path("productId"), at + "/productId", errors);
      UUID unit = uuid(line.path("unitId"), at + "/unitId", errors);
      JsonNode qty = line.path("quantity");
      if (!qty.isIntegralNumber() || qty.asLong() <= 0 || qty.asLong() > 1_000_000) {
        errors.add(
            FieldError.atPointer(
                at + "/quantity",
                qty.isMissingNode() ? "REQUIRED" : "INVALID_VALUE",
                "Use a whole number from 1 to 1,000,000."));
      }
      int bps = 0;
      if (line.has("manualDiscountBps")) {
        JsonNode value = line.get("manualDiscountBps");
        if (!value.isIntegralNumber() || value.asInt() < 0 || value.asInt() > 10000) {
          errors.add(
              FieldError.atPointer(at + "/manualDiscountBps", "INVALID_VALUE", "Use 0 to 10000."));
        } else {
          bps = value.asInt();
        }
        if (portal && bps != 0) {
          throw new ApiException(ErrorCode.ORDER_MANUAL_DISCOUNT_NOT_ALLOWED);
        }
      }
      if (product != null && unit != null && qty.isIntegralNumber() && qty.asLong() > 0) {
        out.add(new OrderPricer.Input(product, unit, qty.asLong(), bps));
      }
    }
    return out;
  }

  private static @Nullable UUID uuid(JsonNode node, String pointer, List<FieldError> errors) {
    if (node.isMissingNode() || node.isNull()) {
      errors.add(FieldError.atPointer(pointer, "REQUIRED", null));
      return null;
    }
    try {
      return UUID.fromString(node.asString());
    } catch (IllegalArgumentException e) {
      errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "Use a UUID."));
      return null;
    }
  }

  private static @Nullable UUID optionalUuid(
      JsonNode node, String pointer, List<FieldError> errors) {
    return node.isMissingNode() || node.isNull() ? null : uuid(node, pointer, errors);
  }

  private static String text(JsonNode node, String pointer, int max, List<FieldError> errors) {
    if (node.isMissingNode() || node.isNull()) {
      return "";
    }
    if (!node.isString()) {
      errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", null));
      return "";
    }
    String value = node.asString().trim();
    if (value.length() > max) {
      errors.add(FieldError.atPointer(pointer, "MAX_LENGTH", null));
    }
    return value;
  }

  private static @Nullable LocalDate date(JsonNode node, String pointer, List<FieldError> errors) {
    if (node.isMissingNode() || node.isNull()) {
      return null;
    }
    try {
      return LocalDate.parse(node.asString());
    } catch (DateTimeParseException e) {
      errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "Use a date like 2026-12-31."));
      return null;
    }
  }

  private static String requiredReason(JsonNode body) {
    String reason = optionalReason(body);
    if (reason == null || reason.isEmpty()) {
      throw new ApiException(ErrorCode.ORDER_REASON_REQUIRED);
    }
    return reason;
  }

  private static @Nullable String optionalReason(JsonNode body) {
    JsonNode node = body.path("reason");
    if (!node.isString() || node.asString().isBlank()) {
      return null;
    }
    String value = node.asString().trim();
    if (value.length() > 500) {
      throw ApiException.validation(FieldError.atPointer("/reason", "MAX_LENGTH", null));
    }
    return value;
  }

  private static void uuidFilter(
      Map<String, String> params, String name, String column, Where where) {
    String value = params.get(name);
    if (value == null) {
      return;
    }
    try {
      where.and(column + " = ?", UUID.fromString(value));
    } catch (IllegalArgumentException e) {
      throw ApiException.validation(FieldError.atParameter(name, "INVALID_FORMAT", "Use a UUID."));
    }
  }

  private static void instantFilter(
      Map<String, String> params, String name, String clause, Where where) {
    String value = params.get(name);
    if (value == null) {
      return;
    }
    try {
      where.and(clause, Timestamp.from(Instant.parse(value)));
    } catch (DateTimeParseException e) {
      throw ApiException.validation(
          FieldError.atParameter(
              name, "INVALID_FORMAT", "Use a UTC time like 2026-12-31T00:00:00Z."));
    }
  }

  // ------------------------------------------------------------------------------------------
  // Small helpers
  // ------------------------------------------------------------------------------------------

  private ObjectNode money(long amountMinor, String currency) {
    ObjectNode node = json.createObjectNode();
    node.put("amountMinor", amountMinor);
    node.put("currency", currency);
    return node;
  }

  private static List<String> strings(ResultSet rs, String column) throws SQLException {
    java.sql.Array array = rs.getArray(column);
    if (array == null) {
      return List.of();
    }
    return Arrays.stream((Object[]) array.getArray()).map(Object::toString).toList();
  }

  private static String instant(ResultSet rs, String column) throws SQLException {
    return Objects.requireNonNull(rs.getObject(column, OffsetDateTime.class))
        .toInstant()
        .toString();
  }

  private static void putInstant(ObjectNode node, String name, ResultSet rs, String column)
      throws SQLException {
    OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value.toInstant().toString());
    }
  }

  private static void putNullable(ObjectNode node, String name, @Nullable String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }
}
