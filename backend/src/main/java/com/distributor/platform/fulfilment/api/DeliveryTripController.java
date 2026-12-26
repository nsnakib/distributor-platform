package com.distributor.platform.fulfilment.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.fulfilment.application.TripCheckInService;
import com.distributor.platform.fulfilment.application.TripService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Delivery trips (API design 6.12): planning and dispatch. */
@RestController
@RequestMapping("/api/v1/delivery-trips")
class DeliveryTripController {

  private final TripService trips;
  private final TripCheckInService checkIns;
  private final Idempotency idempotency;

  DeliveryTripController(TripService trips, TripCheckInService checkIns, Idempotency idempotency) {
    this.trips = trips;
    this.checkIns = checkIns;
    this.idempotency = idempotency;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return trips.list(Http.params(request));
  }

  @GetMapping("/{id}")
  ResponseEntity<ObjectNode> get(@PathVariable UUID id) {
    return versioned(trips.get(id));
  }

  @PostMapping
  ResponseEntity<ObjectNode> create(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> {
          ObjectNode trip = trips.create(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, trip, UUID.fromString(trip.get("id").asString()));
        });
  }

  @PatchMapping(
      value = "/{id}",
      consumes = {"application/merge-patch+json", "application/json"})
  ResponseEntity<ObjectNode> patch(
      @PathVariable UUID id,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    return versioned(trips.patch(id, body, ifMatch));
  }

  @PutMapping("/{id}/orders")
  ResponseEntity<ObjectNode> replaceOrders(@PathVariable UUID id, @RequestBody JsonNode body) {
    return versioned(trips.replaceOrders(id, body));
  }

  @PostMapping("/{id}/dispatch")
  ResponseEntity<ObjectNode> dispatch(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        null,
        () -> new Idempotency.Outcome(HttpStatus.OK, trips.dispatch(id), null));
  }

  @PostMapping("/{id}/mark-returned")
  ResponseEntity<ObjectNode> markReturned(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        null,
        () -> new Idempotency.Outcome(HttpStatus.OK, checkIns.markReturned(id), null));
  }

  @GetMapping("/{id}/check-in-sheet")
  ObjectNode checkInSheet(@PathVariable UUID id) {
    return checkIns.sheet(id);
  }

  @PostMapping("/{id}/check-in")
  ResponseEntity<ObjectNode> checkIn(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> new Idempotency.Outcome(HttpStatus.OK, checkIns.checkIn(id, body), null));
  }

  @PostMapping("/{id}/cancel")
  ResponseEntity<ObjectNode> cancel(@PathVariable UUID id) {
    return versioned(trips.cancel(id));
  }

  private static ResponseEntity<ObjectNode> versioned(ObjectNode body) {
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
  }
}
