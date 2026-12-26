package com.distributor.platform.auth.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.tenant.TenantInfo;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** The retailer user's own account on the shop host. */
@Service
public class PortalAccountService {

  private final JdbcClient jdbc;
  private final JsonMapper json;

  public PortalAccountService(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  @PreAuthorize("hasAuthority('portal.account.read')")
  @Transactional(readOnly = true)
  public ObjectNode me(TenantInfo tenant) {
    CurrentUser caller = CurrentUsers.require();
    UUID retailerId = caller.retailerId();
    if (retailerId == null) {
      throw ApiException.notFound();
    }
    record Account(
        String name,
        String retailerCode,
        String retailerName,
        String retailerStatus,
        String country) {}
    Account account =
        jdbc.sql(
                "SELECT u.display_name, r.code, r.name AS retailer_name, r.status, t.country_code"
                    + " FROM core.users u JOIN core.retailers r ON r.id = :retailer"
                    + " JOIN core.tenants t ON t.id = u.tenant_id WHERE u.id = :user")
            .param("retailer", retailerId)
            .param("user", caller.id())
            .query((rs, n) ->
                new Account(
                    rs.getString("display_name"),
                    rs.getString("code"),
                    rs.getString("retailer_name"),
                    rs.getString("status"),
                    rs.getString("country_code")))
            .optional()
            .orElseThrow(ApiException::notFound);
    ObjectNode out = json.createObjectNode();
    ObjectNode user = out.putObject("user");
    user.put("id", caller.id().toString());
    user.put("displayName", account.name());
    user.put("userType", "RETAILER");
    user.putArray("roles")
        .addAll(
            caller.roles().stream().map(r -> json.getNodeFactory().stringNode(r.name())).toList());
    user.put("retailerId", retailerId.toString());
    ObjectNode retailer = out.putObject("retailer");
    retailer.put("id", retailerId.toString());
    retailer.put("code", account.retailerCode());
    retailer.put("name", account.retailerName());
    retailer.put("status", account.retailerStatus());
    ObjectNode distributor = out.putObject("distributor");
    distributor.put("name", tenant.name());
    distributor.put("slug", tenant.slug());
    distributor.put("countryCode", account.country());
    distributor.put("currency", tenant.currency());
    distributor.put("timeZone", tenant.timeZone());
    return out;
  }
}
