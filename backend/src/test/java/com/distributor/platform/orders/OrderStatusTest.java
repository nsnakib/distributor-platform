package com.distributor.platform.orders;

import static org.assertj.core.api.Assertions.assertThat;

import com.distributor.platform.orders.domain.OrderStatus;
import com.distributor.platform.orders.domain.OrderStatus.Action;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** BE-3.03: the state machine, checked for every status and action pair. */
class OrderStatusTest {

  private static final Map<OrderStatus, Map<Action, OrderStatus>> EXPECTED =
      Map.of(
          OrderStatus.DRAFT,
              Map.of(Action.SUBMIT, OrderStatus.SUBMITTED, Action.CANCEL, OrderStatus.CANCELLED),
          OrderStatus.SUBMITTED,
              Map.of(
                  Action.ACCEPT, OrderStatus.ACCEPTED,
                  Action.HOLD, OrderStatus.ON_HOLD,
                  Action.REJECT, OrderStatus.REJECTED,
                  Action.CANCEL, OrderStatus.CANCELLED),
          OrderStatus.ON_HOLD,
              Map.of(
                  Action.APPROVE,
                  OrderStatus.ACCEPTED,
                  Action.REJECT,
                  OrderStatus.REJECTED,
                  Action.CANCEL,
                  OrderStatus.CANCELLED),
          OrderStatus.ACCEPTED,
              Map.of(
                  Action.START_PICKING, OrderStatus.PICKING, Action.CANCEL, OrderStatus.CANCELLED),
          OrderStatus.PICKING,
              Map.of(Action.PACK, OrderStatus.PACKED, Action.CANCEL, OrderStatus.CANCELLED),
          OrderStatus.PACKED,
              Map.of(Action.DISPATCH, OrderStatus.DISPATCHED, Action.CANCEL, OrderStatus.CANCELLED),
          OrderStatus.DISPATCHED,
              Map.of(
                  Action.DELIVER, OrderStatus.DELIVERED,
                  Action.DELIVER_PARTIALLY, OrderStatus.PARTIALLY_DELIVERED,
                  Action.FAIL_DELIVERY, OrderStatus.DELIVERY_FAILED),
          OrderStatus.DELIVERY_FAILED,
              Map.of(Action.RESCHEDULE, OrderStatus.PACKED, Action.CANCEL, OrderStatus.CANCELLED));

  @Test
  void everyStatusAndActionPairIsEitherTheExpectedTransitionOrRefused() {
    for (OrderStatus status : OrderStatus.values()) {
      for (Action action : Action.values()) {
        Map<Action, OrderStatus> allowed = EXPECTED.getOrDefault(status, Map.of());
        assertThat(status.after(action))
            .as(status + " + " + action)
            .isEqualTo(java.util.Optional.ofNullable(allowed.get(action)));
      }
      assertThat(Set.copyOf(status.allowedActions()))
          .isEqualTo(EXPECTED.getOrDefault(status, Map.of()).keySet());
    }
  }

  @Test
  void finalStatesHaveNoWayOut() {
    for (OrderStatus status :
        Set.of(
            OrderStatus.REJECTED,
            OrderStatus.CANCELLED,
            OrderStatus.DELIVERED,
            OrderStatus.PARTIALLY_DELIVERED)) {
      assertThat(status.isFinal()).as(status.name()).isTrue();
    }
    assertThat(OrderStatus.ACCEPTED.isFinal()).isFalse();
  }

  @Test
  void creditExposureAndEditRules() {
    assertThat(
            Set.of(
                OrderStatus.ACCEPTED,
                OrderStatus.PICKING,
                OrderStatus.PACKED,
                OrderStatus.DISPATCHED))
        .allMatch(OrderStatus::countsTowardsCredit);
    assertThat(OrderStatus.ON_HOLD.countsTowardsCredit()).isFalse();
    assertThat(OrderStatus.DRAFT.isEditable()).isTrue();
    assertThat(OrderStatus.ON_HOLD.isEditable()).isTrue();
    assertThat(OrderStatus.ACCEPTED.isEditable()).isFalse();
  }
}
