package com.distributor.platform.partners.api;

import com.distributor.platform.common.crud.CrudController;
import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.partners.application.RouteService;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/routes")
class RouteController extends CrudController {

  private final RouteService service;

  RouteController(RouteService service, Idempotency idempotency) {
    super(service, idempotency);
    this.service = service;
  }

  @PostMapping("/{id}/archive")
  ResponseEntity<ObjectNode> archive(@PathVariable UUID id) {
    return Http.ok(service.archive(id));
  }

  @PostMapping("/{id}/restore")
  ResponseEntity<ObjectNode> restore(@PathVariable UUID id) {
    return Http.ok(service.restore(id));
  }

  @GetMapping("/{id}/assignments")
  ObjectNode assignments(@PathVariable UUID id) {
    return service.assignments(id);
  }

  @PutMapping("/{id}/assignments")
  ObjectNode replaceAssignments(@PathVariable UUID id, @RequestBody JsonNode body) {
    return service.replaceAssignments(id, body);
  }
}
