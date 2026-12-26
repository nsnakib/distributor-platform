package com.distributor.platform.catalogue.api;

import com.distributor.platform.catalogue.application.UserWarehouseService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/users/{id}/warehouses")
class UserWarehouseController {

  private final UserWarehouseService service;

  UserWarehouseController(UserWarehouseService service) {
    this.service = service;
  }

  @GetMapping
  Map<String, List<UUID>> get(@PathVariable UUID id) {
    return Map.of("warehouseIds", service.get(id));
  }

  @PutMapping
  Map<String, List<UUID>> replace(@PathVariable UUID id, @RequestBody JsonNode body) {
    return Map.of("warehouseIds", service.replace(id, body));
  }
}
