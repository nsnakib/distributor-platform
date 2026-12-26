package com.distributor.platform.portal.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.portal.application.PortalReturnService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Return requests of the signed-in retailer (API design 6.17). */
@RestController
@RequestMapping("/api/v1/portal/returns")
class PortalReturnController {

  private final PortalReturnService returns;
  private final Idempotency idempotency;

  PortalReturnController(PortalReturnService returns, Idempotency idempotency) {
    this.returns = returns;
    this.idempotency = idempotency;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return returns.list(Http.params(request));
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
          ObjectNode created = returns.create(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, created, UUID.fromString(created.get("id").asString()));
        });
  }
}
