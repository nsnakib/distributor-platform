package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.LoginMethod;
import com.distributor.platform.common.security.Role;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** GET /me (API design 6.2). */
public record MeView(
    UUID id,
    String displayName,
    @Nullable String email,
    @Nullable String phone,
    String userType,
    LoginMethod loginMethod,
    @Nullable String language,
    List<Role> roles,
    Set<String> permissions,
    @Nullable UUID retailerId,
    TenantSummary tenant,
    long version) {

  /** The caller's tenant. */
  public record TenantSummary(
      UUID id,
      String slug,
      String name,
      String countryCode,
      String timeZone,
      String currency,
      String locale) {}
}
