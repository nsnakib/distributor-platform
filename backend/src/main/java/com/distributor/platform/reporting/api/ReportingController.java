package com.distributor.platform.reporting.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.reporting.application.AuditLogService;
import com.distributor.platform.reporting.application.DashboardService;
import com.distributor.platform.reporting.application.DiscrepancyService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Discrepancies, audit log and dashboard (API design 6.16). */
@RestController
@RequestMapping("/api/v1")
class ReportingController {

  private final DiscrepancyService discrepancies;
  private final AuditLogService auditLog;
  private final DashboardService dashboard;
  private final Idempotency idempotency;
  private final JsonMapper json;

  ReportingController(
      DiscrepancyService discrepancies,
      AuditLogService auditLog,
      DashboardService dashboard,
      Idempotency idempotency,
      JsonMapper json) {
    this.discrepancies = discrepancies;
    this.auditLog = auditLog;
    this.dashboard = dashboard;
    this.idempotency = idempotency;
    this.json = json;
  }

  @GetMapping("/discrepancies")
  Page<ObjectNode> listDiscrepancies(HttpServletRequest request) {
    return discrepancies.list(Http.params(request));
  }

  @GetMapping("/discrepancies/{id}")
  ResponseEntity<ObjectNode> getDiscrepancy(@PathVariable UUID id) {
    ObjectNode body = discrepancies.get(id);
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
  }

  @PostMapping("/discrepancies/{id}/resolve")
  ResponseEntity<ObjectNode> resolve(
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
        () -> new Idempotency.Outcome(HttpStatus.OK, discrepancies.resolve(id, content), null));
  }

  @GetMapping("/audit-log")
  Page<ObjectNode> auditLog(HttpServletRequest request) {
    return auditLog.list(Http.params(request));
  }

  @GetMapping("/dashboard/summary")
  ResponseEntity<ObjectNode> summary(@RequestParam(required = false) @Nullable String warehouseId) {
    UUID warehouse = null;
    if (warehouseId != null) {
      try {
        warehouse = UUID.fromString(warehouseId);
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(
            FieldError.atParameter("warehouseId", "INVALID_FORMAT", "Use an id."));
      }
    }
    return ResponseEntity.ok()
        .cacheControl(CacheControl.maxAge(java.time.Duration.ofSeconds(60)).cachePrivate())
        .body(dashboard.summary(warehouse));
  }
}
