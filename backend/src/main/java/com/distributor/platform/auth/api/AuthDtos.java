package com.distributor.platform.auth.api;

import com.distributor.platform.auth.application.SessionUserView;
import com.distributor.platform.auth.domain.LoginMethod;
import com.distributor.platform.common.security.Role;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Request and response bodies of the auth endpoints (openapi/api-v1.yaml). */
final class AuthDtos {

  private AuthDtos() {}

  record LoginRequest(
      @NotBlank @Email @Size(max = 254) String email, @NotBlank @Size(max = 200) String password) {}

  record OtpRequest(@NotBlank @Size(max = 20) String phone) {}

  record OtpVerifyRequest(
      @NotNull UUID challengeId, @NotNull @Pattern(regexp = "^[0-9]{6}$") String code) {}

  record OtpChallengeResponse(UUID challengeId, Instant expiresAt, Instant resendAvailableAt) {}

  record SessionResponse(String accessToken, long expiresIn, SessionUserView user) {}

  record ChangePasswordRequest(
      @NotNull @Size(max = 200) String currentPassword,
      @NotNull @Size(max = 200) String newPassword) {}

  record PasswordResetRequest(@NotBlank @Email @Size(max = 254) String email) {}

  record PasswordResetConfirm(
      @NotBlank @Size(min = 20, max = 200) String token,
      @NotNull @Size(max = 200) String newPassword) {}

  record AcceptInvitationRequest(
      @NotBlank @Size(min = 20, max = 200) String token,
      @NotBlank @Size(max = 200) String name,
      @Nullable @Size(max = 200) String password) {}

  record InvitationPreviewRequest(@NotBlank @Size(min = 20, max = 200) String token) {}

  record InvitationPreviewResponse(
      String tenantName,
      LoginMethod loginMethod,
      @Nullable String email,
      @Nullable String phone,
      String name,
      List<Role> roles,
      Instant expiresAt) {}

  record CreateInvitationRequest(
      @NotNull LoginMethod loginMethod,
      @Nullable @Email @Size(max = 254) String email,
      @Nullable @Size(max = 20) String phone,
      @NotBlank @Size(max = 200) String name,
      @NotEmpty List<@NotNull Role> roles) {}

  record ReplaceRolesRequest(@NotEmpty List<@NotNull Role> roles) {}

  record UpdateMeRequest(
      @Nullable @Size(min = 1, max = 200) String displayName, @Nullable String language) {}
}
