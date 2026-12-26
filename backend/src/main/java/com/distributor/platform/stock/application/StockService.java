package com.distributor.platform.stock.application;

import com.distributor.platform.common.audit.AuditWriter.Actor;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.tenant.TenantContext;
import io.micrometer.core.instrument.MeterRegistry;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * The only writer of stock (BE-4.01): every change is a ledger movement plus the balance update in
 * the caller's transaction. Balance rows are locked in a fixed order (warehouse, then product id)
 * so two orders that need the same products can never deadlock, and the database constraints
 * (reserved <= on_hand, on_hand >= 0) are the last line of defence.
 */
@Service
public class StockService {

  /** Base-unit quantity of one product. */
  public record Need(UUID productId, long qtyBase) {

    public Need {
      if (qtyBase <= 0) {
        throw new IllegalArgumentException("Quantity must be positive");
      }
    }
  }

  /** Where a movement came from. */
  public record Ref(String type, UUID id) {}

  private final JdbcClient jdbc;
  private final MeterRegistry meters;

  public StockService(JdbcClient jdbc, MeterRegistry meters) {
    this.jdbc = jdbc;
    this.meters = meters;
  }

  /** On hand and reserved of each product in a warehouse (missing rows are zero). */
  @Transactional(propagation = Propagation.MANDATORY)
  public Map<UUID, long[]> balances(UUID warehouseId, List<UUID> productIds, boolean lock) {
    Map<UUID, long[]> out = new HashMap<>();
    productIds.stream().distinct().sorted().forEach(id -> out.put(id, new long[] {0, 0}));
    for (UUID product : out.keySet().stream().sorted().toList()) {
      jdbc.sql(
              "SELECT on_hand, reserved FROM core.stock_balances WHERE warehouse_id = :w AND product_id = :p"
                  + (lock ? " FOR UPDATE" : ""))
          .param("w", warehouseId)
          .param("p", product)
          .query((rs, n) -> new long[] {rs.getLong(1), rs.getLong(2)})
          .optional()
          .ifPresent(v -> out.put(product, v));
    }
    return out;
  }

  /** Reserves every need or none: STOCK_INSUFFICIENT lists each short product. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void reserve(UUID warehouseId, List<Need> needs, Ref ref, Actor actor) {
    List<Need> merged = merge(needs);
    Map<UUID, long[]> balances =
        balances(warehouseId, merged.stream().map(Need::productId).toList(), true);
    List<FieldError> short_ = new ArrayList<>();
    for (Need need : merged) {
      long[] balance = java.util.Objects.requireNonNull(balances.get(need.productId()));
      long available = balance[0] - balance[1];
      if (available < need.qtyBase()) {
        short_.add(
            new FieldError(
                "/productId",
                null,
                "STOCK_INSUFFICIENT",
                null,
                Map.of(
                    "productId", need.productId().toString(),
                    "requestedBase", need.qtyBase(),
                    "availableBase", Math.max(0, available))));
      }
    }
    if (!short_.isEmpty()) {
      meters.counter("stock.reservations", "result", "insufficient").increment();
      throw new ApiException(ErrorCode.STOCK_INSUFFICIENT, null, Map.of(), short_, null);
    }
    meters.counter("stock.reservations", "result", "reserved").increment();
    for (Need need : merged) {
      post(
          "RESERVE",
          warehouseId,
          need.productId(),
          need.qtyBase(),
          0,
          need.qtyBase(),
          ref,
          null,
          actor,
          null,
          null);
    }
  }

  /** Gives reserved stock back (cancel, short pick). Never exceeds what is reserved. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void release(UUID warehouseId, List<Need> needs, Ref ref, Actor actor) {
    for (Need need : merge(needs)) {
      post(
          "RELEASE",
          warehouseId,
          need.productId(),
          need.qtyBase(),
          0,
          -need.qtyBase(),
          ref,
          null,
          actor,
          null,
          null);
    }
  }

  /** Goods leave the warehouse on a trip: on hand and reserved both drop. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void dispatch(UUID warehouseId, List<Need> needs, Ref ref, Actor actor) {
    for (Need need : merge(needs)) {
      post(
          "DISPATCH",
          warehouseId,
          need.productId(),
          need.qtyBase(),
          -need.qtyBase(),
          -need.qtyBase(),
          ref,
          null,
          actor,
          null,
          null);
    }
  }

  /** Undelivered goods counted back at trip check-in (D24): on hand grows, nothing is reserved. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void deliveryReturn(UUID warehouseId, UUID productId, long qtyBase, Ref ref, Actor actor) {
    post(
        "DELIVERY_RETURN",
        warehouseId,
        productId,
        qtyBase,
        qtyBase,
        0,
        ref,
        null,
        actor,
        null,
        null);
  }

  /** Goods a retailer returned after delivery and the warehouse received (D26). */
  @Transactional(propagation = Propagation.MANDATORY)
  public void customerReturn(UUID warehouseId, UUID productId, long qtyBase, Ref ref, Actor actor) {
    post(
        "CUSTOMER_RETURN",
        warehouseId,
        productId,
        qtyBase,
        qtyBase,
        0,
        ref,
        null,
        actor,
        null,
        null);
  }

