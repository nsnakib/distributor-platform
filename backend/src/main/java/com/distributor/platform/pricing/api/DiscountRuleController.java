package com.distributor.platform.pricing.api;

import com.distributor.platform.common.crud.CrudController;
import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.pricing.application.DiscountRuleService;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/v1/discount-rules")
class DiscountRuleController extends CrudController {

  private final DiscountRuleService service;

  DiscountRuleController(DiscountRuleService service, Idempotency idempotency) {
    super(service, idempotency);
    this.service = service;
  }

  @PostMapping("/{id}/archive")
  ResponseEntity<ObjectNode> archive(@PathVariable UUID id) {
    return Http.ok(service.archive(id));
  }
}
