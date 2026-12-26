package com.distributor.platform.auth.api;

import com.distributor.platform.auth.api.AuthDtos.CreateInvitationRequest;
import com.distributor.platform.auth.application.InvitationService;
import com.distributor.platform.auth.application.InvitationView;
import com.distributor.platform.auth.domain.Invitation;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.TenantResolutionFilter;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Staff invitations (API design 6.3). */
@RestController
@RequestMapping("/api/v1/invitations")
public class InvitationController {

  private final InvitationService invitations;

  InvitationController(InvitationService invitations) {
    this.invitations = invitations;
  }

  @GetMapping
  Page<InvitationView> list(
      @RequestParam(required = false) Invitation.@Nullable Status status,
      @RequestParam(required = false) @Nullable Integer limit,
      @RequestParam(required = false) @Nullable String cursor) {
    return invitations.list(status, Limits.pageSize(limit), cursor);
  }

  @PostMapping
  ResponseEntity<InvitationView> create(
      @Valid @RequestBody CreateInvitationRequest body, HttpServletRequest request) {
    InvitationView created =
        invitations.create(
            new InvitationService.NewInvitation(
                body.loginMethod(), body.email(), body.phone(), body.name(), body.roles()),
            CurrentUsers.require(),
            TenantResolutionFilter.requireTenant(request));
    return ResponseEntity.created(URI.create("/api/v1/invitations/" + created.id())).body(created);
  }

  @PostMapping("/{id}/resend")
  InvitationView resend(@PathVariable UUID id, HttpServletRequest request) {
    return invitations.resend(
        id, CurrentUsers.require(), TenantResolutionFilter.requireTenant(request));
  }

  @PostMapping("/{id}/revoke")
  InvitationView revoke(@PathVariable UUID id) {
    return invitations.revoke(id, CurrentUsers.require());
  }
}
