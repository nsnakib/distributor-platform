package com.distributor.platform.portal.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.portal.application.PortalBillingService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Balance, invoices, statement and payment references of the signed-in retailer. */
@RestController
@RequestMapping("/api/v1/portal")
class PortalAccountController {

  private final PortalBillingService billing;
  private final Idempotency idempotency;

  PortalAccountController(PortalBillingService billing, Idempotency idempotency) {
    this.billing = billing;
    this.idempotency = idempotency;
  }

  @GetMapping("/account")
  ObjectNode account() {
    return billing.account();
  }

  @GetMapping("/account/statement")
  ObjectNode statement(HttpServletRequest request) {
    return billing.statement(Http.params(request));
  }

  @GetMapping("/invoices")
  Page<ObjectNode> invoices(HttpServletRequest request) {
    return billing.invoices(Http.params(request));
  }

  @GetMapping("/payments")
  Page<ObjectNode> payments(HttpServletRequest request) {
    return billing.payments(Http.params(request));
  }

  @PostMapping("/payments")
  ResponseEntity<ObjectNode> submitPayment(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.REQUIRED,
        body,
        () -> {
          ObjectNode payment = billing.submitPayment(body);
          return new Idempotency.Outcome(
              HttpStatus.CREATED, payment, UUID.fromString(payment.get("id").asString()));
        });
  }
}
