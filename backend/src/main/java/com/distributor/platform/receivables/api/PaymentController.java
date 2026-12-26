package com.distributor.platform.receivables.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.receivables.application.PaymentAdminService;
import com.distributor.platform.receivables.application.PaymentService;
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

/** Payments: field collections and the accountant's record, verify and reject (API design 6.15). */
@RestController
@RequestMapping("/api/v1/payments")
class PaymentController {

  private final PaymentService payments;
  private final PaymentAdminService admin;
  private final Idempotency idempotency;
  private final JsonMapper json;

  PaymentController(
      PaymentService payments,
      PaymentAdminService admin,
      Idempotency idempotency,
      JsonMapper json) {
    this.payments = payments;
    this.admin = admin;
    this.idempotency = idempotency;
    this.json = json;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return admin.list(Http.params(request));
  }

  @GetMapping("/{id}")
  ResponseEntity<ObjectNode> get(@PathVariable UUID id) {
    ObjectNode body = admin.get(id);
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
  }

  @PostMapping
  ResponseEntity<ObjectNode> record(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> {
          ObjectNode created = admin.record(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, created, UUID.fromString(created.get("id").asString()));
        });
  }

  @PostMapping("/{id}/verify")
  ResponseEntity<ObjectNode> verify(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    JsonNode content = body == null ? json.createObjectNode() : body;
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        content,
        () -> new Idempotency.Outcome(HttpStatus.OK, admin.verify(id, content, ifMatch), null));
  }

  @PostMapping("/{id}/reject")
  ResponseEntity<ObjectNode> reject(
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
        () -> new Idempotency.Outcome(HttpStatus.OK, admin.reject(id, content), null));
  }

  @PostMapping("/collections")
  ResponseEntity<ObjectNode> collect(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> {
          ObjectNode created = payments.collect(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, created, UUID.fromString(created.get("id").asString()));
        });
  }
}
