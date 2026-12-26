package com.distributor.platform.imports.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.imports.application.ImportService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/imports")
class ImportController {

  private static final MediaType CSV = MediaType.parseMediaType("text/csv;charset=UTF-8");

  private final ImportService service;

  ImportController(ImportService service) {
    this.service = service;
  }

  @GetMapping("/templates/{type}")
  ResponseEntity<byte[]> template(@PathVariable String type) {
    return csv(service.template(type));
  }

  @PostMapping("/{type}")
  ResponseEntity<ObjectNode> create(
      @PathVariable String type,
      @RequestParam("file") MultipartFile file,
      @RequestParam(value = "warehouseId", required = false) @Nullable UUID warehouseId,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String idempotencyKey) {
    byte[] content;
    try {
      content = file.getBytes();
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
    ObjectNode job =
        service.create(type, file.getOriginalFilename(), content, idempotencyKey, warehouseId);
    return ResponseEntity.accepted()
        .location(URI.create("/api/v1/imports/" + job.get("id").asString()))
        .body(job);
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return service.list(Http.params(request));
  }

  @GetMapping("/{id}")
  ObjectNode get(@PathVariable UUID id) {
    return service.get(id);
  }

  @GetMapping("/{id}/error-report")
  ResponseEntity<byte[]> errorReport(@PathVariable UUID id) {
    return csv(service.errorReport(id));
  }

  @PostMapping("/{id}/cancel")
  ObjectNode cancel(@PathVariable UUID id) {
    return service.cancel(id);
  }

  private static ResponseEntity<byte[]> csv(ImportService.Download download) {
    return ResponseEntity.ok()
        .contentType(CSV)
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            ContentDisposition.attachment().filename(download.fileName()).build().toString())
        .body(download.content());
  }
}
