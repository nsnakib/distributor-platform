package com.distributor.platform.common.security;

import java.util.Collection;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * The fixed role to permission map (API design 4.3, catalogue of record D52). The Owner holds every
 * staff permission. Data scopes ("s" in the table) narrow access inside services, not here.
 * Services check with {@code @PreAuthorize("hasAuthority('<permission>')")}.
 */
public final class Permissions {

  public static final String USERS_READ = "users.read";
  public static final String USERS_MANAGE = "users.manage";
  public static final String SETTINGS_READ = "settings.read";
  public static final String SETTINGS_MANAGE = "settings.manage";
  public static final String CATALOGUE_READ = "catalogue.read";
  public static final String CATALOGUE_MANAGE = "catalogue.manage";
  public static final String WAREHOUSES_READ = "warehouses.read";
  public static final String WAREHOUSES_MANAGE = "warehouses.manage";
  public static final String ROUTES_READ = "routes.read";
  public static final String ROUTES_MANAGE = "routes.manage";
  public static final String RETAILERS_READ = "retailers.read";
  public static final String RETAILERS_MANAGE = "retailers.manage";
  public static final String RETAILERS_CREDIT_MANAGE = "retailers.credit.manage";
  public static final String PRICING_READ = "pricing.read";
  public static final String PRICING_MANAGE = "pricing.manage";
  public static final String IMPORTS_CATALOGUE = "imports.catalogue";
  public static final String IMPORTS_OPENING_STOCK = "imports.opening-stock";
  public static final String IMPORTS_OPENING_BALANCES = "imports.opening-balances";
  public static final String ORDERS_READ = "orders.read";
  public static final String ORDERS_CREATE = "orders.create";
  public static final String ORDERS_APPROVE = "orders.approve";
  public static final String ORDERS_CANCEL_ACCEPTED = "orders.cancel.accepted";
  public static final String ORDERS_CANCEL_FULFILMENT = "orders.cancel.fulfilment";
  public static final String ORDERS_RESCHEDULE = "orders.reschedule";
  public static final String STOCK_READ = "stock.read";
  public static final String STOCK_RECEIVE = "stock.receive";
  public static final String STOCK_ADJUST_REQUEST = "stock.adjust.request";
  public static final String STOCK_ADJUST_APPROVE = "stock.adjust.approve";
  public static final String PICKING_PERFORM = "picking.perform";
  public static final String PICKING_ASSIGN = "picking.assign";
  public static final String TRIPS_READ = "trips.read";
  public static final String TRIPS_MANAGE = "trips.manage";
  public static final String DELIVERIES_PERFORM = "deliveries.perform";
  public static final String RETURNS_REQUEST = "returns.request";
  public static final String RETURNS_APPROVE = "returns.approve";
  public static final String RETURNS_RECEIVE = "returns.receive";
  public static final String PAYMENTS_COLLECT = "payments.collect";
  public static final String RECEIVABLES_READ = "receivables.read";
  public static final String PORTAL_CATALOGUE_READ = "portal.catalogue.read";
  public static final String PORTAL_CART_MANAGE = "portal.cart.manage";
  public static final String PORTAL_ORDERS_CREATE = "portal.orders.create";
  public static final String PORTAL_ORDERS_READ = "portal.orders.read";
  public static final String PORTAL_PAYMENTS_SUBMIT = "portal.payments.submit";
  public static final String PORTAL_RETURNS_REQUEST = "portal.returns.request";
  public static final String PORTAL_ACCOUNT_READ = "portal.account.read";
  public static final String PLATFORM_TENANTS_READ = "platform.tenants.read";
  public static final String PLATFORM_TENANTS_MANAGE = "platform.tenants.manage";

