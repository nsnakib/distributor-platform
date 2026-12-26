package com.distributor.platform.portal.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.web.Limits;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.node.ObjectNode;

/** Small helpers shared by the portal services: who is calling and what they may pass. */
final class Portal {

  private Portal() {}

  /** The retailer of the signed-in portal user; anyone else is refused. */
  static UUID retailerId() {
    CurrentUser caller = CurrentUsers.require();
    UUID retailerId = caller.retailerId();
    if (retailerId == null) {
      throw new ApiException(ErrorCode.PERMISSION_DENIED);
    }
    return retailerId;
  }

  static void allowOnly(Map<String, String> params, Set<String> allowed) {
    params.keySet().stream()
        .filter(name -> !allowed.contains(name))
        .findFirst()
        .ifPresent(name -> {
          throw ApiException.validation(
              FieldError.atParameter(name, "UNKNOWN_FIELD", "This filter does not exist."));
        });
  }

  static int limit(Map<String, String> params) {
    try {
      return Limits.pageSize(
          params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
  }

  static @Nullable UUID uuidParam(Map<String, String> params, String name) {
    String raw = params.get(name);
    if (raw == null || raw.isBlank()) {
      return null;
    }
    try {
      return UUID.fromString(raw);
    } catch (IllegalArgumentException e) {
      throw ApiException.validation(FieldError.atParameter(name, "INVALID_FORMAT", "Use an id."));
    }
  }

  static void remove(ObjectNode node, String... names) {
    for (String name : names) {
      node.remove(name);
    }
  }

  /**
   * D38: the balance, invoices and statement are hidden (404) when the distributor turns them off.
   */
  static void requireBalanceVisible(JdbcClient jdbc) {
    boolean visible =
        jdbc.sql("SELECT retailer_balance_visible FROM core.tenant_settings")
            .query(Boolean.class)
            .single();
    if (!visible) {
      throw ApiException.notFound();
    }
  }
}
