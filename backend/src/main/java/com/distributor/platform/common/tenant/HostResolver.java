package com.distributor.platform.common.tenant;

import com.distributor.platform.common.config.AppProperties;
import java.util.Locale;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

/** Parses the Host header into a surface and tenant slug. Only the edge may set the host (2.1). */
@Component
public final class HostResolver {

  private static final Pattern SLUG = Pattern.compile("^[a-z][a-z0-9-]{2,30}$");
  private final AppProperties.Hosts hosts;

  public HostResolver(AppProperties properties) {
    this.hosts = properties.hosts();
  }

  public ResolvedHost resolve(@Nullable String hostHeader) {
    String host = hostHeader == null ? "" : hostHeader.trim().toLowerCase(Locale.ROOT);
    String origin = hosts.publicScheme() + "://" + host;
    String name = stripPort(host);
    if (name.equals(hosts.consoleHost())) {
      return new ResolvedHost(HostSurface.PLATFORM, null, origin);
    }
    String staff = slugFor(name, hosts.staffDomain());
    if (staff != null) {
      return new ResolvedHost(HostSurface.STAFF, staff, origin);
    }
    String portal = slugFor(name, hosts.portalDomain());
    if (portal != null) {
      return new ResolvedHost(HostSurface.PORTAL, portal, origin);
    }
    return new ResolvedHost(HostSurface.OTHER, null, origin);
  }

  private static @Nullable String slugFor(String name, String domain) {
    String suffix = "." + domain;
    if (!name.endsWith(suffix)) {
      return null;
    }
    String slug = name.substring(0, name.length() - suffix.length());
    return SLUG.matcher(slug).matches() ? slug : null;
  }

  private static String stripPort(String host) {
    if (host.startsWith("[")) {
      return host;
    }
    int colon = host.lastIndexOf(':');
    return colon < 0 ? host : host.substring(0, colon);
  }
}
