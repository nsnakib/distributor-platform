package com.distributor.platform.fulfilment.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.fulfilment.application.ReturnService;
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

/** Customer returns (API design 6.14). */
@RestController
@RequestMapping("/api/v1/returns")
class ReturnController {

  private final ReturnService returns;
  private final Idempotency idempotency;
  private final JsonMapper json;

  ReturnController(ReturnService returns, Idempotency idempotency, JsonMapper json) {
    this.returns = returns;
    this.idempotency = idempotency;
    this.json = json;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return returns.list(Http.params(request));
  }

  @GetMapping("/{id}")
  ResponseEntity<ObjectNode> get(@PathVariable UUID id) {
    ObjectNode body = returns.get(id);
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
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

  @PostMapping("/{id}/approve")
  ResponseEntity<ObjectNode> approve(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    return decide(id, key, body, request, returns::approve);
  }

  @PostMapping("/{id}/reject")
  ResponseEntity<ObjectNode> reject(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    return decide(id, key, body, request, returns::reject);
  }

  @PostMapping("/{id}/receive")
  ResponseEntity<ObjectNode> receive(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    return decide(id, key, body, request, returns::receive);
  }

  private ResponseEntity<ObjectNode> decide(
      UUID id,
      @Nullable String key,
      @Nullable JsonNode body,
      HttpServletRequest request,
      Action action) {
    JsonNode content = body == null ? json.createObjectNode() : body;
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        content,
        () -> new Idempotency.Outcome(HttpStatus.OK, action.apply(id, content), null));
  }

  @FunctionalInterface
  private interface Action {
    ObjectNode apply(UUID id, JsonNode body);
  }
}
