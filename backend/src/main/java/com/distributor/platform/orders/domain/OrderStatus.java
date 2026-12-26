package com.distributor.platform.orders.domain;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * The canonical order state machine (API design 6.9). Every transition the platform allows is in
 * this table; anything else is ORDER_INVALID_TRANSITION. SUBMITTED is transient inside submit.
 */
public enum OrderStatus {
  DRAFT,
  SUBMITTED,
  ON_HOLD,
  ACCEPTED,
  REJECTED,
  PICKING,
  PACKED,
  DISPATCHED,
  DELIVERED,
  PARTIALLY_DELIVERED,
  DELIVERY_FAILED,
  CANCELLED;

  /** An action that moves an order. */
  public enum Action {
    SUBMIT,
    ACCEPT,
    HOLD,
    APPROVE,
    REJECT,
    CANCEL,
    START_PICKING,
    PACK,
    DISPATCH,
    DELIVER,
    DELIVER_PARTIALLY,
    FAIL_DELIVERY,
    RESCHEDULE
  }

  private static final Map<OrderStatus, Map<Action, OrderStatus>> TABLE =
      new EnumMap<>(OrderStatus.class);

  static {
    put(DRAFT, Action.SUBMIT, SUBMITTED);
    put(DRAFT, Action.CANCEL, CANCELLED);
    put(SUBMITTED, Action.ACCEPT, ACCEPTED);
    put(SUBMITTED, Action.HOLD, ON_HOLD);
    put(SUBMITTED, Action.REJECT, REJECTED);
    put(SUBMITTED, Action.CANCEL, CANCELLED);
    put(ON_HOLD, Action.APPROVE, ACCEPTED);
    put(ON_HOLD, Action.REJECT, REJECTED);
    put(ON_HOLD, Action.CANCEL, CANCELLED);
    put(ACCEPTED, Action.START_PICKING, PICKING);
    put(ACCEPTED, Action.CANCEL, CANCELLED);
    put(PICKING, Action.PACK, PACKED);
    put(PICKING, Action.CANCEL, CANCELLED);
    put(PACKED, Action.DISPATCH, DISPATCHED);
    put(PACKED, Action.CANCEL, CANCELLED);
    put(DISPATCHED, Action.DELIVER, DELIVERED);
    put(DISPATCHED, Action.DELIVER_PARTIALLY, PARTIALLY_DELIVERED);
    put(DISPATCHED, Action.FAIL_DELIVERY, DELIVERY_FAILED);
    put(DELIVERY_FAILED, Action.RESCHEDULE, PACKED);
    put(DELIVERY_FAILED, Action.CANCEL, CANCELLED);
  }

  private static void put(OrderStatus from, Action action, OrderStatus to) {
    TABLE.computeIfAbsent(from, k -> new EnumMap<>(Action.class)).put(action, to);
  }

  /** The status after the action, or empty when the action is not allowed here. */
  public Optional<OrderStatus> after(Action action) {
    return Optional.ofNullable(TABLE.getOrDefault(this, Map.of()).get(action));
  }

  public List<Action> allowedActions() {
    return List.copyOf(TABLE.getOrDefault(this, Map.of()).keySet());
  }

  /** Statuses a retailer's credit exposure includes (D22). */
  public boolean countsTowardsCredit() {
    return this == ACCEPTED || this == PICKING || this == PACKED || this == DISPATCHED;
  }

  /** Statuses in which the order's lines may still be edited. */
  public boolean isEditable() {
    return this == DRAFT || this == ON_HOLD;
  }

  /** No further transition is possible. */
  public boolean isFinal() {
    return TABLE.getOrDefault(this, Map.of()).isEmpty();
  }
}
