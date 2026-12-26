package com.distributor.platform.fulfilment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.reconciliation.application.ReconciliationJob;
import com.distributor.platform.support.IntegrationTest;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** BE-5.01 to BE-5.03: pick tasks, packing, cancellation after picking, trips and dispatch. */
class FulfilmentIntegrationTest extends IntegrationTest {

  @Autowired private ReconciliationJob job;
  @Autowired private TenantJobRunner runner;

  private record World(
      Staff owner,
      String warehouse,
      String product,
      String unit,
      String retailer,
      String route,
      Person picker,
      Person manager,
      Person driver) {}

  private record Person(Staff staff, String id) {}

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  private Person person(Staff owner, String name, String warehouse, String... roles)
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
  private World world() throws Exception {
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

  private String retailer(Staff owner, String code, String route) throws Exception {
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
  private String accepted(World w, String retailer, int cases) throws Exception {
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

  private JsonNode taskOf(World w, String orderId) throws Exception {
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

  private JsonNode task(Staff who, String id) throws Exception {
    return body(mvc.perform(who.as(get("/api/v1/pick-tasks/" + id))).andReturn());
  }

  private String orderStatus(World w, String orderId) throws Exception {
    return body(mvc.perform(w.owner().as(get("/api/v1/orders/" + orderId))).andReturn())
        .get("status")
        .asString();
  }

  private JsonNode balance(World w) throws Exception {
    return body(mvc.perform(w.owner().as(get("/api/v1/stock/balances"))).andReturn())
        .get("items")
        .get(0);
  }

  private int reconcile(World w) {
    AtomicInteger opened = new AtomicInteger();
    runner.runForTenant(
        "fulfilment-test", w.owner().tenant().id(), tenant -> opened.set(job.reconcileTenant()));
    return opened.get();
  }

  /** Picks everything in full and completes the task as the picker. */
  private void packInFull(World w, String orderId) throws Exception {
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

  private MvcResult plan(World w, String routeId, String... orders) throws Exception {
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

  @Test
  void shortPickedOrderIsPackedPlannedAndDispatched() throws Exception {
    World w = world();
    String order = accepted(w, w.retailer(), 2);
    JsonNode summary = taskOf(w, order);
    String taskId = summary.get("id").asString();
    assertThat(summary.get("status").asString()).isEqualTo("PENDING");
    assertThat(summary.get("lineCount").asInt()).isEqualTo(1);
    JsonNode line = task(w.manager().staff(), taskId).get("lines").get(0);
    String lineId = line.get("id").asString();
    assertThat(line.get("quantityToPickBase").asLong()).isEqualTo(48);

    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/start")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("IN_PROGRESS"))
        .andExpect(jsonPath("$.assigneeId").value(w.picker().id()));
    assertThat(orderStatus(w, order)).isEqualTo("PICKING");
    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/start")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("PICK_TASK_INVALID_TRANSITION"));

    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/complete")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("PICK_LINES_INCOMPLETE"));
    String pick = "/api/v1/pick-tasks/" + taskId + "/lines/" + lineId + "/pick";
    mvc.perform(w.picker().staff().as(post(pick), "{\"quantityPickedBase\":49}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("PICK_QUANTITY_EXCEEDS_REQUIRED"));
    mvc.perform(w.picker().staff().as(post(pick), "{\"quantityPickedBase\":40}"))
        .andExpect(status().isBadRequest());
    mvc.perform(
            w.picker()
                .staff()
                .as(
                    post(pick),
                    "{\"quantityPickedBase\":40,\"shortReason\":\"OUT_OF_STOCK\",\"note\":\"Shelf empty\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.quantityPickedBase").value(40))
        .andExpect(jsonPath("$.shortReason").value("OUT_OF_STOCK"));

    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/complete")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("COMPLETED"))
        .andExpect(jsonPath("$.shortPicks.length()").value(1))
        .andExpect(jsonPath("$.shortPicks[0].quantityBase").value(8));
    assertThat(orderStatus(w, order)).isEqualTo("PACKED");
    // Eight pieces went back to available; the books agree.
    assertThat(balance(w).get("onHandBase").asLong()).isEqualTo(240);
    assertThat(balance(w).get("reservedBase").asLong()).isEqualTo(40);
    assertThat(reconcile(w)).isZero();
    long discrepancies =
        fixtures
            .superuser()
            .sql(
                "SELECT count(*) FROM core.discrepancies WHERE tenant_id = :t AND discrepancy_type = 'SHORT_PICK'"
                    + " AND qty_base = 8")
            .param("t", w.owner().tenant().id())
            .query(Long.class)
            .single();
    assertThat(discrepancies).isEqualTo(1);
    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/complete")))
        .andExpect(status().isConflict());

    MvcResult planned = plan(w, w.route(), order);
    assertThat(planned.getResponse().getStatus())
        .as(planned.getResponse().getContentAsString())
        .isEqualTo(201);
    JsonNode trip = body(planned);
    String tripId = trip.get("id").asString();
    assertThat(trip.get("tripNo").asString()).isEqualTo("TR-000001");
    assertThat(trip.get("status").asString()).isEqualTo("PLANNED");
    assertThat(trip.get("deliveries").get(0).get("lines").get(0).get("quantityBase").asLong())
        .isEqualTo(40);

    MvcResult dispatched =
        mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + tripId + "/dispatch")))
            .andReturn();
    assertThat(dispatched.getResponse().getStatus())
        .as(dispatched.getResponse().getContentAsString())
        .isEqualTo(200);
    assertThat(body(dispatched).get("status").asString()).isEqualTo("DISPATCHED");
    assertThat(orderStatus(w, order)).isEqualTo("DISPATCHED");
    assertThat(balance(w).get("onHandBase").asLong()).isEqualTo(200);
    assertThat(balance(w).get("reservedBase").asLong()).isZero();
    assertThat(reconcile(w)).isZero();
    mvc.perform(w.owner().as(get("/api/v1/stock/movements?type=DISPATCH")))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].quantityBase").value(40))
        .andExpect(jsonPath("$.items[0].refType").value("TRIP"));
    mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + tripId + "/dispatch")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("TRIP_INVALID_TRANSITION"));

    // The driver sees their own trip and nothing else.
    mvc.perform(w.driver().staff().as(get("/api/v1/delivery-trips?driverId=me")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(w.driver().staff().as(get("/api/v1/delivery-trips/" + tripId)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deliveries[0].retailer.name").value("Shop S-1"));
    mvc.perform(w.driver().staff().as(post("/api/v1/delivery-trips/" + tripId + "/cancel")))
        .andExpect(status().isForbidden());
  }

  @Test
  void cancellingAfterPickingReleasesWhatIsStillReservedAndRecordsPutAway() throws Exception {
    World w = world();
    String packed = accepted(w, w.retailer(), 3);
    packInFull(w, packed);
    assertThat(orderStatus(w, packed)).isEqualTo("PACKED");
    assertThat(balance(w).get("reservedBase").asLong()).isEqualTo(72);

    // Only the Warehouse manager (or Owner) may cancel once picking has started.
    mvc.perform(
            w.picker()
                .staff()
                .as(post("/api/v1/orders/" + packed + "/cancel"), "{\"reason\":\"No\"}"))
        .andExpect(status().isForbidden());
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    post("/api/v1/orders/" + packed + "/cancel"),
                    "{\"reason\":\"Retailer closed\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("CANCELLED"));
    assertThat(balance(w).get("reservedBase").asLong()).isZero();
    assertThat(reconcile(w)).isZero();
    JsonNode cancelled =
        body(
            mvc.perform(w.manager().staff().as(get("/api/v1/pick-tasks?status=CANCELLED")))
                .andReturn());
    assertThat(cancelled.get("items").size()).isEqualTo(1);
    assertThat(cancelled.get("items").get(0).get("putAwayAt").isNull()).isFalse();

    // A short-picked order cancelled from PACKED only gives back what is still held.
    String shortOrder = accepted(w, w.retailer(), 2);
    String taskId = taskOf(w, shortOrder).get("id").asString();
    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/start")))
        .andExpect(status().isOk());
    String lineId = task(w.picker().staff(), taskId).get("lines").get(0).get("id").asString();
    mvc.perform(
            w.picker()
                .staff()
                .as(
                    post("/api/v1/pick-tasks/" + taskId + "/lines/" + lineId + "/pick"),
                    "{\"quantityPickedBase\":30,\"shortReason\":\"DAMAGED\"}"))
        .andExpect(status().isOk());
    mvc.perform(w.picker().staff().as(post("/api/v1/pick-tasks/" + taskId + "/complete")))
        .andExpect(status().isOk());
    assertThat(balance(w).get("reservedBase").asLong()).isEqualTo(30);
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    post("/api/v1/orders/" + shortOrder + "/cancel"),
                    "{\"reason\":\"Changed mind\"}"))
        .andExpect(status().isOk());
    assertThat(balance(w).get("reservedBase").asLong()).isZero();
    assertThat(balance(w).get("onHandBase").asLong()).isEqualTo(240);
    assertThat(reconcile(w)).isZero();

    // A task nobody started is simply cancelled with its order; nothing was picked, so no put-away.
    String untouched = accepted(w, w.retailer(), 1);
    mvc.perform(
            w.owner().as(post("/api/v1/orders/" + untouched + "/cancel"), "{\"reason\":\"Oops\"}"))
        .andExpect(status().isOk());
    JsonNode second = taskOf(w, untouched);
    assertThat(second.get("status").asString()).isEqualTo("CANCELLED");
    assertThat(second.get("putAwayAt").isNull()).isTrue();
  }

  @Test
  void tripRulesKeepUnpackedWrongRouteAndDoublePlannedOrdersOff() throws Exception {
    World w = world();
    String secondRoute =
        create(
            w.owner(),
            "/api/v1/routes",
            "{\"code\":\"R-2\",\"name\":\"Two\",\"warehouseId\":\"" + w.warehouse() + "\"}");
    String otherRetailer = retailer(w.owner(), "S-2", secondRoute);
    String packed = accepted(w, w.retailer(), 1);
    packInFull(w, packed);
    String waiting = accepted(w, w.retailer(), 4);
    String otherRoute = accepted(w, otherRetailer, 1);
    packInFull(w, otherRoute);

    mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips"), "{}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REQUIRED"));
    MvcResult notPacked = plan(w, w.route(), packed, waiting);
    assertThat(notPacked.getResponse().getStatus()).isEqualTo(409);
    assertThat(body(notPacked).get("code").asString()).isEqualTo("TRIP_ORDER_NOT_PACKED");
    assertThat(body(notPacked).get("data").get("orderIds").get(0).asString()).isEqualTo(waiting);
    MvcResult wrongRoute = plan(w, w.route(), packed, otherRoute);
    assertThat(wrongRoute.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(wrongRoute).get("code").asString()).isEqualTo("TRIP_ORDER_ROUTE_MISMATCH");

    MvcResult first = plan(w, w.route(), packed);
    assertThat(first.getResponse().getStatus()).isEqualTo(201);
    String tripId = body(first).get("id").asString();
    MvcResult twice = plan(w, w.route(), packed);
    assertThat(twice.getResponse().getStatus()).isEqualTo(409);
    assertThat(body(twice).get("code").asString()).isEqualTo("TRIP_ORDER_ALREADY_PLANNED");

    // Edit while planned: driver and vehicle need If-Match.
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    patch("/api/v1/delivery-trips/" + tripId)
                        .header("If-Match", "\"0\"")
                        .contentType("application/merge-patch+json")
                        .content("{\"vehicleNote\":\"Van 2\"}")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.vehicleNote").value("Van 2"));
    mvc.perform(
            w.manager()
                .staff()
                .as(put("/api/v1/delivery-trips/" + tripId + "/orders"), "{\"orderIds\":[]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deliveries.length()").value(0));
    mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + tripId + "/dispatch")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("TRIP_EMPTY"));
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    put("/api/v1/delivery-trips/" + tripId + "/orders"),
                    "{\"orderIds\":[\"" + packed + "\"]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deliveries.length()").value(1));

    // Cancelling the order under a planned trip makes the dispatch fail whole, with nothing moved.
    mvc.perform(
            w.manager()
                .staff()
                .as(post("/api/v1/orders/" + packed + "/cancel"), "{\"reason\":\"Gone\"}"))
        .andExpect(status().isOk());
    mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + tripId + "/dispatch")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("TRIP_ORDER_NOT_PACKED"))
        .andExpect(jsonPath("$.data.orderIds[0]").value(packed));
    assertThat(balance(w).get("onHandBase").asLong()).isEqualTo(240);

    mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + tripId + "/cancel")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("CANCELLED"));
    mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + tripId + "/cancel")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("TRIP_INVALID_TRANSITION"));
    // The freed order can be planned again on a fresh trip.
    MvcResult again = plan(w, secondRoute, otherRoute);
    assertThat(again.getResponse().getStatus())
        .as(again.getResponse().getContentAsString())
        .isEqualTo(201);
    assertThat(reconcile(w)).isZero();
  }

  @Test
  void warehouseStaffSeeOnlyTheirWarehousesAndTheirOwnOrUnassignedTasks() throws Exception {
    World w = world();
    Person outsider = person(w.owner(), "outsider", null, "WAREHOUSE_STAFF");
    Person colleague = person(w.owner(), "colleague", w.warehouse(), "WAREHOUSE_STAFF");
    String order = accepted(w, w.retailer(), 1);
    String taskId = taskOf(w, order).get("id").asString();

    mvc.perform(outsider.staff().as(get("/api/v1/pick-tasks")))
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(outsider.staff().as(get("/api/v1/pick-tasks/" + taskId)))
        .andExpect(status().isNotFound());
    mvc.perform(colleague.staff().as(get("/api/v1/pick-tasks")))
        .andExpect(jsonPath("$.items.length()").value(1));

    // Staff cannot assign; the manager can, and then only the assignee sees and works the task.
    mvc.perform(
            w.picker()
                .staff()
                .as(
                    put("/api/v1/pick-tasks/" + taskId + "/assignee"),
                    "{\"userId\":\"" + w.picker().id() + "\"}"))
        .andExpect(status().isForbidden());
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    put("/api/v1/pick-tasks/" + taskId + "/assignee"),
                    "{\"userId\":\"" + outsider.id() + "\"}"))
        .andExpect(status().isBadRequest());
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    put("/api/v1/pick-tasks/" + taskId + "/assignee"),
                    "{\"userId\":\"" + w.picker().id() + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.assigneeId").value(w.picker().id()));
    mvc.perform(colleague.staff().as(get("/api/v1/pick-tasks/" + taskId)))
        .andExpect(status().isNotFound());
    mvc.perform(w.picker().staff().as(get("/api/v1/pick-tasks?assigneeId=me")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(colleague.staff().as(post("/api/v1/pick-tasks/" + taskId + "/start")))
        .andExpect(status().isNotFound());
  }
}
