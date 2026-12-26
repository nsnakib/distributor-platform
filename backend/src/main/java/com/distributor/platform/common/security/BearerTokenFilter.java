package com.distributor.platform.common.security;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.ProblemWriter;
import com.distributor.platform.common.tenant.HostSurface;
import com.distributor.platform.common.tenant.ResolvedHost;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.tenant.TenantInfo;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Objects;
import java.util.Set;
import org.slf4j.MDC;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Authenticates "Authorization: Bearer" access tokens: the audience must match the host surface,
 * the token's tenant must be the host's tenant (else 401 TENANT_MISMATCH, D12), and its session
 * must not be revoked. Requests without a token continue anonymously; endpoint rules decide.
 */
public final class BearerTokenFilter extends OncePerRequestFilter {

  private final TokenService tokens;
  private final SessionValidator sessions;
  private final RateLimiter rateLimiter;
  private final ProblemWriter problems;

  public BearerTokenFilter(
      TokenService tokens,
      SessionValidator sessions,
      RateLimiter rateLimiter,
      ProblemWriter problems) {
    this.tokens = tokens;
    this.sessions = sessions;
    this.rateLimiter = rateLimiter;
    this.problems = problems;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    String authorization = request.getHeader("Authorization");
    if (authorization == null || !authorization.startsWith("Bearer ")) {
      chain.doFilter(request, response);
      return;
    }
    try {
      CurrentUser user = authenticate(request, authorization.substring(7).trim());
      SecurityContextHolder.getContext().setAuthentication(new UserAuthentication(user));
      MDC.put("user_id", user.id().toString());
      if (user.tenantId() != null) {
        TenantContext.current().ifPresent(values -> TenantContext.set(values.withUser(user.id())));
        rateLimiter.consume(RateLimiter.Policy.PER_TENANT, user.tenantId().toString());
      }
      rateLimiter.consume(RateLimiter.Policy.PER_USER, user.id().toString());
    } catch (ApiException e) {
      SecurityContextHolder.clearContext();
      problems.write(e, request, response);
      return;
    }
    try {
      chain.doFilter(request, response);
    } finally {
      SecurityContextHolder.clearContext();
    }
  }

  private CurrentUser authenticate(HttpServletRequest request, String token) {
    ResolvedHost host = TenantResolutionFilter.host(request);
    if (host == null || host.surface() == HostSurface.OTHER) {
      throw new ApiException(ErrorCode.AUTH_TOKEN_INVALID);
    }
    TokenService.AccessClaims claims = tokens.verify(token, host.surface().audience());
    if (host.surface() == HostSurface.PLATFORM) {
      return new CurrentUser(
          claims.subject(),
          null,
          claims.audience(),
          claims.roles(),
          Set.copyOf(Permissions.PLATFORM),
          claims.sessionId(),
          null);
    }
    TenantInfo tenant = TenantResolutionFilter.requireTenant(request);
    if (!tenant.id().equals(claims.tenantId())
        || !Objects.equals(tenant.slug(), claims.tenantSlug())) {
      throw new ApiException(ErrorCode.TENANT_MISMATCH);
    }
    if (!sessions.isActive(tenant.id(), claims.sessionId())) {
      throw new ApiException(ErrorCode.AUTH_TOKEN_INVALID);
    }
    return new CurrentUser(
        claims.subject(),
        tenant.id(),
        claims.audience(),
        claims.roles(),
        Permissions.of(claims.roles()),
        claims.sessionId(),
        claims.retailerId());
  }
}
