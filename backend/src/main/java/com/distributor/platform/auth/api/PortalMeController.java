package com.distributor.platform.auth.api;

import com.distributor.platform.auth.application.PortalAccountService;
import com.distributor.platform.common.security.TenantResolutionFilter;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.node.ObjectNode;

/** The signed-in retailer and the distributor (shop host only). */
@RestController
@RequestMapping("/api/v1/portal/me")
class PortalMeController {

  private final PortalAccountService service;

  PortalMeController(PortalAccountService service) {
    this.service = service;
  }

  @GetMapping
  ObjectNode me(HttpServletRequest request) {
    return service.me(TenantResolutionFilter.requireTenant(request));
  }
}
