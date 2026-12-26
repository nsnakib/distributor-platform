package com.distributor.platform.auth.api;

import com.distributor.platform.auth.api.AuthDtos.UpdateMeRequest;
import com.distributor.platform.auth.application.MeView;
import com.distributor.platform.auth.application.UserService;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.TenantResolutionFilter;
import com.distributor.platform.common.web.ETags;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.jspecify.annotations.Nullable;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The caller's own profile (API design 6.2). */
@RestController
@RequestMapping("/api/v1/me")
public class MeController {

  private final UserService users;

  MeController(UserService users) {
    this.users = users;
  }

  @GetMapping
  ResponseEntity<MeView> me(HttpServletRequest request) {
    MeView me = users.me(CurrentUsers.require(), TenantResolutionFilter.requireTenant(request));
    return ResponseEntity.ok().eTag(ETags.of(me.version())).body(me);
  }

  @PatchMapping(consumes = {"application/merge-patch+json", "application/json"})
  ResponseEntity<MeView> update(
      @RequestHeader(value = "If-Match", required = false) @Nullable String ifMatch,
      @Valid @RequestBody UpdateMeRequest body,
      HttpServletRequest request) {
    MeView me =
        users.updateMe(
            CurrentUsers.require(),
            ifMatch,
            body.displayName(),
            body.language(),
            TenantResolutionFilter.requireTenant(request));
    return ResponseEntity.ok().eTag(ETags.of(me.version())).body(me);
  }
}
