package com.distributor.platform.portal.application;

import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.fulfilment.application.ReturnService;
import java.util.Map;
import java.util.Set;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Return requests from the portal (BE-8.03): the retailer's own returns and a new request. */
@Service
public class PortalReturnService {

  private static final Set<String> LIST_PARAMS = Set.of("status", "orderId", "limit", "cursor");

  private final ReturnService returns;

  public PortalReturnService(ReturnService returns) {
    this.returns = returns;
  }

  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_RETURNS_REQUEST + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    Portal.retailerId();
    Portal.allowOnly(params, LIST_PARAMS);
    Page<ObjectNode> page = returns.list(params);
    return new Page<>(page.items().stream().map(this::view).toList(), page.nextCursor());
  }

  /**
   * {orderId, lines[{orderLineId, quantityBase, condition, reason}], reason}; RETURN_WINDOW_EXPIRED
   * when late.
   */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_RETURNS_REQUEST + "')")
  @Transactional
  public ObjectNode create(JsonNode body) {
    Portal.retailerId();
    return view(returns.createPortal(body));
  }

  private ObjectNode view(ObjectNode node) {
    Portal.remove(
        node,
        "retailerId",
        "retailerName",
        "warehouseId",
        "tripId",
        "tripNo",
        "requestedBy",
        "decidedBy",
        "decidedAt",
        "selfApproved",
        "receivedBy");
    return node;
  }
}
