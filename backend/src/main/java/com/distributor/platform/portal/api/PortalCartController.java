package com.distributor.platform.portal.api;

import com.distributor.platform.common.web.ETags;
import com.distributor.platform.portal.application.PortalCartService;
import org.jspecify.annotations.Nullable;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** The retailer's server-side cart (API design 6.17). */
@RestController
@RequestMapping("/api/v1/portal/cart")
class PortalCartController {

  private final PortalCartService carts;

  PortalCartController(PortalCartService carts) {
    this.carts = carts;
  }

  @GetMapping
  ResponseEntity<ObjectNode> get() {
    return etag(carts.get());
  }

  @PutMapping
  ResponseEntity<ObjectNode> replace(
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    return etag(carts.replace(body, ifMatch));
  }

  @DeleteMapping
  ResponseEntity<ObjectNode> clear() {
    return etag(carts.clear());
  }

  private static ResponseEntity<ObjectNode> etag(ObjectNode cart) {
    return ResponseEntity.ok().eTag(ETags.of(cart.get("version").asLong())).body(cart);
  }
}
