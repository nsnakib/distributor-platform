package com.distributor.platform.common.security;

/**
 * Role codes (API design 4.2); stored in user_roles. PLATFORM_ADMIN lives only in platform_admins.
 */
public enum Role {
  OWNER,
  SALES_REP,
  ORDER_APPROVER,
  WAREHOUSE_STAFF,
  WAREHOUSE_MANAGER,
  DELIVERY_STAFF,
  ACCOUNTANT,
  RETAILER_USER;

  public boolean isStaff() {
    return this != RETAILER_USER;
  }
}
