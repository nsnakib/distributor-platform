package com.distributor.platform.auth.api;

import com.distributor.platform.auth.api.AuthDtos.AcceptInvitationRequest;
import com.distributor.platform.auth.api.AuthDtos.ChangePasswordRequest;
import com.distributor.platform.auth.api.AuthDtos.InvitationPreviewRequest;
import com.distributor.platform.auth.api.AuthDtos.InvitationPreviewResponse;
import com.distributor.platform.auth.api.AuthDtos.LoginRequest;
import com.distributor.platform.auth.api.AuthDtos.OtpChallengeResponse;
import com.distributor.platform.auth.api.AuthDtos.OtpRequest;
import com.distributor.platform.auth.api.AuthDtos.OtpVerifyRequest;
import com.distributor.platform.auth.api.AuthDtos.PasswordResetConfirm;
import com.distributor.platform.auth.api.AuthDtos.PasswordResetRequest;
import com.distributor.platform.auth.api.AuthDtos.SessionResponse;
import com.distributor.platform.auth.application.InvitationService;
import com.distributor.platform.auth.application.IssuedSession;
import com.distributor.platform.auth.application.LoginService;
import com.distributor.platform.auth.application.OtpService;
import com.distributor.platform.auth.application.PasswordService;
import com.distributor.platform.auth.application.SessionService;
import com.distributor.platform.auth.domain.UserType;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.TenantResolutionFilter;
import com.distributor.platform.common.tenant.TenantInfo;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Staff authentication and sessions (API design 3, 6.2). Refresh and logout also run on the shop
 * host.
 */
@RestController
@Validated
@RequestMapping("/api/v1/auth")
public class AuthController {

  private final LoginService login;
  private final OtpService otp;
  private final SessionService sessions;
  private final PasswordService passwords;
  private final InvitationService invitations;
  private final SessionCookies cookies;

  AuthController(
      LoginService login,
      OtpService otp,
      SessionService sessions,
      PasswordService passwords,
      InvitationService invitations,
      SessionCookies cookies) {
    this.login = login;
    this.otp = otp;
    this.sessions = sessions;
    this.passwords = passwords;
    this.invitations = invitations;
    this.cookies = cookies;
  }

  @PostMapping("/login")
  ResponseEntity<SessionResponse> login(
      @Valid @RequestBody LoginRequest body, HttpServletRequest request) {
    TenantInfo tenant = TenantResolutionFilter.requireTenant(request);
    return session(login.login(body.email(), body.password(), tenant, Requests.client(request)));
  }

  @PostMapping("/otp/request")
  ResponseEntity<OtpChallengeResponse> requestOtp(
      @Valid @RequestBody OtpRequest body, HttpServletRequest request) {
    OtpService.Challenge c =
        otp.request(
            body.phone(),
            UserType.STAFF,
            TenantResolutionFilter.requireTenant(request),
            Requests.client(request));
    return ResponseEntity.status(HttpStatus.ACCEPTED)
        .body(new OtpChallengeResponse(c.challengeId(), c.expiresAt(), c.resendAvailableAt()));
  }

  @PostMapping("/otp/verify")
  ResponseEntity<SessionResponse> verifyOtp(
      @Valid @RequestBody OtpVerifyRequest body, HttpServletRequest request) {
    return session(
        otp.verify(
            body.challengeId(),
            body.code(),
            UserType.STAFF,
            TenantResolutionFilter.requireTenant(request),
            Requests.client(request)));
  }

  @PostMapping("/refresh")
  ResponseEntity<SessionResponse> refresh(HttpServletRequest request) {
    SessionCookies.requireCsrf(request);
    TenantInfo tenant = TenantResolutionFilter.requireTenant(request);
    String audience = TenantResolutionFilter.host(request).surface().audience();
    return session(
        sessions.refresh(
            SessionCookies.read(request, SessionCookies.REFRESH),
            tenant,
            audience,
            Requests.client(request)));
  }

  @PostMapping("/logout")
  ResponseEntity<Void> logout(HttpServletRequest request) {
    SessionCookies.requireCsrf(request);
    sessions.logout(
        SessionCookies.read(request, SessionCookies.REFRESH),
        TenantResolutionFilter.requireTenant(request));
    ResponseEntity.HeadersBuilder<?> response = ResponseEntity.noContent();
    cookies.clear(response);
    return response.build();
  }

  @PostMapping("/logout-all")
  ResponseEntity<Void> logoutAll() {
    CurrentUser caller = CurrentUsers.require();
    sessions.revokeAll(caller.id(), "LOGOUT", null);
    ResponseEntity.HeadersBuilder<?> response = ResponseEntity.noContent();
    cookies.clear(response);
    return response.build();
  }

  @PostMapping("/password/change")
  ResponseEntity<Void> changePassword(
      @Valid @RequestBody ChangePasswordRequest body, HttpServletRequest request) {
    passwords.change(
        CurrentUsers.require(),
        body.currentPassword(),
        body.newPassword(),
        Requests.client(request));
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/password-reset/request")
  ResponseEntity<Void> requestReset(
      @Valid @RequestBody PasswordResetRequest body, HttpServletRequest request) {
    passwords.requestReset(
        body.email(), TenantResolutionFilter.requireTenant(request), Requests.client(request));
    return ResponseEntity.accepted().build();
  }

  @PostMapping("/password-reset/confirm")
  ResponseEntity<Void> confirmReset(
      @Valid @RequestBody PasswordResetConfirm body, HttpServletRequest request) {
    passwords.confirmReset(body.token(), body.newPassword(), Requests.client(request));
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/invitations/preview")
  InvitationPreviewResponse previewInvitation(
      @Valid @RequestBody InvitationPreviewRequest body, HttpServletRequest request) {
    InvitationService.Preview p =
        invitations.preview(body.token(), TenantResolutionFilter.requireTenant(request));
    return new InvitationPreviewResponse(
        p.tenantName(), p.loginMethod(), p.email(), p.phone(), p.name(), p.roles(), p.expiresAt());
  }

  @PostMapping("/invitations/accept")
  ResponseEntity<SessionResponse> acceptInvitation(
      @Valid @RequestBody AcceptInvitationRequest body, HttpServletRequest request) {
    InvitationService.Accepted accepted =
        invitations.accept(
            body.token(),
            body.name(),
            body.password(),
            TenantResolutionFilter.requireTenant(request),
            Requests.client(request));
    IssuedSession session = accepted.session();
    if (session == null) {
      return ResponseEntity.noContent().build();
    }
    return session(session);
  }

  private ResponseEntity<SessionResponse> session(IssuedSession session) {
    ResponseEntity.BodyBuilder response = ResponseEntity.ok();
    cookies.write(response, session);
    return response.body(
        new SessionResponse(session.accessToken(), session.expiresIn(), session.user()));
  }
}
