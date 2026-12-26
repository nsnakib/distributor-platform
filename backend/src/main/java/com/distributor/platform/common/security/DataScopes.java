package com.distributor.platform.common.security;

import com.distributor.platform.common.crud.Where;
import java.util.EnumSet;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/**
 * Data scopes ("s" in the permission table, API design 4.3). Owners, warehouse managers and
 * accountants see all routes and retailers. A sales rep sees only routes assigned to them
 * (BE-2.03). Delivery staff will be limited to their trips' retailers once trips exist (Sprint 5);
 * until then they see none, which is the safe default.
 */
public final class DataScopes {

  private static final Set<Role> SEE_ALL =
      EnumSet.of(Role.OWNER, Role.WAREHOUSE_MANAGER, Role.ACCOUNTANT);

  private DataScopes() {}

  public static boolean seesAll(CurrentUser user) {
    return user.roles().stream().anyMatch(SEE_ALL::contains);
  }

  /** A condition limiting routeColumn to the caller's routes, or null when the caller sees all. */
  public static @Nullable Where ownRoutes(CurrentUser user, String routeColumn) {
    if (seesAll(user)) {
      return null;
    }
    Where where = new Where();
    if (user.retailerId() != null) {
      // A retailer user sees their own retailer's route at most; services also filter by retailer.
      where.and(
          routeColumn + " = (SELECT route_id FROM core.retailers WHERE id = ?)", user.retailerId());
    } else if (user.roles().contains(Role.SALES_REP)) {
      where.and(
          routeColumn
              + " IN (SELECT route_id FROM core.route_assignments WHERE user_id = ? AND valid_to IS NULL)",
          user.id());
    } else {
      where.and("false");
    }
    return where;
  }
}
