package com.distributor.platform.isolation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * BE-1.08, the blocking gate: tenant A's credentials never reach tenant B's data, through any
 * endpoint, any host or the database itself. New endpoints with an {id} are covered automatically.
 */
class TenantIsolationIntegrationTest extends IntegrationTest {

  private static final String PASSWORD = "isolation password 1";

  @Autowired
  @Qualifier("requestMappingHandlerMapping")
  private RequestMappingHandlerMapping mappings;

  private Fixtures.Tenant a;
  private Fixtures.Tenant b;
  private UUID bOwner;
  private UUID bInvitation;
  private UUID bWarehouse;
  private UUID bPriceList;
  private Session aOwner;

  @BeforeEach
  void twoTenants() throws Exception {
    a = fixtures.tenant();
    b = fixtures.tenant();
    fixtures.staff(a, "owner@a.iso", PASSWORD, "OWNER");
    bOwner = fixtures.staff(b, "owner@b.iso", PASSWORD, "OWNER");
    aOwner = login(a.staffHost(), "owner@a.iso", PASSWORD);
    Session bSession = login(b.staffHost(), "owner@b.iso", PASSWORD);
    MvcResult invited =
        mvc.perform(
                withJson(
                    on(b.staffHost(), post("/api/v1/invitations"))
                        .header("Authorization", bSession.bearer()),
                    "{\"loginMethod\":\"EMAIL_PASSWORD\",\"email\":\"secret@b.iso\",\"name\":\"B secret\",\"roles\":[\"ACCOUNTANT\"]}"))
            .andExpect(status().isCreated())
            .andReturn();
    bInvitation = UUID.fromString(body(invited).get("id").asString());
    bWarehouse =
        UUID.fromString(
            body(mvc.perform(
                        withJson(
                            on(b.staffHost(), post("/api/v1/warehouses"))
                                .header("Authorization", bSession.bearer()),
                            "{\"code\":\"BW\",\"name\":\"B warehouse\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}"))
                    .andExpect(status().isCreated())
                    .andReturn())
                .get("id")
                .asString());
    bPriceList =
        UUID.fromString(
            body(mvc.perform(
                        withJson(
                            on(b.staffHost(), post("/api/v1/price-lists"))
                                .header("Authorization", bSession.bearer()),
                            "{\"code\":\"BP\",\"name\":\"B prices\"}"))
                    .andExpect(status().isCreated())
                    .andReturn())
                .get("id")
                .asString());
  }