  /** Goods in: on hand grows. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void receive(
      UUID warehouseId,
      UUID productId,
      long qtyBase,
      Ref ref,
      @Nullable String reason,
      Actor actor,
      @Nullable Instant occurredAt) {
    post(
        "RECEIPT",
        warehouseId,
        productId,
        qtyBase,
        qtyBase,
        0,
        ref,
        reason,
        actor,
        null,
        occurredAt);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void openingBalance(UUID warehouseId, UUID productId, long qtyBase, Ref ref, Actor actor) {
    post(
        "OPENING_BALANCE",
        warehouseId,
        productId,
        qtyBase,
        qtyBase,
        0,
        ref,
        null,
        actor,
        null,
        null);
  }

  /** Approved adjustment; OUT may not take on hand below what is reserved. */
  @Transactional(propagation = Propagation.MANDATORY)
  public UUID adjust(
      UUID warehouseId,
      UUID productId,
      long qtyBase,
      boolean in,
      Ref ref,
      String reason,
      Actor actor,
      UUID approvedBy) {
    return post(
        in ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT",
        warehouseId,
        productId,
        qtyBase,
        in ? qtyBase : -qtyBase,
        0,
        ref,
        reason,
        actor,
        approvedBy,
        null);
  }

  private UUID post(
      String type,
      UUID warehouseId,
      UUID productId,
      long qty,
      long onHandDelta,
      long reservedDelta,
      Ref ref,
      @Nullable String reason,
      Actor actor,
      @Nullable UUID approvedBy,
      @Nullable Instant occurredAt) {
    UUID tenant = TenantContext.requireTenantId();
    jdbc.sql(
            "INSERT INTO core.stock_balances (tenant_id, warehouse_id, product_id) VALUES (:t, :w, :p)"
                + " ON CONFLICT DO NOTHING")
        .param("t", tenant)
        .param("w", warehouseId)
        .param("p", productId)
        .update();
    // Conditional update: the row lock is taken here, so the check and the change cannot
    // interleave.
    int changed =
        jdbc.sql(
                "UPDATE core.stock_balances SET on_hand = on_hand + :oh, reserved = reserved + :rs,"
                    + " last_movement_at = now(), updated_at = now(), version = version + 1"
                    + " WHERE warehouse_id = :w AND product_id = :p AND on_hand + :oh >= 0 AND reserved + :rs >= 0"
                    + " AND reserved + :rs <= on_hand + :oh")
            .param("oh", onHandDelta)
            .param("rs", reservedDelta)
            .param("w", warehouseId)
            .param("p", productId)
            .update();
    if (changed == 0) {
      long[] now =
          java.util.Objects.requireNonNull(
              balances(warehouseId, List.of(productId), false).get(productId));
      throw new ApiException(
          ErrorCode.STOCK_INSUFFICIENT,
          null,
          Map.of(),
          List.of(
              new FieldError(
                  "/productId",
                  null,
                  "STOCK_INSUFFICIENT",
                  null,
                  Map.of(
                      "productId", productId.toString(),
                      "requestedBase", qty,
                      "availableBase", Math.max(0, now[0] - now[1])))),
          null);
    }
    UUID movementId = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.stock_movements (id, tenant_id, warehouse_id, product_id, movement_type, qty_base,"
                + " on_hand_delta, reserved_delta, ref_type, ref_id, reason, actor_type, actor_id, actor_label,"
                + " approved_by, occurred_at) VALUES (:id, :t, :w, :p, :type, :qty, :oh, :rs, :refType, :refId,"
                + " :reason, :actorType, :actorId, :actorLabel, :approved, :occurred)")
        .param("id", movementId)
        .param("t", tenant)
        .param("w", warehouseId)
        .param("p", productId)
        .param("type", type)
        .param("qty", qty)
        .param("oh", onHandDelta)
        .param("rs", reservedDelta)
        .param("refType", ref.type())
        .param("refId", ref.id())
        .param("reason", reason)
        .param("actorType", actor.type())
        .param("actorId", actor.id())
        .param("actorLabel", actor.label())
        .param("approved", approvedBy)
        .param("occurred", occurredAt == null ? null : java.sql.Timestamp.from(occurredAt))
        .update();
    return movementId;
  }

  /** Same product twice becomes one need; sorted by product id (the locking order). */
  private static List<Need> merge(List<Need> needs) {
    Map<UUID, Long> sum = new LinkedHashMap<>();
    needs.forEach(n -> sum.merge(n.productId(), n.qtyBase(), Long::sum));
    return sum.entrySet().stream()
        .sorted(Map.Entry.comparingByKey(Comparator.naturalOrder()))
        .map(e -> new Need(e.getKey(), e.getValue()))
        .toList();
  }
}
