package com.distributor.platform.catalogue.api;

import com.distributor.platform.catalogue.application.ProductService;
import com.distributor.platform.catalogue.application.ProductUnitService;
import com.distributor.platform.common.crud.CrudController;
import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.crud.Row;
import com.distributor.platform.common.idempotency.Idempotency;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/products")
class ProductController extends CrudController {

  private final ProductService service;
  private final ProductUnitService units;

  ProductController(ProductService service, ProductUnitService units, Idempotency idempotency) {
    super(service, idempotency);
    this.service = service;
    this.units = units;
  }

  @PostMapping("/{id}/archive")
  ResponseEntity<ObjectNode> archive(@PathVariable UUID id) {
    return Http.ok(service.archive(id));
  }

  @PostMapping("/{id}/restore")
  ResponseEntity<ObjectNode> restore(@PathVariable UUID id) {
    return Http.ok(service.restore(id));
  }

  @GetMapping("/{id}/units")
  Map<String, List<ObjectNode>> listUnits(@PathVariable UUID id) {
    return Map.of("items", units.list(id));
  }

  @PostMapping("/{id}/units")
  ResponseEntity<ObjectNode> createUnit(
      @PathVariable UUID id, @RequestBody JsonNode body, HttpServletRequest request) {
    Row row = units.create(id, body);
    return Http.created(row, request);
  }

  @PatchMapping(
      value = "/{id}/units/{unitId}",
      consumes = {"application/merge-patch+json", "application/json"})
  ResponseEntity<ObjectNode> updateUnit(
      @PathVariable UUID id,
      @PathVariable UUID unitId,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    return Http.ok(units.update(id, unitId, ifMatch, body));
  }

  @PostMapping("/{id}/units/{unitId}/archive")
  ResponseEntity<ObjectNode> archiveUnit(@PathVariable UUID id, @PathVariable UUID unitId) {
    return Http.ok(units.archive(id, unitId));
  }
}
