package com.distributor.platform.portal.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.portal.application.PortalCartService;
import com.distributor.platform.portal.application.PortalOrderService;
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
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Checkout and tracking for the retailer's own orders (API design 6.17). */
@RestController
@RequestMapping("/api/v1/portal/orders")
class PortalOrderController {

  private final PortalOrderService orders;
  private final PortalCartService carts;
  private final Idempotency idempotency;
  private final JsonMapper json;

  PortalOrderController(
      PortalOrderService orders,
      PortalCartService carts,
      Idempotency idempotency,
      JsonMapper json) {
    this.orders = orders;
    this.carts = carts;
    this.idempotency = idempotency;
    this.json = json;
  }

  @PostMapping
  ResponseEntity<ObjectNode> place(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> {
          ObjectNode order = orders.place(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, order, UUID.fromString(order.get("id").asString()));
        });
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return orders.list(Http.params(request));
  }

  @GetMapping("/{id}")
  ResponseEntity<ObjectNode> get(@PathVariable UUID id) {
    ObjectNode body = orders.get(id);
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
  }

  @PostMapping("/{id}/cancel")
  ResponseEntity<ObjectNode> cancel(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    JsonNode content = body == null ? json.createObjectNode() : body;
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        content,
        () -> new Idempotency.Outcome(HttpStatus.OK, orders.cancel(id, content), null));
  }

  @PostMapping("/{id}/reorder")
  ResponseEntity<ObjectNode> reorder(@PathVariable UUID id) {
    ObjectNode cart = carts.reorder(id);
    return ResponseEntity.ok().eTag(ETags.of(cart.get("version").asLong())).body(cart);
  }
}