  /** Every staff permission, in table order. */
  public static final List<String> STAFF =
      List.of(
          "users.read",
          "users.manage",
          "settings.read",
          "settings.manage",
          "catalogue.read",
          "catalogue.manage",
          "warehouses.read",
          "warehouses.manage",
          "routes.read",
          "routes.manage",
          "retailers.read",
          "retailers.manage",
          "retailers.credit.manage",
          "pricing.read",
          "pricing.manage",
          "imports.catalogue",
          "imports.opening-stock",
          "imports.opening-balances",
          "orders.read",
          "orders.create",
          "orders.approve",
          "orders.cancel.accepted",
          "orders.cancel.fulfilment",
          "orders.reschedule",
          "stock.read",
          "stock.receive",
          "stock.adjust.request",
          "stock.adjust.approve",
          "picking.perform",
          "picking.assign",
          "trips.read",
          "trips.manage",
          "deliveries.perform",
          "returns.request",
          "returns.approve",
          "returns.receive",
          "receivables.read",
          "payments.record",
          "payments.verify",
          "payments.collect",
          "receivables.adjust",
          "receivables.adjust.approve",
          "discrepancies.read",
          "discrepancies.resolve",
          "audit.read",
          "dashboard.read");

  public static final List<String> PORTAL =
      List.of(
          "portal.catalogue.read",
          "portal.cart.manage",
          "portal.orders.create",
          "portal.orders.read",
          "portal.payments.submit",
          "portal.returns.request",
          "portal.account.read");

  public static final List<String> PLATFORM =
      List.of(PLATFORM_TENANTS_READ, PLATFORM_TENANTS_MANAGE);

  private static final Map<Role, Set<String>> BY_ROLE = new EnumMap<>(Role.class);

  static {
    BY_ROLE.put(Role.OWNER, Set.copyOf(STAFF));
    BY_ROLE.put(
        Role.SALES_REP,
        Set.of(
            "settings.read",
            "catalogue.read",
            "warehouses.read",
            "routes.read",
            "retailers.read",
            "retailers.manage",
            "pricing.read",
            "orders.read",
            "orders.create",
            "stock.read",
            "returns.request",
            "receivables.read",
            "payments.collect"));
    BY_ROLE.put(
        Role.WAREHOUSE_STAFF,
        Set.of(
            "settings.read",
            "catalogue.read",
            "warehouses.read",
            "orders.read",
            "stock.read",
            "stock.receive",
            "stock.adjust.request",
            "picking.perform",
            "trips.read",
            "discrepancies.read"));
    BY_ROLE.put(
        Role.WAREHOUSE_MANAGER,
        Set.of(
            "users.read",
            "settings.read",
            "catalogue.read",
            "warehouses.read",
            "warehouses.manage",
            "routes.read",
            "retailers.read",
            "imports.opening-stock",
            "orders.read",
            "orders.cancel.accepted",
            "orders.cancel.fulfilment",
            "orders.reschedule",
            "stock.read",
            "stock.receive",
            "stock.adjust.request",
            "stock.adjust.approve",
            "picking.perform",
            "picking.assign",
            "trips.read",
            "trips.manage",
            "deliveries.perform",
            "returns.request",
            "returns.approve",
            "returns.receive",
            "discrepancies.read",
            "discrepancies.resolve",
            "audit.read",
            "dashboard.read"));
    BY_ROLE.put(
        Role.DELIVERY_STAFF,
        Set.of(
            "settings.read",
            "catalogue.read",
            "warehouses.read",
            "routes.read",
            "retailers.read",
            "orders.read",
            "trips.read",
            "deliveries.perform",
            "returns.request",
            "payments.collect"));
    BY_ROLE.put(
        Role.ACCOUNTANT,
        Set.of(
            "settings.read",
            "catalogue.read",
            "warehouses.read",
            "routes.read",
            "retailers.read",
            "retailers.credit.manage",
            "pricing.read",
            "imports.opening-balances",
            "orders.read",
            "stock.read",
            "receivables.read",
            "payments.record",
            "payments.verify",
            "receivables.adjust",
            "discrepancies.read",
            "audit.read",
            "dashboard.read"));
    BY_ROLE.put(Role.ORDER_APPROVER, Set.of("orders.approve"));
    BY_ROLE.put(Role.RETAILER_USER, Set.copyOf(PORTAL));
  }

  private Permissions() {}

  public static Set<String> of(Role role) {
    return BY_ROLE.getOrDefault(role, Set.of());
  }

  /** The union of the roles' permissions, sorted. */
  public static Set<String> of(Collection<Role> roles) {
    Set<String> result = new TreeSet<>();
    roles.forEach(r -> result.addAll(of(r)));
    return result;
  }
}
