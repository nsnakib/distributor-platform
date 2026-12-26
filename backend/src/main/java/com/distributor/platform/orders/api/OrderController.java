package com.distributor.platform.orders.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.orders.application.OrderService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Orders and their transitions (API design 6.9). */
@RestController
@RequestMapping("/api/v1/orders")
class OrderController {

  private final OrderService orders;
  private final Idempotency idempotency;
  private final JsonMapper json;

  OrderController(OrderService orders, Idempotency idempotency, JsonMapper json) {
    this.orders = orders;
    this.idempotency = idempotency;
    this.json = json;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return orders.list(Http.params(request));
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
          ObjectNode order = orders.create(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, order, UUID.fromString(order.get("id").asString()));
        });
  }

  @GetMapping("/{id}")
  ResponseEntity<ObjectNode> get(@PathVariable UUID id) {
    return etag(orders.get(id));
  }

  @PatchMapping("/{id}")
  ResponseEntity<ObjectNode> patch(
      @PathVariable UUID id,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    return etag(orders.patch(id, body, ifMatch));
  }

  @GetMapping("/{id}/history")
  ObjectNode history(@PathVariable UUID id) {
    return orders.history(id);
  }

  @PostMapping("/{id}/submit")
  ResponseEntity<ObjectNode> submit(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      HttpServletRequest request) {
    return idempotency.run(
        request, key, Idempotency.Mode.REQUIRED, null, () -> ok(orders.submit(id, ifMatch)));
  }

  @PostMapping("/{id}/approve")
  ResponseEntity<ObjectNode> approve(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    JsonNode content = body == null ? json.createObjectNode() : body;
    return idempotency.run(
        request, key, Idempotency.Mode.OPTIONAL, content, () -> ok(orders.approve(id, content)));
  }

  @PostMapping("/{id}/reject")
  ResponseEntity<ObjectNode> reject(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    JsonNode content = body == null ? json.createObjectNode() : body;
    return idempotency.run(
        request, key, Idempotency.Mode.OPTIONAL, content, () -> ok(orders.reject(id, content)));
  }

  @PostMapping("/{id}/cancel")
  ResponseEntity<ObjectNode> cancel(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    JsonNode content = body == null ? json.createObjectNode() : body;
    return idempotency.run(
        request, key, Idempotency.Mode.OPTIONAL, content, () -> ok(orders.cancel(id, content)));
  }

  private static Idempotency.Outcome ok(ObjectNode body) {
    return new Idempotency.Outcome(HttpStatus.OK, body, null);
  }

  private static ResponseEntity<ObjectNode> etag(ObjectNode body) {
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
  }
}
