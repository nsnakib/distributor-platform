package com.distributor.platform.fulfilment.api;

import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.fulfilment.application.RescheduleService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.node.ObjectNode;

/** Reschedule of a failed delivery (API design 6.9); it belongs to fulfilment, not order entry. */
@RestController
@RequestMapping("/api/v1/orders")
class RescheduleController {

  private final RescheduleService reschedules;
  private final Idempotency idempotency;

  RescheduleController(RescheduleService reschedules, Idempotency idempotency) {
    this.reschedules = reschedules;
    this.idempotency = idempotency;
  }

  @PostMapping("/{id}/reschedule")
  ResponseEntity<ObjectNode> reschedule(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        null,
        () -> new Idempotency.Outcome(HttpStatus.OK, reschedules.reschedule(id), null));
  }
}
