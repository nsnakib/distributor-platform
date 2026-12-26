package com.distributor.platform.devseed;

import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.console.infrastructure.ConsoleDatabase;
import com.distributor.platform.stock.application.StockService;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Many small, realistic tenants for staging and load work (PQ-2.02): {@code synthetic-001} to
 * {@code synthetic-NNN}, each with an Owner, a warehouse, two routes, ten products (piece and
 * 24-piece case) with prices, twenty retailers and opening stock written through the stock ledger.
 * Runs only with {@code app.dev-seed.enabled=true} and {@code app.dev-seed.synthetic-tenants=N};
 * existing tenants are skipped, so it can be run again to top up. All Owners share one local-only
 * password, printed in the log.
 */
@Component
@ConditionalOnProperty(name = "app.dev-seed.enabled", havingValue = "true")
public class SyntheticTenantSeeder {

  public static final String OWNER_PASSWORD = "synthetic-owner-password";

  private static final Logger LOG = LoggerFactory.getLogger(SyntheticTenantSeeder.class);
  private static final int PRODUCTS = 10;
  private static final int RETAILERS = 20;

  private final JdbcClient jdbc;
  private final TransactionTemplate transactions;
  private final ConsoleDatabase console;
  private final PasswordHasher hasher;
  private final AppProperties properties;
  private final StockService stock;
  private final int count;

  public SyntheticTenantSeeder(
      JdbcClient jdbc,
      PlatformTransactionManager transactionManager,
      ConsoleDatabase console,
      PasswordHasher hasher,
      AppProperties properties,
      StockService stock,
      @Value("${app.dev-seed.synthetic-tenants:0}") int count) {
    this.jdbc = jdbc;
    this.transactions = new TransactionTemplate(transactionManager);
    this.console = console;
    this.hasher = hasher;
    this.properties = properties;
    this.stock = stock;
    this.count = count;
  }

  @EventListener(ApplicationReadyEvent.class)
  public void seedConfigured() {
    if (count > 0) {
      try {
        LOG.info("Synthetic tenants: {} created", seed(count));
      } catch (RuntimeException e) {
        LOG.warn("Synthetic tenant seed stopped: {}", e.getMessage());
      }
    }
  }

  /** Creates the missing tenants of {@code synthetic-001..count}; returns how many were new. */
  public int seed(int tenants) {
    String hash = hasher.hash(OWNER_PASSWORD);
    int created = 0;
    for (int i = 1; i <= tenants; i++) {
      String slug = String.format("synthetic-%03d", i);
      boolean exists =
          console
                  .jdbc()
                  .sql("SELECT count(*) FROM core.tenants WHERE subdomain = :s")
                  .param("s", slug)
                  .query(Long.class)
                  .single()
              > 0;
      if (exists) {
        continue;
      }
      UUID tenant = Ids.newId();
      TenantContext.callAs(
          new TenantContext.Values(tenant, null, "synthetic-seed", "system:synthetic-seed"),
          () -> transactions.execute(status -> insert(tenant, slug, hash)));
      created++;
    }
    return created;
  }

