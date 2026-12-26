package com.distributor.platform.receivables.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.receivables.application.ReceivableAdjustmentService;
import com.distributor.platform.receivables.application.StatementService;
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

/** Receivable adjustments (four-eyes) and the retailer statement (API design 6.15, 6.16). */
@RestController
@RequestMapping("/api/v1")
class ReceivableAdjustmentController {

  private final ReceivableAdjustmentService adjustments;
  private final StatementService statements;
  private final Idempotency idempotency;
  private final JsonMapper json;

  ReceivableAdjustmentController(
      ReceivableAdjustmentService adjustments,
      StatementService statements,
      Idempotency idempotency,
      JsonMapper json) {
    this.adjustments = adjustments;
    this.statements = statements;
    this.idempotency = idempotency;
    this.json = json;
  }

  @GetMapping("/receivables/adjustments")
  Page<ObjectNode> list(HttpServletRequest request) {
    return adjustments.list(Http.params(request));
  }

  @PostMapping("/receivables/adjustments")
  ResponseEntity<ObjectNode> request(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> {
          ObjectNode created = adjustments.request(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, created, UUID.fromString(created.get("id").asString()));
        });
  }

  @PostMapping("/receivables/adjustments/{id}/approve")
  ResponseEntity<ObjectNode> approve(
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
        () -> new Idempotency.Outcome(HttpStatus.OK, adjustments.approve(id), null));
  }

  @PostMapping("/receivables/adjustments/{id}/reject")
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
        () -> new Idempotency.Outcome(HttpStatus.OK, adjustments.reject(id, content), null));
  }

  @GetMapping("/retailers/{id}/statement")
  ResponseEntity<ObjectNode> statement(@PathVariable UUID id, HttpServletRequest request) {
    ObjectNode body = statements.statement(id, Http.params(request));
    return ResponseEntity.ok().header("Cache-Control", "private, no-cache").body(body);
  }
}
