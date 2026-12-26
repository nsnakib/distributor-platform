package com.distributor.platform.common.tenant;

/** Which surface a request host belongs to (API design 2.1). */
public enum HostSurface {
  /** {slug}.app.example.com: staff web app and API; tokens with audience "staff". */
  STAFF("staff"),
  /** {slug}.shop.example.com: retailer portal; tokens with audience "portal". */
  PORTAL("portal"),
  /** console.example.com: platform control plane; tokens with audience "platform". */
  PLATFORM("platform"),
  /** Any other host (load-balancer health checks): only health and version are served. */
  OTHER("none");

  private final String audience;

  HostSurface(String audience) {
    this.audience = audience;
  }

  public String audience() {
    return audience;
  }
}