  private UUID insert(UUID tenant, String slug, String hash) {
    jdbc.sql(
            "INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone, default_currency,"
                + " locale, plan, status) VALUES (:id, :name, :slug, 'BD', :region, :cell, 'Asia/Dhaka', 'BDT', 'en',"
                + " 'TRIAL', 'ACTIVE')")
        .param("id", tenant)
        .param("name", "Synthetic " + slug)
        .param("slug", slug)
        .param("region", properties.cell().region())
        .param("cell", properties.cell().id())
        .update();
    jdbc.sql("INSERT INTO core.tenant_settings (tenant_id) VALUES (:id)")
        .param("id", tenant)
        .update();
    UUID owner = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, email, password_hash)"
                + " VALUES (:id, :t, 'STAFF', 'EMAIL_PASSWORD', 'Synthetic Owner', :email, :hash)")
        .param("id", owner)
        .param("t", tenant)
        .param("email", "owner@" + slug + ".local")
        .param("hash", hash)
        .update();
    jdbc.sql("INSERT INTO core.user_roles (tenant_id, user_id, role) VALUES (:t, :u, 'OWNER')")
        .param("t", tenant)
        .param("u", owner)
        .update();
    UUID warehouse = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.warehouses (id, tenant_id, code, name, country_code, time_zone)"
                + " VALUES (:id, :t, 'WH1', 'Main warehouse', 'BD', 'Asia/Dhaka')")
        .param("id", warehouse)
        .param("t", tenant)
        .update();
    List<UUID> routes = new ArrayList<>();
    for (int r = 1; r <= 2; r++) {
      UUID route = Ids.newId();
      routes.add(route);
      jdbc.sql(
              "INSERT INTO core.routes (id, tenant_id, code, name, warehouse_id) VALUES (:id, :t, :code, :name, :w)")
          .param("id", route)
          .param("t", tenant)
          .param("code", "R" + r)
          .param("name", "Route " + r)
          .param("w", warehouse)
          .update();
    }
    for (int n = 1; n <= RETAILERS; n++) {
      jdbc.sql(
              "INSERT INTO core.retailers (id, tenant_id, code, name, owner_name, phone_e164, country_code, route_id,"
                  + " currency) VALUES (:id, :t, :code, :name, 'Shopkeeper', :phone, 'BD', :route, 'BDT')")
          .param("id", Ids.newId())
          .param("t", tenant)
          .param("code", String.format("RT%03d", n))
          .param("name", "Shop " + n)
          .param(
              "phone",
              String.format("+88017%08d", Math.abs((slug(tenant) * 31L + n) % 100_000_000L)))
          .param("route", routes.get(n % 2))
          .update();
    }
    jdbc.sql(
            "INSERT INTO core.tax_rates (id, tenant_id, category_code, name, rate_bp) VALUES (:id, :t, 'STD', 'Standard', 1500)")
        .param("id", Ids.newId())
        .param("t", tenant)
        .update();
    UUID category = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.categories (id, tenant_id, code, name, level) VALUES (:id, :t, 'GEN', 'General', 1)")
        .param("id", category)
        .param("t", tenant)
        .update();
    UUID priceList = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.price_lists (id, tenant_id, code, name, currency, is_default)"
                + " VALUES (:id, :t, 'RETAIL', 'Retail', 'BDT', true)")
        .param("id", priceList)
        .param("t", tenant)
        .update();
    for (int p = 1; p <= PRODUCTS; p++) {
      UUID product = Ids.newId();
      UUID piece = Ids.newId();
      UUID box = Ids.newId();
      jdbc.sql(
              "INSERT INTO core.products (id, tenant_id, sku, name, category_id, base_unit, tax_category)"
                  + " VALUES (:id, :t, :sku, :name, :c, 'PC', 'STD')")
          .param("id", product)
          .param("t", tenant)
          .param("sku", String.format("SKU-%03d", p))
          .param("name", "Product " + p)
          .param("c", category)
          .update();
      unit(tenant, product, piece, "PC", 1, true);
      unit(tenant, product, box, "CASE", 24, false);
      price(tenant, priceList, product, piece, 4000L + p * 100L);
      price(tenant, priceList, product, box, (4000L + p * 100L) * 24 - 2000);
      stock.receive(
          warehouse,
          product,
          24L * 50,
          new StockService.Ref("IMPORT_JOB", Ids.newId()),
          "Synthetic opening stock",
          AuditWriter.Actor.system("synthetic-seed"),
          null);
    }
    return tenant;
  }

  private static long slug(UUID tenant) {
    return Math.abs(tenant.getLeastSignificantBits() % 1_000_000L);
  }

  private void unit(UUID tenant, UUID product, UUID id, String name, long factor, boolean base) {
    jdbc.sql(
            "INSERT INTO core.product_units (id, tenant_id, product_id, unit_name, factor_to_base, is_base)"
                + " VALUES (:id, :t, :p, :n, :f, :b)")
        .param("id", id)
        .param("t", tenant)
        .param("p", product)
        .param("n", name)
        .param("f", factor)
        .param("b", base)
        .update();
  }

  private void price(UUID tenant, UUID list, UUID product, UUID unit, long minor) {
    jdbc.sql(
            "INSERT INTO core.price_list_items (id, tenant_id, price_list_id, product_id, unit_id, price_minor)"
                + " VALUES (:id, :t, :l, :p, :u, :m)")
        .param("id", Ids.newId())
        .param("t", tenant)
        .param("l", list)
        .param("p", product)
        .param("u", unit)
        .param("m", minor)
        .update();
  }
}
