package com.distributor.platform.common.security;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/** Access to the authenticated caller from application services. */
public final class CurrentUsers {

  private CurrentUsers() {}

  public static CurrentUser require() {
    Authentication auth = SecurityContextHolder.getContext().getAuthentication();
    if (auth instanceof UserAuthentication user) {
      return user.getPrincipal();
    }
    throw new ApiException(ErrorCode.AUTH_REQUIRED);
  }
}
