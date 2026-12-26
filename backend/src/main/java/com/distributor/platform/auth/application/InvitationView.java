package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.Invitation;
import com.distributor.platform.auth.domain.LoginMethod;
import com.distributor.platform.common.security.Role;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** API representation of an invitation (never includes the token). */
public record InvitationView(
    UUID id,
    LoginMethod loginMethod,
    @Nullable String email,
    @Nullable String phone,
    String name,
    List<Role> roles,
    Invitation.Status status,
    Instant expiresAt,
    @Nullable Instant acceptedAt,
    Instant createdAt) {

  static InvitationView of(Invitation invitation, Instant now) {
    return new InvitationView(
        invitation.getId(),
        invitation.loginMethod(),
        invitation.email(),
        invitation.phone(),
        invitation.displayName(),
        invitation.roles(),
        invitation.status(now),
        invitation.expiresAt(),
        invitation.acceptedAt(),
        Objects.requireNonNullElse(invitation.createdAt(), now));
  }
}
