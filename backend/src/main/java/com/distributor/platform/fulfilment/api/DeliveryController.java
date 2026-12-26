package com.distributor.platform.fulfilment.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.fulfilment.application.DeliveryService;
import com.distributor.platform.fulfilment.application.DeliverySyncService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Deliveries and the offline sync batch (API design 6.13). */
@RestController
@RequestMapping("/api/v1/deliveries")
class DeliveryController {

  private final DeliveryService deliveries;
  private final DeliverySyncService sync;
  private final Idempotency idempotency;

  DeliveryController(
      DeliveryService deliveries, DeliverySyncService sync, Idempotency idempotency) {
    this.deliveries = deliveries;
    this.sync = sync;
    this.idempotency = idempotency;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return deliveries.list(Http.params(request));
  }

  @GetMapping("/{id}")
  ResponseEntity<ObjectNode> get(@PathVariable UUID id) {
    ObjectNode body = deliveries.get(id);
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
  }

  @PostMapping("/{id}/confirm")
  ResponseEntity<ObjectNode> confirm(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> new Idempotency.Outcome(HttpStatus.OK, deliveries.confirm(id, body), null));
  }

  @PostMapping("/{id}/fail")
  ResponseEntity<ObjectNode> fail(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> new Idempotency.Outcome(HttpStatus.OK, deliveries.fail(id, body), null));
  }

  @PostMapping("/{id}/returns")
  ResponseEntity<ObjectNode> recordReturn(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> {
          ObjectNode created = deliveries.recordReturn(id, body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, created, UUID.fromString(created.get("id").asString()));
        });
  }

  @PostMapping("/sync")
  ObjectNode sync(@RequestBody JsonNode body, HttpServletRequest request) {
    return sync.sync(body, request);
  }
}
