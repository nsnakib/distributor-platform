package com.distributor.platform.fulfilment.application;

import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.Role;

/** Warehouse data scope (D60): staff see only the warehouses assigned to them; Owners see all. */
final class WarehouseScope {

  private WarehouseScope() {}

  static void limit(Where where, CurrentUser caller, String warehouseColumn) {
    if (!caller.roles().contains(Role.OWNER)) {
      where.and(
          warehouseColumn
              + " IN (SELECT uw.warehouse_id FROM core.user_warehouses uw WHERE uw.user_id = ?)",
          caller.id());
    }
  }
}
