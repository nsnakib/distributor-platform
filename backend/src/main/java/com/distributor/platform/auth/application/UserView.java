package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.LoginMethod;
import com.distributor.platform.auth.domain.User;
import com.distributor.platform.auth.domain.UserStatus;
import com.distributor.platform.common.security.Role;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** API representation of a staff user. */
public record UserView(
    UUID id,
    String displayName,
    @Nullable String email,
    @Nullable String phone,
    LoginMethod loginMethod,
    UserStatus status,
    @Nullable String language,
    List<Role> roles,
    @Nullable Instant lastLoginAt,
    Instant createdAt,
    long version) {

  static UserView of(User user, List<Role> roles) {
    return new UserView(
        user.getId(),
        user.displayName(),
        user.email(),
        user.phone(),
        user.loginMethod(),
        user.status(),
        user.locale(),
        roles,
        user.lastLoginAt(),
        Objects.requireNonNullElse(user.createdAt(), Instant.EPOCH),
        user.version());
  }
}
