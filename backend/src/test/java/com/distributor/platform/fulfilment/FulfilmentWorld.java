package com.distributor.platform.fulfilment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.reconciliation.application.ReconciliationJob;
import com.distributor.platform.support.IntegrationTest;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** A tenant with stock, a route, a retailer and a warehouse team, for the fulfilment tests. */
abstract class FulfilmentWorld extends IntegrationTest {

  @Autowired protected ReconciliationJob job;
  @Autowired protected TenantJobRunner runner;

  protected record World(
      Staff owner,
      String warehouse,
      String product,
      String unit,
      String retailer,
      String route,
      Person picker,
      Person manager,
      Person driver) {}

  protected record Person(Staff staff, String id) {}

  protected String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  protected Person person(Staff owner, String name, String warehouse, String... roles)
      throws Exception {
    UUID id =
        fixtures.staff(
            owner.tenant(),
            name + "@" + owner.tenant().slug() + ".test",
            "staff password 12345",
            roles);
    Staff staff =
        new Staff(
            owner.tenant(),
            login(
                owner.tenant().staffHost(),
                name + "@" + owner.tenant().slug() + ".test",
                "staff password 12345"));
    if (warehouse != null) {
      mvc.perform(
              owner.as(
                  put("/api/v1/users/" + id + "/warehouses"),
                  "{\"warehouseIds\":[\"" + warehouse + "\"]}"))
          .andExpect(status().isOk());
    }
    return new Person(staff, id.toString());
  }

  /** 10 cases (24 pieces each) in stock, one route and retailer, and the warehouse team. */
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
            "{\"sku\":\"P-1\",\"name\":\"Prod\",\"categoryId\":\""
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
    String retailer = retailer(owner, "S-1", route);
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
        warehouse,
        product,
        unit,
        retailer,
        route,
        person(owner, "picker", warehouse, "WAREHOUSE_STAFF"),
        person(owner, "manager", warehouse, "WAREHOUSE_MANAGER"),
        person(owner, "driver", warehouse, "DELIVERY_STAFF"));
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

  /** A submitted order of that many cases; it is ACCEPTED and reserved with a pick task. */
  protected String accepted(World w, String retailer, int cases) throws Exception {
    MvcResult result =
        mvc.perform(
                w.owner()
                    .as(
                        post("/api/v1/orders")
                            .header("Idempotency-Key", UUID.randomUUID().toString()),
                        "{\"retailerId\":\""
                            + retailer
                            + "\",\"lines\":[{\"productId\":\""
                            + w.product()
                            + "\",\"unitId\":\""
                            + w.unit()
                            + "\",\"quantity\":"
                            + cases
                            + "}],\"submit\":true}"))
            .andReturn();
    assertThat(result.getResponse().getStatus())
        .as(result.getResponse().getContentAsString())
        .isEqualTo(201);
    assertThat(body(result).get("status").asString()).isEqualTo("ACCEPTED");
    return body(result).get("id").asString();
  }

  protected JsonNode taskOf(World w, String orderId) throws Exception {
    JsonNode items =
        body(mvc.perform(w.manager().staff().as(get("/api/v1/pick-tasks"))).andReturn())
            .get("items");
    for (JsonNode item : items) {
      if (item.get("orderId").asString().equals(orderId)) {
        return item;
      }
    }
    throw new AssertionError("no pick task for order " + orderId);
  }

  protected JsonNode task(Staff who, String id) throws Exception {
    return body(mvc.perform(who.as(get("/api/v1/pick-tasks/" + id))).andReturn());
  }

  protected String orderStatus(World w, String orderId) throws Exception {
    return body(mvc.perform(w.owner().as(get("/api/v1/orders/" + orderId))).andReturn())
        .get("status")
        .asString();
  }

  protected JsonNode balance(World w) throws Exception {
    return body(mvc.perform(w.owner().as(get("/api/v1/stock/balances"))).andReturn())
        .get("items")
        .get(0);
  }

  protected int reconcile(World w) {
    AtomicInteger opened = new AtomicInteger();
    runner.runForTenant(
        "fulfilment-test", w.owner().tenant().id(), tenant -> opened.set(job.reconcileTenant()));
    return opened.get();
  }

  /** Picks everything in full and completes the task as the picker. */
  protected void packInFull(World w, String orderId) throws Exception {
    String taskId = taskOf(w, orderId).get("id").asString();
    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/start")))
        .andExpect(status().isOk());
    for (JsonNode line : task(w.picker().staff(), taskId).get("lines")) {
      mvc.perform(
              w.picker()
                  .staff()
                  .as(
                      post(
                          "/api/v1/pick-tasks/"
                              + taskId
                              + "/lines/"
                              + line.get("id").asString()
                              + "/pick"),
                      "{\"quantityPickedBase\":" + line.get("quantityToPickBase").asLong() + "}"))
          .andExpect(status().isOk());
    }
    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/complete")))
        .andExpect(status().isOk());
  }

  protected MvcResult plan(World w, String routeId, String... orders) throws Exception {
    return mvc.perform(
            w.manager()
                .staff()
                .as(
                    post("/api/v1/delivery-trips")
                        .header("Idempotency-Key", UUID.randomUUID().toString()),
                    "{\"routeId\":\""
                        + routeId
                        + "\",\"driverId\":\""
                        + w.driver().id()
                        + "\",\"tripDate\":\"2026-12-23\",\"vehicleNote\":\"Van 1\",\"orderIds\":[\""
                        + String.join("\",\"", orders)
                        + "\"]}"))
        .andReturn();
  }
}
