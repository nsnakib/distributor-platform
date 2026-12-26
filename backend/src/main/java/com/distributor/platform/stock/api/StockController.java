package com.distributor.platform.stock.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.stock.application.AdjustmentService;
import com.distributor.platform.stock.application.ReceiptService;
import com.distributor.platform.stock.application.StockCountService;
import com.distributor.platform.stock.application.StockQueryService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Stock: balances, ledger, receipts, adjustments and cycle counts (API design 6.10). */
@RestController
@RequestMapping("/api/v1/stock")
class StockController {

  private final StockQueryService queries;
  private final ReceiptService receipts;
  private final AdjustmentService adjustments;
  private final StockCountService counts;
  private final Idempotency idempotency;
  private final JsonMapper json;

  StockController(
      StockQueryService queries,
      ReceiptService receipts,
      AdjustmentService adjustments,
      StockCountService counts,
      Idempotency idempotency,
      JsonMapper json) {
    this.queries = queries;
    this.receipts = receipts;
    this.adjustments = adjustments;
    this.counts = counts;
    this.idempotency = idempotency;
    this.json = json;
  }

  @GetMapping("/balances")
  Page<ObjectNode> balances(HttpServletRequest request) {
    return queries.balances(Http.params(request));
  }

  @GetMapping("/movements")
  Page<ObjectNode> movements(HttpServletRequest request) {
    return queries.movements(Http.params(request));
  }

  @PostMapping("/receipts")
  ResponseEntity<ObjectNode> receive(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> {
          ObjectNode receipt = receipts.create(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, receipt, UUID.fromString(receipt.get("receiptId").asString()));
        });
  }

  @GetMapping("/receipts/{receiptId}")
  ObjectNode receipt(@PathVariable UUID receiptId) {
    List<ObjectNode> movements = queries.receiptMovements(receiptId);
    ObjectNode out = json.createObjectNode();
    out.put("receiptId", receiptId.toString());
    out.set("movements", json.createArrayNode().addAll(movements));
    return out;
  }

  @GetMapping("/adjustments")
  Page<ObjectNode> adjustments(HttpServletRequest request) {
    return adjustments.list(Http.params(request));
  }

  @PostMapping("/adjustments")
  ResponseEntity<ObjectNode> requestAdjustment(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request, key, Idempotency.Mode.REQUIRED, body, () -> created(adjustments.request(body)));
  }

  @GetMapping("/adjustments/{id}")
  ResponseEntity<ObjectNode> adjustment(@PathVariable UUID id) {
    return etag(adjustments.get(id));
  }

  @PostMapping("/adjustments/{id}/approve")
  ResponseEntity<ObjectNode> approve(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      HttpServletRequest request) {
    return idempotency.run(
        request, key, Idempotency.Mode.OPTIONAL, null, () -> ok(adjustments.approve(id)));
  }

  @PostMapping("/adjustments/{id}/reject")
  ResponseEntity<ObjectNode> reject(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request, key, Idempotency.Mode.OPTIONAL, body, () -> ok(adjustments.reject(id, body)));
  }

  @GetMapping("/counts")
  Page<ObjectNode> counts(HttpServletRequest request) {
    return counts.list(Http.params(request));
  }

  @PostMapping("/counts")
  ResponseEntity<ObjectNode> startCount(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request, key, Idempotency.Mode.REQUIRED, body, () -> created(counts.create(body)));
  }

  @GetMapping("/counts/{id}")
  ResponseEntity<ObjectNode> count(@PathVariable UUID id) {
    return etag(counts.get(id));
  }

  @PutMapping("/counts/{id}/lines")
  ResponseEntity<ObjectNode> countLines(@PathVariable UUID id, @RequestBody JsonNode body) {
    return etag(counts.replaceLines(id, body));
  }

  @PostMapping("/counts/{id}/submit")
  ResponseEntity<ObjectNode> submitCount(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      HttpServletRequest request) {
    return idempotency.run(
        request, key, Idempotency.Mode.OPTIONAL, null, () -> ok(counts.submit(id)));
  }

  private static Idempotency.Outcome created(ObjectNode body) {
    return new Idempotency.Outcome(
        HttpStatus.CREATED, body, UUID.fromString(body.get("id").asString()));
  }

  private static Idempotency.Outcome ok(ObjectNode body) {
    return new Idempotency.Outcome(HttpStatus.OK, body, null);
  }

  private static ResponseEntity<ObjectNode> etag(ObjectNode body) {
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
  }
}
