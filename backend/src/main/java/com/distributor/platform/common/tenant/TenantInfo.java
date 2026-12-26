package com.distributor.platform.common.tenant;

import java.util.UUID;

/** Routing and display fields of a tenant, as the TenantDirectory returns them. */
public record TenantInfo(
    UUID id,
    String slug,
    String name,
    String status,
    String cellId,
    String timeZone,
    String currency,
    String locale) {

  public boolean isSuspended() {
    return "SUSPENDED".equals(status);
  }

  public boolean isClosed() {
    return "CLOSED".equals(status);
  }
}
