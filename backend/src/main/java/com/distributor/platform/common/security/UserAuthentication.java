package com.distributor.platform.common.security;

import java.io.Serial;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

/** Spring Security authentication carrying a {@link CurrentUser}; authorities are permissions. */
public final class UserAuthentication extends AbstractAuthenticationToken {

  @Serial private static final long serialVersionUID = 1L;
  private final transient CurrentUser user;

  public UserAuthentication(CurrentUser user) {
    super(user.permissions().stream().map(SimpleGrantedAuthority::new).toList());
    this.user = user;
    setAuthenticated(true);
  }

  @Override
  public Object getCredentials() {
    return "";
  }

  @Override
  public CurrentUser getPrincipal() {
    return user;
  }
}
