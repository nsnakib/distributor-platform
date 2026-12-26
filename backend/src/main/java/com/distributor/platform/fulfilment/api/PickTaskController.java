package com.distributor.platform.fulfilment.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.fulfilment.application.PickTaskService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Pick tasks (API design 6.11). */
@RestController
@RequestMapping("/api/v1/pick-tasks")
class PickTaskController {

  private final PickTaskService tasks;
  private final Idempotency idempotency;

  PickTaskController(PickTaskService tasks, Idempotency idempotency) {
    this.tasks = tasks;
    this.idempotency = idempotency;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return tasks.list(Http.params(request));
  }

  @GetMapping("/{id}")
  ResponseEntity<ObjectNode> get(@PathVariable UUID id) {
    return versioned(tasks.get(id));
  }

  @PutMapping("/{id}/assignee")
  ResponseEntity<ObjectNode> assign(@PathVariable UUID id, @RequestBody JsonNode body) {
    return versioned(tasks.assign(id, body));
  }

  @PostMapping("/{id}/start")
  ResponseEntity<ObjectNode> start(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        null,
        () -> new Idempotency.Outcome(HttpStatus.OK, tasks.start(id), null));
  }

  @PostMapping("/{id}/lines/{lineId}/pick")
  ObjectNode pick(@PathVariable UUID id, @PathVariable UUID lineId, @RequestBody JsonNode body) {
    return tasks.pick(id, lineId, body);
  }

  @PostMapping("/{id}/complete")
  ResponseEntity<ObjectNode> complete(
      @PathVariable UUID id,
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      HttpServletRequest request) {
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        null,
        () -> new Idempotency.Outcome(HttpStatus.OK, tasks.complete(id), null));
  }

  private static ResponseEntity<ObjectNode> versioned(ObjectNode body) {
    return ResponseEntity.ok().eTag(ETags.of(body.get("version").asLong())).body(body);
  }
}
