package com.distributor.platform.portal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.time.Instant;
import java.util.UUID;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;

/**
 * A tenant with stock (10 cases of 24 pieces, 90,000 minor per case), one route, two retailers that
 * each have a portal login, and the warehouse team, for the portal tests.
 */
abstract class PortalWorld extends IntegrationTest {

  /** A signed-in retailer user on the shop host. */
  protected record Shop(Fixtures.Tenant tenant, Session session, String retailerId, UUID userId) {
    MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder request) {
      return on(tenant.shopHost(), request).header("Authorization", session.bearer());
    }

    MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder request, String json) {
      return withJson(as(request), json);
    }
  }

  protected record Person(Staff staff, String id) {}

  protected record World(
      Staff owner,
      Fixtures.Tenant tenant,
      String warehouse,
      String product,
      String unit,
      String category,
      String route,
      Shop a,
      Shop b,
      Person picker,
      Person manager,
      Person driver,
      Person accountant) {}

  protected static String key() {
    return UUID.randomUUID().toString();
  }

  protected String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  protected Person person(Staff owner, String name, String warehouse, String... roles)
      throws Exception {
    String email = name + "@" + owner.tenant().slug() + ".test";
    UUID id = fixtures.staff(owner.tenant(), email, "staff password 12345", roles);
    Staff staff =
        new Staff(owner.tenant(), login(owner.tenant().staffHost(), email, "staff password 12345"));
    if (warehouse != null) {
      mvc.perform(
              owner.as(
                  put("/api/v1/users/" + id + "/warehouses"),
                  "{\"warehouseIds\":[\"" + warehouse + "\"]}"))
          .andExpect(status().isOk());
    }
    return new Person(staff, id.toString());
  }

  /** Phone + SMS code login on the shop host. */
  protected Shop shop(Fixtures.Tenant tenant, String retailerId) throws Exception {
    String phone = Fixtures.uniquePhone();
    Fixtures.Retailer user = fixtures.retailerUser(tenant, UUID.fromString(retailerId), phone);
    String challenge =
        body(mvc.perform(
                    withJson(
                        on(tenant.shopHost(), post("/api/v1/portal/auth/otp/request")),
                        "{\"phone\":\"" + phone + "\"}"))
                .andExpect(status().isAccepted())
                .andReturn())
            .get("challengeId")
            .asString();
    MvcResult verified =
        mvc.perform(
                withJson(
                    on(tenant.shopHost(), post("/api/v1/portal/auth/otp/verify")),
                    "{\"challengeId\":\""
                        + challenge
                        + "\",\"code\":\""
                        + sms.lastCode(phone)
                        + "\"}"))
            .andExpect(status().isOk())
            .andReturn();
    return new Shop(tenant, session(verified), retailerId, user.userId());
  }

  protected World world() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    create(
        owner,
        "/api/v1/tax-rates",
        "{\"categoryCode\":\"STD\",\"name\":\"Standard\",\"rateBps\":1500}");
    String warehouse =
        create(
            owner,
            "/api/v1/warehouses",
            "{\"code\":\"MAIN\",\"name\":\"Main\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}");
    String category = create(owner, "/api/v1/categories", "{\"code\":\"C\",\"name\":\"Cat\"}");
    String product =
        create(
            owner,
            "/api/v1/products",
            "{\"sku\":\"P-1\",\"name\":\"Prod\",\"barcode\":\"8901234567890\",\"categoryId\":\""
                + category
                + "\",\"baseUnit\":\"PC\",\"taxCategory\":\"STD\"}");
    String unit =
        create(
            owner,
            "/api/v1/products/" + product + "/units",
            "{\"unitName\":\"CASE\",\"factorToBase\":24}");
    String list = create(owner, "/api/v1/price-lists", "{\"code\":\"RETAIL\",\"name\":\"Retail\"}");
    mvc.perform(
            owner.as(
                put("/api/v1/price-lists/" + list + "/items"),
                "{\"items\":[{\"productId\":\""
                    + product
                    + "\",\"unitId\":\""
                    + unit
                    + "\",\"priceMinor\":90000}]}"))
        .andExpect(status().isOk());
    String route =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-1\",\"name\":\"One\",\"warehouseId\":\"" + warehouse + "\"}");
    String retailerA = retailer(owner, "S-A", route);
    String retailerB = retailer(owner, "S-B", route);
    mvc.perform(
            owner.as(
                post("/api/v1/stock/receipts").header("Idempotency-Key", "stock-in"),
                "{\"warehouseId\":\""
                    + warehouse
                    + "\",\"lines\":[{\"productId\":\""
                    + product
                    + "\",\"unitId\":\""
                    + unit
                    + "\",\"quantity\":10}]}"))
        .andExpect(status().isCreated());
    return new World(
        owner,
        owner.tenant(),
        warehouse,
        product,
        unit,
        category,
        route,
        shop(owner.tenant(), retailerA),
        shop(owner.tenant(), retailerB),
        person(owner, "picker", warehouse, "WAREHOUSE_STAFF"),
        person(owner, "manager", warehouse, "WAREHOUSE_MANAGER"),
        person(owner, "driver", warehouse, "DELIVERY_STAFF"),
        person(owner, "accountant", null, "ACCOUNTANT"));
  }

  protected String retailer(Staff owner, String code, String route) throws Exception {
    return create(
        owner,
        "/api/v1/retailers",
        "{\"code\":\""
            + code
            + "\",\"name\":\"Shop "
            + code
            + "\",\"countryCode\":\"BD\",\"routeId\":\""
            + route
            + "\"}");
  }

  protected String cartBody(World w, int cases) {
    return "{\"items\":[{\"productId\":\""
        + w.product()
        + "\",\"unitId\":\""
        + w.unit()
        + "\",\"quantity\":"
        + cases
        + "}]}";
  }

  /** Puts that many cases in the shop's cart; returns the new cart version. */
  protected long fillCart(World w, Shop shop, int cases) throws Exception {
    long version =
        body(mvc.perform(shop.as(get("/api/v1/portal/cart"))).andReturn()).get("version").asLong();
    MvcResult result =
        mvc.perform(
                shop.as(
                    put("/api/v1/portal/cart").header("If-Match", "\"" + version + "\""),
                    cartBody(w, cases)))
            .andReturn();
    assertThat(result.getResponse().getStatus())
        .as(result.getResponse().getContentAsString())
        .isEqualTo(200);
    return body(result).get("version").asLong();
  }

  /** Checks out the cart; returns the placed (portal view of the) order. */
  protected JsonNode checkout(Shop shop, long cartVersion) throws Exception {
    MvcResult result =
        mvc.perform(
                shop.as(
                    post("/api/v1/portal/orders").header("Idempotency-Key", key()),
                    "{\"cartVersion\":" + cartVersion + "}"))
            .andReturn();
    assertThat(result.getResponse().getStatus())
        .as(result.getResponse().getContentAsString())
        .isEqualTo(201);
    return body(result);
  }

  /** Walks an ACCEPTED order through picking, a trip and a full delivery. */
  protected void deliver(World w, String orderId) throws Exception {
    JsonNode tasks =
        body(mvc.perform(w.manager().staff().as(get("/api/v1/pick-tasks"))).andReturn())
            .get("items");
    String taskId = null;
    for (JsonNode item : tasks) {
      if (item.get("orderId").asString().equals(orderId)) {
        taskId = item.get("id").asString();
      }
    }
    assertThat(taskId).as("pick task of " + orderId).isNotNull();
    Staff picker = w.picker().staff();
    mvc.perform(picker.as(post("/api/v1/pick-tasks/" + taskId + "/start")))
        .andExpect(status().isOk());
    for (JsonNode line :
        body(mvc.perform(picker.as(get("/api/v1/pick-tasks/" + taskId))).andReturn())
            .get("lines")) {
      mvc.perform(
              picker.as(
                  post(
                      "/api/v1/pick-tasks/"
                          + taskId
                          + "/lines/"
                          + line.get("id").asString()
                          + "/pick"),
                  "{\"quantityPickedBase\":" + line.get("quantityToPickBase").asLong() + "}"))
          .andExpect(status().isOk());
    }
    mvc.perform(picker.as(post("/api/v1/pick-tasks/" + taskId + "/complete")))
        .andExpect(status().isOk());
    MvcResult planned =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(
                        post("/api/v1/delivery-trips").header("Idempotency-Key", key()),
                        "{\"routeId\":\""
                            + w.route()
                            + "\",\"driverId\":\""
                            + w.driver().id()
                            + "\",\"tripDate\":\"2026-12-23\",\"vehicleNote\":\"Van 1\",\"orderIds\":[\""
                            + orderId
                            + "\"]}"))
            .andReturn();
    assertThat(planned.getResponse().getStatus())
        .as(planned.getResponse().getContentAsString())
        .isEqualTo(201);
    String tripId = body(planned).get("id").asString();
    mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + tripId + "/dispatch")))
        .andExpect(status().isOk());
    JsonNode trip =
        body(
            mvc.perform(w.driver().staff().as(get("/api/v1/delivery-trips/" + tripId)))
                .andReturn());
    String deliveryId = trip.get("deliveries").get(0).get("id").asString();
    JsonNode delivery =
        body(
            mvc.perform(w.driver().staff().as(get("/api/v1/deliveries/" + deliveryId)))
                .andReturn());
    StringBuilder lines = new StringBuilder();
    for (JsonNode line : delivery.get("lines")) {
      if (lines.length() > 0) {
        lines.append(',');
      }
      lines
          .append("{\"orderLineId\":\"")
          .append(line.get("orderLineId").asString())
          .append("\",\"deliveredBase\":")
          .append(line.get("dispatchedBase").asLong())
          .append('}');
    }
    MvcResult confirmed =
        mvc.perform(
                w.driver()
                    .staff()
                    .as(
                        post("/api/v1/deliveries/" + deliveryId + "/confirm")
                            .header("Idempotency-Key", key()),
                        "{\"occurredAt\":\""
                            + Instant.now().minusSeconds(60)
                            + "\",\"lines\":["
                            + lines
                            + "]}"))
            .andReturn();
    assertThat(confirmed.getResponse().getStatus())
        .as(confirmed.getResponse().getContentAsString())
        .isEqualTo(200);
  }
}
