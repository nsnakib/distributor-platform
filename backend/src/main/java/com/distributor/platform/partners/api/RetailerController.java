package com.distributor.platform.partners.api;

import com.distributor.platform.common.crud.CrudController;
import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.partners.application.RetailerService;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/retailers")
class RetailerController extends CrudController {

  private final RetailerService service;

  RetailerController(RetailerService service, Idempotency idempotency) {
    super(service, idempotency);
    this.service = service;
  }

  @PostMapping("/{id}/block")
  ResponseEntity<ObjectNode> block(@PathVariable UUID id) {
    return Http.ok(service.block(id));
  }

  @PostMapping("/{id}/unblock")
  ResponseEntity<ObjectNode> unblock(@PathVariable UUID id) {
    return Http.ok(service.unblock(id));
  }

  @PostMapping("/{id}/archive")
  ResponseEntity<ObjectNode> archive(@PathVariable UUID id) {
    return Http.ok(service.archive(id));
  }

  @PutMapping("/{id}/credit")
  ResponseEntity<ObjectNode> credit(
      @PathVariable UUID id,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    return Http.ok(service.setCredit(id, ifMatch, body));
  }
}
