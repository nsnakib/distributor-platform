package com.distributor.platform.pricing.api;

import com.distributor.platform.common.crud.CrudController;
import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.pricing.application.PriceListItemService;
import com.distributor.platform.pricing.application.PriceListService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/price-lists")
class PriceListController extends CrudController {

  private final PriceListService service;
  private final PriceListItemService items;

  PriceListController(
      PriceListService service, PriceListItemService items, Idempotency idempotency) {
    super(service, idempotency);
    this.service = service;
    this.items = items;
  }

  @PostMapping("/{id}/archive")
  ResponseEntity<ObjectNode> archive(@PathVariable UUID id) {
    return Http.ok(service.archive(id));
  }

  @PostMapping("/{id}/restore")
  ResponseEntity<ObjectNode> restore(@PathVariable UUID id) {
    return Http.ok(service.restore(id));
  }

  @GetMapping("/{id}/items")
  Page<ObjectNode> listItems(@PathVariable UUID id, HttpServletRequest request) {
    return items.list(id, Http.params(request));
  }

  @PutMapping("/{id}/items")
  ResponseEntity<ObjectNode> upsertItems(
      @PathVariable UUID id,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    return Http.ok(items.upsert(id, ifMatch, body));
  }

  @DeleteMapping("/{id}/items/{itemId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteItem(@PathVariable UUID id, @PathVariable UUID itemId) {
    items.delete(id, itemId);
  }
}
