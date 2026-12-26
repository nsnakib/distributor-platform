package com.distributor.platform.auth.api;

import com.distributor.platform.auth.api.AuthDtos.OtpChallengeResponse;
import com.distributor.platform.auth.api.AuthDtos.OtpRequest;
import com.distributor.platform.auth.api.AuthDtos.OtpVerifyRequest;
import com.distributor.platform.auth.api.AuthDtos.SessionResponse;
import com.distributor.platform.auth.application.IssuedSession;
import com.distributor.platform.auth.application.OtpService;
import com.distributor.platform.auth.domain.UserType;
import com.distributor.platform.common.security.TenantResolutionFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Retailer phone + SMS code login on the shop host (API design 3.6, D2). */
@RestController
@RequestMapping("/api/v1/portal/auth/otp")
public class PortalAuthController {

  private final OtpService otp;
  private final SessionCookies cookies;

  PortalAuthController(OtpService otp, SessionCookies cookies) {
    this.otp = otp;
    this.cookies = cookies;
  }

  @PostMapping("/request")
  ResponseEntity<OtpChallengeResponse> request(
      @Valid @RequestBody OtpRequest body, HttpServletRequest request) {
    OtpService.Challenge c =
        otp.request(
            body.phone(),
            UserType.RETAILER,
            TenantResolutionFilter.requireTenant(request),
            Requests.client(request));
    return ResponseEntity.status(HttpStatus.ACCEPTED)
        .body(new OtpChallengeResponse(c.challengeId(), c.expiresAt(), c.resendAvailableAt()));
  }

  @PostMapping("/verify")
  ResponseEntity<SessionResponse> verify(
      @Valid @RequestBody OtpVerifyRequest body, HttpServletRequest request) {
    IssuedSession session =
        otp.verify(
            body.challengeId(),
            body.code(),
            UserType.RETAILER,
            TenantResolutionFilter.requireTenant(request),
            Requests.client(request));
    ResponseEntity.BodyBuilder response = ResponseEntity.ok();
    cookies.write(response, session);
    return response.body(
        new SessionResponse(session.accessToken(), session.expiresIn(), session.user()));
  }
}
