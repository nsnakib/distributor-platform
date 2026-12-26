package com.distributor.platform.settings.api;

import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.settings.application.OnboardingService;
import jakarta.servlet.http.HttpServletRequest;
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
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Onboarding checklist and go-live. */
@RestController
@RequestMapping("/api/v1/onboarding")
class OnboardingController {

  private final OnboardingService onboarding;
  private final Idempotency idempotency;
  private final JsonMapper json;

  OnboardingController(OnboardingService onboarding, Idempotency idempotency, JsonMapper json) {
    this.onboarding = onboarding;
    this.idempotency = idempotency;
    this.json = json;
  }

  @GetMapping
  ObjectNode checklist() {
    return onboarding.checklist();
  }

  @PostMapping("/go-live")
  ResponseEntity<ObjectNode> goLive(
      @RequestHeader(value = "Idempotency-Key", required = false) @Nullable String key,
      @RequestBody(required = false) @Nullable JsonNode body,
      HttpServletRequest request) {
    JsonNode content = body == null ? json.createObjectNode() : body;
    return idempotency.run(
        request,
        key,
        Idempotency.Mode.OPTIONAL,
        content,
        () -> new Idempotency.Outcome(HttpStatus.OK, onboarding.goLive(content), null));
  }
}
