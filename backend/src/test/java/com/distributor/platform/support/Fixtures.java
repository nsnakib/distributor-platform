package com.distributor.platform.support;

import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.console.infrastructure.Totp;
import com.distributor.platform.console.infrastructure.TotpSecretCipher;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * Test data written as the database superuser (bypasses row-level security), so every test can
 * build its own tenants without going through the API under test.
 */
public final class Fixtures {

  /** A tenant created for one test. */
  public record Tenant(UUID id, String slug) {
    public String staffHost() {
      return slug + ".app.test";
    }

    public String shopHost() {
      return slug + ".shop.test";
    }
  }

  /** A retailer and its portal user. */
  public record Retailer(UUID retailerId, UUID userId, String phone) {}

  private final JdbcClient su;
  private final PasswordHasher hasher;
  private final TotpSecretCipher cipher;

  public Fixtures(
      String url, String user, String password, PasswordHasher hasher, TotpSecretCipher cipher) {
    this.su = JdbcClient.create(new DriverManagerDataSource(url, user, password));
    this.hasher = hasher;
    this.cipher = cipher;
  }

  public JdbcClient superuser() {
    return su;
  }

  public static String uniqueSlug() {
    return "t"
        + Long.toString(ThreadLocalRandom.current().nextLong(Long.MAX_VALUE), 36)
            .toLowerCase(Locale.ROOT)
            .substring(0, 8);
  }

  public static String uniquePhone() {
    return "+88017" + String.format("%08d", ThreadLocalRandom.current().nextInt(100_000_000));
  }

  public Tenant tenant() {
    return tenant(uniqueSlug(), "ACTIVE");
  }

  public Tenant tenant(String slug, String status) {
    UUID id = Ids.newId();
    su.sql(
            "INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone, default_currency,"
                + " status, closed_at) VALUES (:id, :name, :slug, 'BD', 'local', 'local-c1', 'Asia/Dhaka', 'BDT', :status,"
                + " CASE WHEN :status = 'CLOSED' THEN now() END)")
        .param("id", id)
        .param("name", "Tenant " + slug)
        .param("slug", slug)
        .param("status", status)
        .update();
    su.sql("INSERT INTO core.tenant_settings (tenant_id) VALUES (:id)").param("id", id).update();
    return new Tenant(id, slug);
  }

  public UUID staff(Tenant tenant, String email, String password, String... roles) {
    UUID id =
        user(
            tenant,
            "STAFF",
            "EMAIL_PASSWORD",
            "Staff " + email,
            email,
            null,
            hasher.hash(password));
    for (String role : roles) {
      role(tenant, id, role);
    }
    return id;
  }

  public UUID phoneStaff(Tenant tenant, String phone, String... roles) {
    UUID id = user(tenant, "STAFF", "PHONE_OTP", "Driver " + phone, null, phone, null);
    for (String role : roles) {
      role(tenant, id, role);
    }
    return id;
  }

  public Retailer retailer(Tenant tenant, String phone) {
    UUID warehouse = Ids.newId();
    su.sql(
            "INSERT INTO core.warehouses (id, tenant_id, code, name, country_code, time_zone) VALUES (:id, :t, :c, 'WH', 'BD', 'Asia/Dhaka')")
        .param("id", warehouse)
        .param("t", tenant.id())
        .param("c", "W" + warehouse.toString().substring(0, 6))
        .update();
    UUID route = Ids.newId();
    su.sql(
            "INSERT INTO core.routes (id, tenant_id, code, name, warehouse_id) VALUES (:id, :t, :c, 'Route', :w)")
        .param("id", route)
        .param("t", tenant.id())
        .param("c", "R" + route.toString().substring(0, 6))
        .param("w", warehouse)
        .update();
    UUID retailer = Ids.newId();
    su.sql(
            "INSERT INTO core.retailers (id, tenant_id, code, name, phone_e164, country_code, route_id, currency)"
                + " VALUES (:id, :t, :c, 'Shop', :p, 'BD', :r, 'BDT')")
        .param("id", retailer)
        .param("t", tenant.id())
        .param("c", "S" + retailer.toString().substring(0, 6))
        .param("p", phone)
        .param("r", route)
        .update();
    UUID user = user(tenant, "RETAILER", "PHONE_OTP", "Shopkeeper", null, phone, null);
    role(tenant, user, "RETAILER_USER");
    su.sql("INSERT INTO core.retailer_users (tenant_id, retailer_id, user_id) VALUES (:t, :r, :u)")
        .param("t", tenant.id())
        .param("r", retailer)
        .param("u", user)
        .update();
    return new Retailer(retailer, user, phone);
  }

  /** A phone-OTP portal login for an existing retailer (created through the staff API). */
  public Retailer retailerUser(Tenant tenant, UUID retailerId, String phone) {
    UUID user = user(tenant, "RETAILER", "PHONE_OTP", "Shopkeeper", null, phone, null);
    role(tenant, user, "RETAILER_USER");
    su.sql("INSERT INTO core.retailer_users (tenant_id, retailer_id, user_id) VALUES (:t, :r, :u)")
        .param("t", tenant.id())
        .param("r", retailerId)
        .param("u", user)
        .update();
    return new Retailer(retailerId, user, phone);
  }

  /** Creates a platform admin and returns its Base32 TOTP secret. */
  public String platformAdmin(String email, String password) {
    UUID id = Ids.newId();
    String secret = Totp.newSecret();
    su.sql(
            "INSERT INTO core.platform_admins (id, email, password_hash, totp_secret_enc) VALUES (:id, :e, :h, :t)")
        .param("id", id)
        .param("e", email)
        .param("h", hasher.hash(password))
        .param("t", cipher.encrypt(secret, id.toString()))
        .update();
    return secret;
  }

  public String tenantStatus(UUID tenant) {
    return su.sql("SELECT status FROM core.tenants WHERE id = :id")
        .param("id", tenant)
        .query(String.class)
        .single();
  }

  private UUID user(
      Tenant tenant,
      String type,
      String method,
      String name,
      String email,
      String phone,
      String hash) {
    UUID id = Ids.newId();
    su.sql(
            "INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, email, phone_e164, password_hash)"
                + " VALUES (:id, :t, :type, :m, :n, :e, :p, :h)")
        .param("id", id)
        .param("t", tenant.id())
        .param("type", type)
        .param("m", method)
        .param("n", name)
        .param("e", email)
        .param("p", phone)
        .param("h", hash)
        .update();
    return id;
  }

  private void role(Tenant tenant, UUID user, String role) {
    su.sql("INSERT INTO core.user_roles (tenant_id, user_id, role) VALUES (:t, :u, :r)")
        .param("t", tenant.id())
        .param("u", user)
        .param("r", role)
        .update();
  }
}
