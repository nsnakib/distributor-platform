package com.distributor.platform.common.crud;

import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.Page;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * List, get, create and update routes shared by every master-data controller. A subclass adds
 * {@code @RestController} and {@code @RequestMapping("/api/v1/<resource>")} and its own actions.
 */
public abstract class CrudController {

  private final ResourceOperations operations;
  private final Idempotency idempotency;

  protected CrudController(ResourceOperations operations, Idempotency idempotency) {
    this.operations = operations;
    this.idempotency = idempotency;
  }

  @GetMapping
  public Page<ObjectNode> list(HttpServletRequest request) {
    return operations.list(Http.params(request));
  }

  @GetMapping("/{id}")
  public ResponseEntity<ObjectNode> get(@PathVariable UUID id) {
    return Http.ok(operations.get(id));
  }

  @PostMapping
  public ResponseEntity<ObjectNode> create(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody JsonNode body,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        body,
        () -> {
          Row row = operations.create(body);
          return new Idempotency.Outcome(HttpStatus.CREATED, row.body(), row.id());
        });
  }

  @PatchMapping(
      value = "/{id}",
      consumes = {"application/merge-patch+json", "application/json"})
  public ResponseEntity<ObjectNode> update(
      @PathVariable UUID id,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    return Http.ok(operations.update(id, ifMatch, body));
  }
}
