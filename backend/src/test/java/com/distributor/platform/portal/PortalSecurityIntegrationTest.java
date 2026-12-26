package com.distributor.platform.portal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import tools.jackson.databind.JsonNode;

/**
 * BE-8.04 and DB-8.02: a retailer sees only its own data, retailer tokens never reach staff
 * endpoints, staff tokens never reach portal endpoints, and every portal table is row-level
 * secured.
 */
class PortalSecurityIntegrationTest extends PortalWorld {

  @Autowired
  @Qualifier("requestMappingHandlerMapping")
  private RequestMappingHandlerMapping mappings;

  @Test
  void aRetailerCannotSeeOrChangeAnotherRetailersData() throws Exception {
    World w = world();
    JsonNode order = checkout(w.a(), fillCart(w, w.a(), 1));
    String orderId = order.get("id").asString();
    fillCart(w, w.a(), 3);

    // Retailer B is told 404, exactly as for an order that does not exist.
    MvcResult foreign = mvc.perform(w.b().as(get("/api/v1/portal/orders/" + orderId))).andReturn();
    MvcResult missing =
        mvc.perform(w.b().as(get("/api/v1/portal/orders/" + UUID.randomUUID()))).andReturn();
    assertThat(foreign.getResponse().getStatus()).isEqualTo(404);
    assertThat(missing.getResponse().getStatus()).isEqualTo(404);
    assertThat(body(foreign).get("code")).isEqualTo(body(missing).get("code"));
    mvc.perform(w.b().as(post("/api/v1/portal/orders/" + orderId + "/cancel")))
        .andExpect(status().isNotFound());
    mvc.perform(w.b().as(post("/api/v1/portal/orders/" + orderId + "/reorder")))
        .andExpect(status().isNotFound());
    mvc.perform(w.b().as(get("/api/v1/portal/orders")))
        .andExpect(jsonPath("$.items.length()").value(0));
    // B's own cart is separate from A's, and B cannot name A as the buyer.
    mvc.perform(w.b().as(get("/api/v1/portal/cart")))
        .andExpect(jsonPath("$.lines.length()").value(0));
    mvc.perform(
            w.b()
                .as(
                    post("/api/v1/portal/orders").header("Idempotency-Key", key()),
                    "{\"cartVersion\":0}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("CART_EMPTY"));
    // The order is untouched.
    assertThat(
            fixtures
                .superuser()
                .sql("SELECT status FROM core.orders WHERE id = :id")
                .param("id", UUID.fromString(orderId))
                .query(String.class)
                .single())
        .isEqualTo("ACCEPTED");
    // Notifications are per user.
    notify(w, w.a().userId(), "A only");
    notify(w, w.b().userId(), "B only");
    String a =
        mvc.perform(w.a().as(get("/api/v1/portal/notifications")))
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(a).contains(w.a().userId().toString()).doesNotContain("B only");
    String b =
        mvc.perform(w.b().as(get("/api/v1/portal/notifications")))
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(b).contains("B only").doesNotContain("A only");
  }

  @Test
  void aRetailerTokenIsRefusedOnEveryStaffEndpoint() throws Exception {
    World w = world();
    String staffHost = w.tenant().staffHost();
    List<String> checked = new ArrayList<>();
    for (Map.Entry<RequestMappingInfo, ?> entry : mappings.getHandlerMethods().entrySet()) {
      RequestMappingInfo info = entry.getKey();
      for (String pattern : info.getPatternValues()) {
        if (!pattern.startsWith("/api/v1/")
            || pattern.startsWith("/api/v1/portal/")
            || pattern.startsWith("/api/v1/platform/")
            || pattern.startsWith("/api/v1/auth/")
            || pattern.equals("/api/v1/meta/version")) {
          continue;
        }
        String path = pattern.replaceAll("\\{[A-Za-z]+\\}", UUID.randomUUID().toString());
        for (var method : info.getMethodsCondition().getMethods()) {
          // On the staff host the portal audience is wrong: 401 before any handler runs.
          MvcResult onStaffHost =
              mvc.perform(
                      on(staffHost, request(HttpMethod.valueOf(method.name()), path))
                          .header("Authorization", w.a().session().bearer())
                          .header("Idempotency-Key", key())
                          .contentType(MediaType.APPLICATION_JSON)
                          .content("{}"))
                  .andReturn();
          assertThat(onStaffHost.getResponse().getStatus())
              .as(method + " " + path + " on the staff host")
              .isEqualTo(401);
          assertThat(body(onStaffHost).get("code").asString()).isEqualTo("AUTH_TOKEN_INVALID");
          // On the shop host the path is not served at all (/me is the one shared path).
          if (pattern.equals("/api/v1/me")) {
            checked.add(method + " " + pattern);
            continue;
          }
          MvcResult onShopHost =
              mvc.perform(
                      w.a()
                          .as(request(HttpMethod.valueOf(method.name()), path))
                          .header("Idempotency-Key", key())
                          .contentType(MediaType.APPLICATION_JSON)
                          .content("{}"))
                  .andReturn();
          assertThat(onShopHost.getResponse().getStatus())
              .as(method + " " + path + " on the shop host")
              .isEqualTo(404);
          checked.add(method + " " + pattern);
        }
      }
    }
    assertThat(checked).as("staff endpoints exercised").hasSizeGreaterThan(50);
    // Defence in depth: the retailer role holds only portal permissions.
    assertThat(Permissions.of(Role.RETAILER_USER))
        .containsExactlyInAnyOrderElementsOf(Permissions.PORTAL);
    assertThat(Permissions.of(Role.RETAILER_USER)).doesNotContainAnyElementsOf(Permissions.STAFF);
  }

  @Test
  void staffTokensAreRefusedOnEveryPortalEndpoint() throws Exception {
    World w = world();
    List<String> checked = new ArrayList<>();
    for (Map.Entry<RequestMappingInfo, ?> entry : mappings.getHandlerMethods().entrySet()) {
      RequestMappingInfo info = entry.getKey();
      for (String pattern : info.getPatternValues()) {
        if (!pattern.startsWith("/api/v1/portal/") || pattern.startsWith("/api/v1/portal/auth/")) {
          continue;
        }
        String path = pattern.replaceAll("\\{[A-Za-z]+\\}", UUID.randomUUID().toString());
        for (var method : info.getMethodsCondition().getMethods()) {
          // Staff token on the shop host: wrong audience.
          MvcResult onShopHost =
              mvc.perform(
                      on(w.tenant().shopHost(), request(HttpMethod.valueOf(method.name()), path))
                          .header("Authorization", w.owner().session().bearer())
                          .header("Idempotency-Key", key())
                          .contentType(MediaType.APPLICATION_JSON)
                          .content("{}"))
                  .andReturn();
          assertThat(onShopHost.getResponse().getStatus())
              .as(method + " " + path + " on the shop host")
              .isEqualTo(401);
          // Staff host: the portal paths do not exist there.
          MvcResult onStaffHost =
              mvc.perform(
                      w.owner()
                          .as(request(HttpMethod.valueOf(method.name()), path))
                          .header("Idempotency-Key", key())
                          .contentType(MediaType.APPLICATION_JSON)
                          .content("{}"))
                  .andReturn();
          assertThat(onStaffHost.getResponse().getStatus())
              .as(method + " " + path + " on the staff host")
              .isEqualTo(404);
          checked.add(method + " " + pattern);
        }
      }
    }
    assertThat(checked).as("portal endpoints exercised").hasSizeGreaterThanOrEqualTo(15);
    // Without a token the portal is closed too.
    mvc.perform(on(w.tenant().shopHost(), get("/api/v1/portal/catalogue")))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void anotherTenantsRetailerFindsNothing() throws Exception {
    World x = world();
    World y = world();
    JsonNode order = checkout(y.a(), fillCart(y, y.a(), 1));
    String orderId = order.get("id").asString();
    // X's token on Y's host is refused; X's retailer on X's host does not find Y's order.
    mvc.perform(
            on(y.tenant().shopHost(), get("/api/v1/portal/orders"))
                .header("Authorization", x.a().session().bearer()))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("TENANT_MISMATCH"));
    mvc.perform(x.a().as(get("/api/v1/portal/orders/" + orderId))).andExpect(status().isNotFound());
    mvc.perform(x.a().as(post("/api/v1/portal/orders/" + orderId + "/reorder")))
        .andExpect(status().isNotFound());
    mvc.perform(x.a().as(post("/api/v1/portal/orders/" + orderId + "/cancel")))
        .andExpect(status().isNotFound());
  }

  @Test
  void everyPortalTableIsTenantIsolatedByTheDatabase() throws Exception {
    World x = world();
    World y = world();
    fillCart(x, x.a(), 2);
    fillCart(y, y.a(), 3);
    checkout(y.b(), fillCart(y, y.b(), 1));
    var app = new SingleConnectionDataSource(url(), "app", "app-test", true);
    try {
      JdbcClient db = JdbcClient.create(app);
      for (String table : new String[] {"carts", "cart_items", "orders", "payments", "returns"}) {
        assertThat(db.sql("SELECT count(*) FROM core." + table).query(Long.class).single())
            .as(table + " without a tenant context")
            .isZero();
      }
      db.sql("SELECT set_config('app.tenant_id', :t, false)")
          .param("t", x.tenant().id().toString())
          .query(String.class)
          .single();
      assertThat(db.sql("SELECT count(*) FROM core.carts").query(Long.class).single()).isEqualTo(1);
      assertThat(db.sql("SELECT count(*) FROM core.cart_items").query(Long.class).single())
          .isEqualTo(1);
      assertThat(
              db.sql("SELECT count(*) FROM core.carts WHERE tenant_id = :y")
                  .param("y", y.tenant().id())
                  .query(Long.class)
                  .single())
          .isZero();
      assertThat(db.sql("SELECT count(*) FROM core.orders").query(Long.class).single()).isZero();
      assertThat(
              db.sql("UPDATE core.carts SET version = 99 WHERE tenant_id = :y")
                  .param("y", y.tenant().id())
                  .update())
          .isZero();
    } finally {
      app.destroy();
    }
    // One active cart per retailer user is a database rule.
    org.assertj.core.api.Assertions.assertThatThrownBy(() ->
            fixtures
                .superuser()
                .sql(
                    "INSERT INTO core.carts (id, tenant_id, retailer_id, user_id, warehouse_id)"
                        + " SELECT :id, tenant_id, retailer_id, user_id, warehouse_id FROM core.carts"
                        + " WHERE tenant_id = :t LIMIT 1")
                .param("id", Ids.newId())
                .param("t", x.tenant().id())
                .update())
        .hasMessageContaining("uq_carts_one_active");
  }

  private void notify(World w, UUID user, String marker) {
    fixtures
        .superuser()
        .sql(
            "INSERT INTO core.notifications (id, tenant_id, recipient_user_id, channel, template_key, payload)"
                + " VALUES (:id, :t, :u, 'IN_APP', 'PORTAL_TEST', CAST(:p AS jsonb))")
        .param("id", Ids.newId())
        .param("t", w.tenant().id())
        .param("u", user)
        .param("p", "{\"marker\":\"" + marker + "\",\"user\":\"" + user + "\"}")
        .update();
  }
}
