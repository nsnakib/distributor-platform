package com.distributor.platform.partners.api;

import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.security.TenantResolutionFilter;
import com.distributor.platform.partners.application.RetailerUserService;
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

/** Portal users of a retailer (API design 6.6). */
@RestController
@RequestMapping("/api/v1/retailers/{id}/users")
class RetailerUserController {

  private final RetailerUserService service;
  private final Idempotency idempotency;

  RetailerUserController(RetailerUserService service, Idempotency idempotency) {
    this.service = service;
    this.idempotency = idempotency;
  }

  @GetMapping
  ObjectNode list(@PathVariable UUID id) {
    return service.list(id);
  }

  @PostMapping
  ResponseEntity<ObjectNode> invite(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        body,
        () -> {
          ObjectNode item = service.invite(id, body, TenantResolutionFilter.requireTenant(request));
          return new Idempotency.Outcome(
              HttpStatus.CREATED, item, UUID.fromString(item.get("id").asString()));
        });
  }

  @PostMapping("/{userId}/deactivate")
  ObjectNode deactivate(@PathVariable UUID id, @PathVariable UUID userId) {
    return service.deactivate(id, userId);
  }
}
