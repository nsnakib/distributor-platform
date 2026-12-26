package com.distributor.platform.reporting.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.reporting.application.ExportService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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

/** Asynchronous CSV exports (API design 6.13). */
@RestController
@RequestMapping("/api/v1/exports")
class ExportController {

  private final ExportService exports;
  private final Idempotency idempotency;
  private final JsonMapper json;

  ExportController(ExportService exports, Idempotency idempotency, JsonMapper json) {
    this.exports = exports;
    this.idempotency = idempotency;
    this.json = json;
  }

  @PostMapping("/{type}")
  ResponseEntity<ObjectNode> create(
      @PathVariable String type,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    JsonNode content = body == null ? json.createObjectNode() : body;
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        content,
        () -> {
          ObjectNode job = exports.create(type);
          return new Idempotency.Outcome(
              HttpStatus.ACCEPTED, job, UUID.fromString(job.get("id").asString()));
        });
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return exports.list(Http.params(request));
  }

  @GetMapping("/{id}")
  ObjectNode get(@PathVariable UUID id) {
    return exports.get(id);
  }

  @GetMapping("/{id}/download")
  ResponseEntity<byte[]> download(@PathVariable UUID id) {
    ExportService.Download file = exports.download(id);
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType("text/csv; charset=utf-8"))
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + file.fileName() + "\"")
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(file.content());
  }
}
