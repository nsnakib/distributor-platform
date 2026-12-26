package com.distributor.platform.auth.api;

import com.distributor.platform.auth.api.AuthDtos.ReplaceRolesRequest;
import com.distributor.platform.auth.application.UserService;
import com.distributor.platform.auth.application.UserView;
import com.distributor.platform.auth.domain.UserStatus;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

/** Staff users and the role catalogue (API design 6.3). Permissions are enforced in UserService. */
@RestController
@Validated
public class UserController {

  private static final Set<String> PATCHABLE = Set.of("displayName", "phone", "language");
  private final UserService users;

  UserController(UserService users) {
    this.users = users;
  }

  @GetMapping("/api/v1/users")
  Page<UserView> list(
      @RequestParam(required = false) @Nullable String status,
      @RequestParam(required = false) @Nullable Role role,
      @RequestParam(required = false) @Nullable @Size(max = 100) String q,
      @RequestParam(required = false) @Nullable Integer limit,
      @RequestParam(required = false) @Nullable String cursor) {
    return users.list(parseStatuses(status), role, q, Limits.pageSize(limit), cursor);
  }

  @GetMapping("/api/v1/users/{id}")
  ResponseEntity<UserView> get(@PathVariable UUID id) {
    return withETag(users.get(id));
  }

  @PatchMapping(
      value = "/api/v1/users/{id}",
      consumes = {"application/merge-patch+json", "application/json"})
  ResponseEntity<UserView> update(
      @PathVariable UUID id,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @RequestBody JsonNode body) {
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_VALUE", "Send a JSON object."));
    }
    for (String name : body.propertyNames()) {
      if (!PATCHABLE.contains(name)) {
        throw ApiException.validation(
            FieldError.atPointer("/" + name, "UNKNOWN_PROPERTY", "This property is not allowed."));
      }
    }
    UserService.UserPatch patch =
        new UserService.UserPatch(
            text(body, "displayName"),
            body.has("phone"),
            text(body, "phone"),
            text(body, "language"));
    return withETag(users.update(id, ifMatch, patch, CurrentUsers.require()));
  }

  @PutMapping("/api/v1/users/{id}/roles")
  ResponseEntity<UserView> replaceRoles(
      @PathVariable UUID id,
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @Valid @RequestBody ReplaceRolesRequest body) {
    return withETag(users.replaceRoles(id, ifMatch, body.roles(), CurrentUsers.require()));
  }

  @PostMapping("/api/v1/users/{id}/deactivate")
  ResponseEntity<UserView> deactivate(@PathVariable UUID id) {
    return withETag(users.deactivate(id, CurrentUsers.require()));
  }

  @PostMapping("/api/v1/users/{id}/reactivate")
  ResponseEntity<UserView> reactivate(@PathVariable UUID id) {
    return withETag(users.reactivate(id, CurrentUsers.require()));
  }

  @GetMapping("/api/v1/roles")
  Map<String, List<Map<String, Object>>> roles() {
    return Map.of("items", users.roleCatalogue());
  }

  private static ResponseEntity<UserView> withETag(UserView view) {
    return ResponseEntity.ok().eTag(ETags.of(view.version())).body(view);
  }

  private static @Nullable String text(JsonNode body, String name) {
    JsonNode value = body.get(name);
    if (value == null || value.isNull()) {
      return null;
    }
    if (!value.isString()) {
      throw ApiException.validation(
          FieldError.atPointer("/" + name, "INVALID_VALUE", "Must be a string."));
    }
    return value.asString();
  }

  private static @Nullable Set<UserStatus> parseStatuses(@Nullable String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    Set<UserStatus> statuses = EnumSet.noneOf(UserStatus.class);
    for (String part : raw.split(",", -1)) {
      try {
        statuses.add(UserStatus.valueOf(part.trim()));
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(
            FieldError.atParameter("status", "INVALID_VALUE", "Unknown status " + part.trim()));
      }
    }
    return statuses;
  }
}
