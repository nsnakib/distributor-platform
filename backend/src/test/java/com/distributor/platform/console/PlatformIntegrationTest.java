package com.distributor.platform.console;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.console.infrastructure.Totp;
import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

/** BE-1.06: platform admin login with TOTP; create a tenant and invite its first Owner. */
class PlatformIntegrationTest extends IntegrationTest {

  private static final String CONSOLE = "console.test";
  private static final String PASSWORD = "platform admin password";

  @Test
  void loginNeedsPasswordAndAFreshTotpCode() throws Exception {
    String adminEmail = "a" + UUID.randomUUID() + "@platform.test";
    String secret = fixtures.platformAdmin(adminEmail, PASSWORD);
    mvc.perform(
            withJson(
                on(CONSOLE, post("/api/v1/platform/auth/login")),
                login(adminEmail, "000000".equals(code(secret)) ? "111111" : "000000")))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("AUTH_MFA_INVALID"));
    String code = code(secret);
    mvc.perform(withJson(on(CONSOLE, post("/api/v1/platform/auth/login")), login(adminEmail, code)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.expiresIn").value(300));
    mvc.perform(withJson(on(CONSOLE, post("/api/v1/platform/auth/login")), login(adminEmail, code)))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("AUTH_MFA_INVALID")); // replay of the same code
  }

  @Test
  void createTenantIsIdempotentAndTheOwnerInvitationActivatesIt() throws Exception {
    String token = adminToken();
    String slug = Fixtures.uniqueSlug();
    String key = UUID.randomUUID().toString();
    String request = tenantRequest(slug, "Acme Traders");

    MvcResult created =
        mvc.perform(
                withJson(
                    on(CONSOLE, post("/api/v1/platform/tenants"))
                        .header("Authorization", token)
                        .header("Idempotency-Key", key),
                    request))
            .andExpect(status().isAccepted())
            .andExpect(header().exists("Location"))
            .andExpect(jsonPath("$.status").value("PROVISIONING"))
            .andExpect(jsonPath("$.slug").value(slug))
            .andReturn();
    UUID id = UUID.fromString(body(created).get("id").asString());

    mvc.perform(
            withJson(
                on(CONSOLE, post("/api/v1/platform/tenants"))
                    .header("Authorization", token)
                    .header("Idempotency-Key", key),
                request))
        .andExpect(status().isAccepted())
        .andExpect(jsonPath("$.id").value(id.toString()));
    mvc.perform(
            withJson(
                on(CONSOLE, post("/api/v1/platform/tenants"))
                    .header("Authorization", token)
                    .header("Idempotency-Key", key),
                tenantRequest(slug, "Other Name")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REUSED"));
    mvc.perform(
            withJson(
                on(CONSOLE, post("/api/v1/platform/tenants")).header("Authorization", token),
                request))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REQUIRED"));
    mvc.perform(
            withJson(
                on(CONSOLE, post("/api/v1/platform/tenants"))
                    .header("Authorization", token)
                    .header("Idempotency-Key", UUID.randomUUID().toString()),
                request))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("CONFLICT_DUPLICATE"));

    mvc.perform(on(CONSOLE, get("/api/v1/platform/tenants/" + id)).header("Authorization", token))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Acme Traders"));
    mvc.perform(
            on(CONSOLE, get("/api/v1/platform/tenants").param("q", slug))
                .header("Authorization", token))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].id").value(id.toString()));

    // The invited Owner accepts on the new tenant's host; the tenant becomes ACTIVE.
    assertThat(email.sent()).hasSize(1);
    String invitation = email.lastToken("owner@" + slug + ".test");
    String host = slug + ".app.test";
    mvc.perform(
            withJson(
                on(host, post("/api/v1/auth/invitations/accept")),
                "{\"token\":\""
                    + invitation
                    + "\",\"name\":\"Acme Owner\",\"password\":\"owner password 12345\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.user.roles[0]").value("OWNER"));
    assertThat(fixtures.tenantStatus(id)).isEqualTo("ACTIVE");
    login(host, "owner@" + slug + ".test", "owner password 12345");
  }

  @Test
  void reservedAndInvalidValuesAreRejected() throws Exception {
    String token = adminToken();
    mvc.perform(
            withJson(
                on(CONSOLE, post("/api/v1/platform/tenants"))
                    .header("Authorization", token)
                    .header("Idempotency-Key", UUID.randomUUID().toString()),
                tenantRequest("console", "X").replace("Asia/Dhaka", "Mars/Base")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
        .andExpect(jsonPath("$.errors.length()").value(2));
  }

  @Test
  void tenantTokensAreUselessOnTheConsoleAndViceVersa() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "o@cross.test", "owner password 123", "OWNER");
    Session staff = login(t.staffHost(), "o@cross.test", "owner password 123");
    mvc.perform(
            on(CONSOLE, get("/api/v1/platform/tenants")).header("Authorization", staff.bearer()))
        .andExpect(status().isUnauthorized());
    String admin = adminToken();
    mvc.perform(on(t.staffHost(), get("/api/v1/me")).header("Authorization", admin))
        .andExpect(status().isUnauthorized());
    mvc.perform(on(t.staffHost(), get("/api/v1/platform/tenants")).header("Authorization", admin))
        .andExpect(status().isNotFound());
  }

  private String adminToken() throws Exception {
    String adminEmail = "a" + UUID.randomUUID() + "@platform.test";
    String secret = fixtures.platformAdmin(adminEmail, PASSWORD);
    MvcResult result =
        mvc.perform(
                withJson(
                    on(CONSOLE, post("/api/v1/platform/auth/login")),
                    login(adminEmail, code(secret))))
            .andExpect(status().isOk())
            .andReturn();
    return "Bearer " + body(result).get("accessToken").asString();
  }

  private String code(String secret) {
    return Totp.code(secret, clock.instant());
  }

  private static String login(String email, String totp) {
    return "{\"email\":\""
        + email
        + "\",\"password\":\""
        + PASSWORD
        + "\",\"totp\":\""
        + totp
        + "\"}";
  }

  private static String tenantRequest(String slug, String name) {
    return "{\"slug\":\""
        + slug
        + "\",\"name\":\""
        + name
        + "\",\"country\":\"BD\",\"timeZone\":\"Asia/Dhaka\","
        + "\"currency\":\"BDT\",\"plan\":\"TRIAL\",\"ownerEmail\":\"owner@"
        + slug
        + ".test\",\"ownerName\":\"Owner\"}";
  }
}
