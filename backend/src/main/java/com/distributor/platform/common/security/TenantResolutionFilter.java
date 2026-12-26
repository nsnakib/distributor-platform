package com.distributor.platform.common.security;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.ProblemWriter;
import com.distributor.platform.common.tenant.HostResolver;
import com.distributor.platform.common.tenant.HostSurface;
import com.distributor.platform.common.tenant.ResolvedHost;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.tenant.TenantDirectory;
import com.distributor.platform.common.tenant.TenantInfo;
import com.distributor.platform.common.web.RequestIds;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.jspecify.annotations.Nullable;
import org.slf4j.MDC;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Resolves the tenant from the host only (D13, API design 2.1–2.2) and gates which paths exist on
 * which host. Unknown slug: 404 TENANT_NOT_FOUND; suspended: 403 TENANT_SUSPENDED.
 */
public final class TenantResolutionFilter extends OncePerRequestFilter {

  public static final String HOST_ATTRIBUTE = ResolvedHost.class.getName();
  public static final String TENANT_ATTRIBUTE = TenantInfo.class.getName();

  private final HostResolver hosts;
  private final TenantDirectory directory;
  private final ProblemWriter problems;

  public TenantResolutionFilter(
      HostResolver hosts, TenantDirectory directory, ProblemWriter problems) {
    this.hosts = hosts;
    this.directory = directory;
    this.problems = problems;
  }

  public static ResolvedHost host(HttpServletRequest request) {
    return (ResolvedHost) request.getAttribute(HOST_ATTRIBUTE);
  }

  public static @Nullable TenantInfo tenant(HttpServletRequest request) {
    return (TenantInfo) request.getAttribute(TENANT_ATTRIBUTE);
  }

  /** The tenant of a request on a tenant host; filters guarantee it exists for tenant paths. */
  public static TenantInfo requireTenant(HttpServletRequest request) {
    TenantInfo tenant = tenant(request);
    if (tenant == null) {
      throw ApiException.notFound();
    }
    return tenant;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    ResolvedHost host = hosts.resolve(request.getHeader("Host"));
    request.setAttribute(HOST_ATTRIBUTE, host);
    String path = request.getRequestURI().substring(request.getContextPath().length());
    try {
      if (isHostIndependent(path)) {
        chain.doFilter(request, response);
        return;
      }
      if (!pathExistsOn(host.surface(), path)) {
        throw ApiException.notFound();
      }
      if (host.surface() == HostSurface.STAFF || host.surface() == HostSurface.PORTAL) {
        String slug = host.slug();
        TenantInfo tenant =
            slug == null
                ? null
                : directory.findBySlug(slug).filter(t -> !t.isClosed()).orElse(null);
        if (tenant == null) {
          throw new ApiException(ErrorCode.TENANT_NOT_FOUND);
        }
        if (tenant.isSuspended()) {
          throw new ApiException(ErrorCode.TENANT_SUSPENDED);
        }
        request.setAttribute(TENANT_ATTRIBUTE, tenant);
        TenantContext.set(
            new TenantContext.Values(tenant.id(), null, RequestIds.current(request), null));
        MDC.put("tenant_id", tenant.id().toString());
      }
      chain.doFilter(request, response);
    } catch (ApiException e) {
      problems.write(e, request, response);
    } finally {
      TenantContext.clear();
    }
  }

  private static boolean isHostIndependent(String path) {
    return path.equals("/api/v1/meta/version")
        || path.startsWith("/actuator/")
        || path.equals("/error");
  }

  /** API design 2.2. */
  static boolean pathExistsOn(HostSurface surface, String path) {
    if (path.equals("/.well-known/jwks.json")) {
      return surface == HostSurface.STAFF || surface == HostSurface.PORTAL;
    }
    if (!path.startsWith("/api/v1/")) {
      return false;
    }
    return switch (surface) {
      case PLATFORM -> path.startsWith("/api/v1/platform/");
      case PORTAL ->
          path.startsWith("/api/v1/portal/")
              || path.equals("/api/v1/auth/invitations/preview")
              || path.equals("/api/v1/auth/invitations/accept")
              || path.equals("/api/v1/auth/refresh")
              || path.equals("/api/v1/auth/logout")
              || path.equals("/api/v1/auth/logout-all")
              || path.equals("/api/v1/me");
      case STAFF -> !path.startsWith("/api/v1/portal/") && !path.startsWith("/api/v1/platform/");
      case OTHER -> false;
    };
  }
}
