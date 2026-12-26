package com.distributor.platform.receivables.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.receivables.application.ReceivableQueryService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.node.ObjectNode;

/** Receivables reads (API design 6.15); payments and adjustments arrive with Sprint 7. */
@RestController
@RequestMapping("/api/v1/receivables")
class ReceivableController {

  private final ReceivableQueryService queries;

  ReceivableController(ReceivableQueryService queries) {
    this.queries = queries;
  }

  @GetMapping("/balances")
  Page<ObjectNode> balances(HttpServletRequest request) {
    return queries.balances(Http.params(request));
  }

  @GetMapping("/balances/{retailerId}")
  ObjectNode balance(@PathVariable UUID retailerId) {
    return queries.balance(retailerId);
  }

  @GetMapping("/entries")
  Page<ObjectNode> entries(HttpServletRequest request) {
    return queries.entries(Http.params(request));
  }
}