  @Test
  void accessTokenOfTenantAIsRefusedOnTenantBHost() throws Exception {
    mvc.perform(on(b.staffHost(), get("/api/v1/me")).header("Authorization", aOwner.bearer()))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("TENANT_MISMATCH"));
    mvc.perform(on(b.staffHost(), get("/api/v1/users")).header("Authorization", aOwner.bearer()))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("TENANT_MISMATCH"));
  }

  @Test
  void refreshCookieOfTenantAOnTenantBHostRevokesItsFamily() throws Exception {
    mvc.perform(refresh(b.staffHost(), aOwner))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("TENANT_MISMATCH"));
    mvc.perform(refresh(a.staffHost(), aOwner)).andExpect(status().isUnauthorized());
  }

  @Test
  void everyIdEndpointHidesTenantBResources() throws Exception {
    List<UUID> foreignIds = List.of(bOwner, bInvitation, bWarehouse, bPriceList);
    List<String> checked = new ArrayList<>();
    for (Map.Entry<RequestMappingInfo, HandlerMethod> entry :
        mappings.getHandlerMethods().entrySet()) {
      RequestMappingInfo info = entry.getKey();
      for (String pattern : info.getPatternValues()) {
        if (!pattern.startsWith("/api/v1/")
            || pattern.startsWith("/api/v1/platform/")
            || !pattern.contains("{id}")) {
          continue;
        }
        for (var method : info.getMethodsCondition().getMethods()) {
          for (UUID id : foreignIds) {
            String path =
                pattern
                    .replace("{id}", id.toString())
                    .replaceAll("\\{[A-Za-z]+\\}", UUID.randomUUID().toString());
            MvcResult result =
                mvc.perform(
                        on(a.staffHost(), request(HttpMethod.valueOf(method.name()), path))
                            .header("Authorization", aOwner.bearer())
                            .header("If-Match", "\"0\"")
                            .header("Idempotency-Key", UUID.randomUUID().toString())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(
                                pattern.endsWith("/roles")
                                    ? "{\"roles\":[\"OWNER\"]}"
                                    : "{\"displayName\":\"x\"}"))
                    .andReturn();
            int code = result.getResponse().getStatus();
            // "instance" echoes the requested path; everything else must not mention tenant B's
            // data.
            String responseBody =
                result
                    .getResponse()
                    .getContentAsString()
                    .replace("\"instance\":\"" + path + "\"", "");
            assertThat(code).as(method + " " + path).isEqualTo(404);
            assertThat(responseBody).doesNotContain("b.iso").doesNotContain(id.toString());
            checked.add(method + " " + pattern);
          }
        }
      }
    }
    assertThat(checked).as("id endpoints exercised").hasSizeGreaterThanOrEqualTo(10);
    // Nothing of tenant B changed.
    assertThat(
            fixtures
                .superuser()
                .sql("SELECT revoked_at IS NULL FROM core.invitations WHERE id = :id")
                .param("id", bInvitation)
                .query(Boolean.class)
                .single())
        .isTrue();
  }

  @Test
  void listsShowOnlyTheCallersTenant() throws Exception {
    MvcResult users =
        mvc.perform(
                on(a.staffHost(), get("/api/v1/users")).header("Authorization", aOwner.bearer()))
            .andExpect(status().isOk())
            .andReturn();
    assertThat(users.getResponse().getContentAsString())
        .contains("owner@a.iso")
        .doesNotContain("b.iso");
    MvcResult invitations =
        mvc.perform(
                on(a.staffHost(), get("/api/v1/invitations"))
                    .header("Authorization", aOwner.bearer()))
            .andExpect(status().isOk())
            .andReturn();
    assertThat(invitations.getResponse().getContentAsString()).doesNotContain("b.iso");
  }

  @Test
  void staffTokenIsRefusedOnTheShopHostAndPathsAreGatedByHost() throws Exception {
    mvc.perform(on(a.shopHost(), get("/api/v1/me")).header("Authorization", aOwner.bearer()))
        .andExpect(status().isUnauthorized());
    mvc.perform(
            on(a.staffHost(), post("/api/v1/portal/auth/otp/request"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"phone\":\"+8801711111111\"}"))
        .andExpect(status().isNotFound());
    mvc.perform(on(a.shopHost(), get("/api/v1/users")).header("Authorization", aOwner.bearer()))
        .andExpect(status().isNotFound());
  }

  @Test
  void unknownSuspendedAndClosedTenants() throws Exception {
    mvc.perform(on("nosuchtenant.app.test", get("/api/v1/meta/version")))
        .andExpect(status().isOk());
    mvc.perform(
            withJson(
                on("nosuchtenant.app.test", post("/api/v1/auth/login")),
                "{\"email\":\"a@a.test\",\"password\":\"x\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("TENANT_NOT_FOUND"));
    Fixtures.Tenant suspended = fixtures.tenant(Fixtures.uniqueSlug(), "SUSPENDED");
    mvc.perform(
            withJson(
                on(suspended.staffHost(), post("/api/v1/auth/login")),
                "{\"email\":\"a@a.test\",\"password\":\"x\"}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("TENANT_SUSPENDED"));
    Fixtures.Tenant closed = fixtures.tenant(Fixtures.uniqueSlug(), "CLOSED");
    mvc.perform(
            withJson(
                on(closed.staffHost(), post("/api/v1/auth/login")),
                "{\"email\":\"a@a.test\",\"password\":\"x\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("TENANT_NOT_FOUND"));
  }

  @Test
  void databaseRowLevelSecurityFailsClosed() {
    SingleConnectionDataSource connection =
        new SingleConnectionDataSource(url(), "app", "app-test", true);
    try {
      JdbcClient app = JdbcClient.create(connection);
      assertThat(app.sql("SELECT count(*) FROM core.users").query(Long.class).single()).isZero();
      app.sql("SELECT set_config('app.tenant_id', :t, false)")
          .param("t", a.id().toString())
          .query(String.class)
          .single();
      assertThat(app.sql("SELECT count(*) FROM core.users").query(Long.class).single())
          .isEqualTo(1);
      assertThat(
              app.sql("SELECT count(*) FROM core.users WHERE tenant_id = :b")
                  .param("b", b.id())
                  .query(Long.class)
                  .single())
          .isZero();
      assertThat(
              app.sql("UPDATE core.users SET display_name = 'hacked' WHERE tenant_id = :b")
                  .param("b", b.id())
                  .update())
          .isZero();
    } finally {
      connection.destroy();
    }
  }
}
