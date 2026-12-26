package com.distributor.platform.settings.api;

import com.distributor.platform.common.web.ETags;
import com.distributor.platform.settings.application.TenantSettingsService;
import org.jspecify.annotations.Nullable;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/tenant-settings")
class TenantSettingsController {

  private final TenantSettingsService service;

  TenantSettingsController(TenantSettingsService service) {
    this.service = service;
  }

  @GetMapping
  ResponseEntity<ObjectNode> get() {
    return reply(service.get());
  }

  @PatchMapping(consumes = {"application/merge-patch+json", "application/json"})
  ResponseEntity<ObjectNode> update(
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    return reply(service.update(ifMatch, body));
  }

  private static ResponseEntity<ObjectNode> reply(TenantSettingsService.Settings settings) {
    return ResponseEntity.ok().eTag(ETags.of(settings.version())).body(settings.body());
  }
}
