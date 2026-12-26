package com.distributor.platform.common.security;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.ProblemWriter;
import com.distributor.platform.common.tenant.ResolvedHost;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * API design 3.3: every state-changing request from a browser carries Origin equal to the host's
 * own origin. Without Origin it is allowed only with a bearer token and no cookies (native
 * clients).
 */
public final class OriginFilter extends OncePerRequestFilter {

  private static final Set<String> SAFE = Set.of("GET", "HEAD", "OPTIONS");
  private final ProblemWriter problems;

  public OriginFilter(ProblemWriter problems) {
    this.problems = problems;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    if (!SAFE.contains(request.getMethod()) && !allowed(request)) {
      problems.write(new ApiException(ErrorCode.ORIGIN_NOT_ALLOWED), request, response);
      return;
    }
    chain.doFilter(request, response);
  }

  private static boolean allowed(HttpServletRequest request) {
    java.util.List<String> origins = java.util.Collections.list(request.getHeaders("Origin"));
    if (origins.size() > 1) {
      return false;
    }
    String origin = origins.isEmpty() ? null : origins.get(0);
    ResolvedHost host = TenantResolutionFilter.host(request);
    if (origin != null) {
      return host != null && origin.equalsIgnoreCase(host.origin());
    }
    String authorization = request.getHeader("Authorization");
    boolean bearer = authorization != null && authorization.startsWith("Bearer ");
    return bearer && request.getHeader("Cookie") == null;
  }
}
