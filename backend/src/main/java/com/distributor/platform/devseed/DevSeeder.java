package com.distributor.platform.devseed;

import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.console.infrastructure.ConsoleDatabase;
import com.distributor.platform.console.infrastructure.Totp;
import com.distributor.platform.console.infrastructure.TotpSecretCipher;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Local demo data, only with app.dev-seed.enabled (the "local" profile). Idempotent. Creates the
 * tenant "demo" (http://demo.app.localhost:5173) with an Owner, a phone-login delivery driver and a
 * retailer with a portal user, plus a platform admin whose authenticator URI is logged at start.
 * The passwords below are for local use only and are printed in the log on purpose.
 */
@Component
@ConditionalOnProperty(name = "app.dev-seed.enabled", havingValue = "true")
public class DevSeeder {

  public static final String SLUG = "demo";
  public static final String OWNER_EMAIL = "owner@demo.local";
  public static final String OWNER_PASSWORD = "demo-owner-password";
  public static final String DRIVER_PHONE = "+8801711000001";
  public static final String RETAILER_PHONE = "+8801711000002";
  public static final String ADMIN_EMAIL = "admin@platform.local";
  public static final String ADMIN_PASSWORD = "platform-admin-password";

  private static final Logger LOG = LoggerFactory.getLogger(DevSeeder.class);

  private final JdbcClient jdbc;
  private final TransactionTemplate transactions;
  private final ConsoleDatabase console;
  private final PasswordHasher hasher;
  private final TotpSecretCipher cipher;
  private final AppProperties properties;

  public DevSeeder(
      JdbcClient jdbc,
      PlatformTransactionManager transactionManager,
      ConsoleDatabase console,
      PasswordHasher hasher,
      TotpSecretCipher cipher,
      AppProperties properties) {
    this.jdbc = jdbc;
    this.transactions = new TransactionTemplate(transactionManager);
    this.console = console;
    this.hasher = hasher;
    this.cipher = cipher;
    this.properties = properties;
  }

  @EventListener(ApplicationReadyEvent.class)
  public void seed() {
    try {
      seedPlatformAdmin();
      seedDemoTenant();
    } catch (RuntimeException e) {
      LOG.warn("Dev seed skipped: {}", e.getMessage());
    }
  }

  private void seedPlatformAdmin() {
    Optional<UUID> existing =
        console
            .jdbc()
            .sql("SELECT id FROM core.platform_admins WHERE email = :e")
            .param("e", ADMIN_EMAIL)
            .query(UUID.class)
            .optional();
    String secret;
    UUID id;
    if (existing.isPresent()) {
      id = existing.get();
      byte[] enc =
          console
              .jdbc()
              .sql("SELECT totp_secret_enc FROM core.platform_admins WHERE id = :id")
              .param("id", id)
              .query((rs, i) -> rs.getBytes(1))
              .single();
      secret = cipher.decrypt(Objects.requireNonNull(enc), id.toString());
    } else {
      id = Ids.newId();
      secret = Totp.newSecret();
      console
          .jdbc()
          .sql(
              "INSERT INTO core.platform_admins (id, email, password_hash, totp_secret_enc) VALUES (:id, :e, :h, :t)")
          .param("id", id)
          .param("e", ADMIN_EMAIL)
          .param("h", hasher.hash(ADMIN_PASSWORD))
          .param("t", cipher.encrypt(secret, id.toString()))
          .update();
    }
    String uri =
        "otpauth://totp/"
            + URLEncoder.encode("Distributor console:" + ADMIN_EMAIL, StandardCharsets.UTF_8)
            + "?secret="
            + secret
            + "&issuer=Distributor";
    LOG.info(
        "DEV platform admin: {} / {} at http://{}  TOTP URI: {}",
        ADMIN_EMAIL,
        ADMIN_PASSWORD,
        properties.hosts().consoleHost(),
        uri);
  }

  private void seedDemoTenant() {
    boolean exists =
        console
                .jdbc()
                .sql("SELECT count(*) FROM core.tenants WHERE subdomain = :s")
                .param("s", SLUG)
                .query(Long.class)
                .single()
            > 0;
    if (!exists) {
      UUID tenant = Ids.newId();
      TenantContext.callAs(
          new TenantContext.Values(tenant, null, "dev-seed", "system:dev-seed"),
          () -> transactions.execute(status -> insertDemo(tenant)));
    }
    LOG.info(
        "DEV tenant: {} (owner {} / {}; driver OTP {}; retailer OTP {}; SMS codes appear in the SMS sink log)",
        properties.hosts().staffOrigin(SLUG),
        OWNER_EMAIL,
        OWNER_PASSWORD,
        DRIVER_PHONE,
        RETAILER_PHONE);
  }

  private UUID insertDemo(UUID tenant) {
    jdbc.sql(
            "INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone, default_currency,"
                + " locale, plan, status) VALUES (:id, 'Demo Distributors', :slug, 'BD', :region, :cell, 'Asia/Dhaka',"
                + " 'BDT', 'en', 'TRIAL', 'ACTIVE')")
        .param("id", tenant)
        .param("slug", SLUG)
        .param("region", properties.cell().region())
        .param("cell", properties.cell().id())
        .update();
    jdbc.sql("INSERT INTO core.tenant_settings (tenant_id) VALUES (:id)")
        .param("id", tenant)
        .update();
    UUID owner =
        user(
            tenant,
            "STAFF",
            "EMAIL_PASSWORD",
            "Demo Owner",
            OWNER_EMAIL,
            null,
            hasher.hash(OWNER_PASSWORD));
    role(tenant, owner, "OWNER");
    UUID driver = user(tenant, "STAFF", "PHONE_OTP", "Demo Driver", null, DRIVER_PHONE, null);
    role(tenant, driver, "DELIVERY_STAFF");
    UUID warehouse = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.warehouses (id, tenant_id, code, name, country_code, time_zone)"
                + " VALUES (:id, :t, 'WH1', 'Main warehouse', 'BD', 'Asia/Dhaka')")
        .param("id", warehouse)
        .param("t", tenant)
        .update();
    UUID route = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.routes (id, tenant_id, code, name, warehouse_id) VALUES (:id, :t, 'R1', 'Route 1', :w)")
        .param("id", route)
        .param("t", tenant)
        .param("w", warehouse)
        .update();
    UUID retailer = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.retailers (id, tenant_id, code, name, owner_name, phone_e164, country_code, route_id,"
                + " currency) VALUES (:id, :t, 'RT1', 'Demo Shop', 'Demo Shopkeeper', :p, 'BD', :r, 'BDT')")
        .param("id", retailer)
        .param("t", tenant)
        .param("p", RETAILER_PHONE)
        .param("r", route)
        .update();
    UUID shopUser =
        user(tenant, "RETAILER", "PHONE_OTP", "Demo Shopkeeper", null, RETAILER_PHONE, null);
    role(tenant, shopUser, "RETAILER_USER");
    jdbc.sql(
            "INSERT INTO core.retailer_users (tenant_id, retailer_id, user_id) VALUES (:t, :r, :u)")
        .param("t", tenant)
        .param("r", retailer)
        .param("u", shopUser)
        .update();
    return tenant;
  }

  private UUID user(
      UUID tenant,
      String type,
      String method,
      String name,
      @org.jspecify.annotations.Nullable String email,
      @org.jspecify.annotations.Nullable String phone,
      @org.jspecify.annotations.Nullable String hash) {
    UUID id = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, email, phone_e164,"
                + " password_hash) VALUES (:id, :t, :type, :method, :name, :email, :phone, :hash)")
        .param("id", id)
        .param("t", tenant)
        .param("type", type)
        .param("method", method)
        .param("name", name)
        .param("email", email)
        .param("phone", phone)
        .param("hash", hash)
        .update();
    return id;
  }

  private void role(UUID tenant, UUID user, String role) {
    jdbc.sql("INSERT INTO core.user_roles (tenant_id, user_id, role) VALUES (:t, :u, :r)")
        .param("t", tenant)
        .param("u", user)
        .param("r", role)
        .update();
  }
}
