package com.distributor.platform.masterdata;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

/** BE-2.01 to BE-2.03 on the real resources: catalogue, warehouses, routes, retailers, pricing. */
class MasterDataIntegrationTest extends IntegrationTest {

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  private String warehouse(Staff who, String code) throws Exception {
    return create(
        who,
        "/api/v1/warehouses",
        "{\"code\":\""
            + code
            + "\",\"name\":\"WH "
            + code
            + "\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}");
  }

  private String category(Staff who, String code, String parent) throws Exception {
    return create(
        who,
        "/api/v1/categories",
        "{\"code\":\""
            + code
            + "\",\"name\":\"Cat "
            + code
            + "\""
            + (parent == null ? "" : ",\"parentId\":\"" + parent + "\"")
            + "}");
  }

  private String product(Staff who, String sku, String categoryId) throws Exception {
    return create(
        who,
        "/api/v1/products",
        "{\"sku\":\""
            + sku
            + "\",\"name\":\"Prod "
            + sku
            + "\",\"categoryId\":\""
            + categoryId
            + "\",\"baseUnit\":\"PC\",\"taxCategory\":\"STD\"}");
  }

  private Staff ownerWithTax() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    create(
        owner,
        "/api/v1/tax-rates",
        "{\"categoryCode\":\"STD\",\"name\":\"Standard\",\"rateBps\":1500}");
    return owner;
  }

  @Test
  void categoriesAreTwoLevelsAndProtectedWhileInUse() throws Exception {
    Staff owner = ownerWithTax();
    String root = category(owner, "FOOD", null);
    String child = category(owner, "RICE", root);
    mvc.perform(
            owner.as(
                post("/api/v1/categories"),
                "{\"code\":\"DEEP\",\"name\":\"Too deep\",\"parentId\":\"" + child + "\"}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("CATEGORY_DEPTH_EXCEEDED"));
    mvc.perform(owner.as(get("/api/v1/categories/" + child)))
        .andExpect(jsonPath("$.level").value(2))
        .andExpect(jsonPath("$.parentId").value(root));

    product(owner, "R1", child);
    mvc.perform(owner.as(post("/api/v1/categories/" + child + "/archive")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("CATEGORY_IN_USE"));
    mvc.perform(owner.as(post("/api/v1/categories/" + root + "/archive")))
        .andExpect(status().isConflict());
  }

  private org.springframework.test.web.servlet.ResultActions moveCategory(
      Staff owner, String id, String version, String parentJson) throws Exception {
    return mvc.perform(
        owner.as(
            patch("/api/v1/categories/" + id)
                .header("If-Match", "\"" + version + "\"")
                .contentType("application/merge-patch+json")
                .content("{\"parentId\":" + parentJson + "}")));
  }

  @Test
  void categoriesCanBeMovedWithinTheTwoLevelRule() throws Exception {
    Staff owner = ownerWithTax();
    String food = category(owner, "FOOD", null);
    String drink = category(owner, "DRINK", null);
    String rice = category(owner, "RICE", food);

    moveCategory(owner, rice, "0", "\"" + drink + "\"")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.parentId").value(drink))
        .andExpect(jsonPath("$.level").value(2));
    // A category with children cannot become a child, and nothing can become its own parent.
    moveCategory(owner, drink, "0", "\"" + food + "\"")
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("CATEGORY_DEPTH_EXCEEDED"));
    moveCategory(owner, food, "0", "\"" + food + "\"").andExpect(status().isUnprocessableContent());
    // Moving under a second-level category is refused.
    moveCategory(owner, food, "0", "\"" + rice + "\"").andExpect(status().isUnprocessableContent());
    moveCategory(owner, rice, "1", "null")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.level").value(1))
        .andExpect(jsonPath("$.parentId").doesNotExist());
    // A top-level category without children can become a child.
    moveCategory(owner, food, "0", "\"" + drink + "\"")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.level").value(2));
  }

  @Test
  void aCreateWithAnIdempotencyKeyIsAppliedOnce() throws Exception {
    Staff owner = ownerWithTax();
    String body = "{\"code\":\"ONCE\",\"name\":\"Once\"}";
    String key = java.util.UUID.randomUUID().toString();
    String first =
        mvc.perform(owner.as(post("/api/v1/categories").header("Idempotency-Key", key), body))
            .andExpect(status().isCreated())
            .andReturn()
            .getResponse()
            .getContentAsString();
    mvc.perform(owner.as(post("/api/v1/categories").header("Idempotency-Key", key), body))
        .andExpect(status().isCreated())
        .andExpect(header().string("Idempotent-Replayed", "true"))
        .andExpect(content().json(first));
    mvc.perform(
            owner.as(
                post("/api/v1/categories").header("Idempotency-Key", key),
                "{\"code\":\"OTHER\",\"name\":\"Other\"}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REUSED"));
  }

  @Test
  void productsHaveBaseUnitAndUnitsFollowTheirRules() throws Exception {
    Staff owner = ownerWithTax();
    String productId = product(owner, "SKU-1", category(owner, "C1", null));
    mvc.perform(owner.as(get("/api/v1/products/" + productId)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.units.length()").value(1))
        .andExpect(jsonPath("$.units[0].isBase").value(true))
        .andExpect(jsonPath("$.units[0].factorToBase").value(1));

    mvc.perform(
            owner.as(
                post("/api/v1/products"),
                "{\"sku\":\"SKU-1\",\"name\":\"Dup\",\"categoryId\":\""
                    + category(owner, "C2", null)
                    + "\",\"baseUnit\":\"PC\",\"taxCategory\":\"STD\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.data.field").value("sku"));
    mvc.perform(
            owner.as(
                post("/api/v1/products"),
                "{\"sku\":\"X\",\"name\":\"No tax\",\"categoryId\":\""
                    + category(owner, "C3", null)
                    + "\",\"baseUnit\":\"PC\",\"taxCategory\":\"NOPE\"}"))
        .andExpect(status().isBadRequest());

    String caseUnit =
        create(
            owner,
            "/api/v1/products/" + productId + "/units",
            "{\"unitName\":\"CASE\",\"factorToBase\":24}");
    mvc.perform(owner.as(get("/api/v1/products/" + productId + "/units")))
        .andExpect(jsonPath("$.items.length()").value(2));
    mvc.perform(
            owner.as(
                post("/api/v1/products/" + productId + "/units"),
                "{\"unitName\":\"CASE\",\"factorToBase\":12}"))
        .andExpect(status().isConflict());

    // A price on the unit makes it "in use".
    String list = create(owner, "/api/v1/price-lists", "{\"code\":\"RETAIL\",\"name\":\"Retail\"}");
    mvc.perform(
            owner.as(
                put("/api/v1/price-lists/" + list + "/items"),
                "{\"items\":[{\"productId\":\""
                    + productId
                    + "\",\"unitId\":\""
                    + caseUnit
                    + "\",\"priceMinor\":90000}]}"))
        .andExpect(status().isOk());
    mvc.perform(owner.as(delete("/api/v1/products/" + productId + "/units/" + caseUnit)))
        .andExpect(status().is4xxClientError());
    mvc.perform(owner.as(post("/api/v1/products/" + productId + "/units/" + caseUnit + "/archive")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("UNIT_IN_USE"));
  }

  @Test
  void warehousesRoutesAndAssignments() throws Exception {
    Staff owner = ownerWithTax();
    String wh = warehouse(owner, "MAIN");
    mvc.perform(
            owner.as(
                post("/api/v1/warehouses"),
                "{\"code\":\"BAD\",\"name\":\"Bad zone\",\"countryCode\":\"BD\",\"timeZone\":\"Mars/Base\"}"))
        .andExpect(status().isBadRequest());
    String route =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"DHK-1\",\"name\":\"Dhaka 1\",\"warehouseId\":\""
                + wh
                + "\",\"visitWeekdays\":[1,3,5]}");
    mvc.perform(owner.as(get("/api/v1/routes/" + route)))
        .andExpect(jsonPath("$.visitWeekdays.length()").value(3));
    mvc.perform(owner.as(get("/api/v1/routes").param("visitDay", "3")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(owner.as(get("/api/v1/routes").param("visitDay", "2")))
        .andExpect(jsonPath("$.items.length()").value(0));

    Fixtures.Tenant tenant = owner.tenant();
    staff(tenant, "rep", "SALES_REP");
    String repId =
        fixtures
            .superuser()
            .sql("SELECT id FROM core.users WHERE email = :e")
            .param("e", "rep@" + tenant.slug() + ".test")
            .query(String.class)
            .single();
    mvc.perform(
            owner.as(
                put("/api/v1/routes/" + route + "/assignments"),
                "{\"userIds\":[\"" + repId + "\"]}"))
        .andExpect(status().isOk());
    mvc.perform(owner.as(get("/api/v1/routes").param("assigneeId", repId)))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(owner.as(get("/api/v1/routes/" + route + "/assignments")))
        .andExpect(status().isOk());

    // An owner is not a sales rep: refused.
    String ownerId =
        fixtures
            .superuser()
            .sql("SELECT id FROM core.users WHERE email = :e")
            .param("e", "owner@" + tenant.slug() + ".test")
            .query(String.class)
            .single();
    mvc.perform(
            owner.as(
                put("/api/v1/routes/" + route + "/assignments"),
                "{\"userIds\":[\"" + ownerId + "\"]}"))
        .andExpect(status().is4xxClientError());

    // Archiving the warehouse is refused while a route still uses it? Only stock blocks it; the
    // route stays, so archive works and the route keeps its warehouse id.
    mvc.perform(owner.as(post("/api/v1/warehouses/" + wh + "/archive"))).andExpect(status().isOk());
    mvc.perform(owner.as(post("/api/v1/warehouses/" + wh + "/restore"))).andExpect(status().isOk());
  }

  @Test
  void retailersScopeCreditAndPhones() throws Exception {
    Staff owner = ownerWithTax();
    Fixtures.Tenant tenant = owner.tenant();
    String wh = warehouse(owner, "MAIN");
    String mine =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-A\",\"name\":\"A\",\"warehouseId\":\"" + wh + "\"}");
    String other =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-B\",\"name\":\"B\",\"warehouseId\":\"" + wh + "\"}");
    Staff rep = staff(tenant, "rep", "SALES_REP");
    String repId =
        fixtures
            .superuser()
            .sql("SELECT id FROM core.users WHERE email = :e")
            .param("e", "rep@" + tenant.slug() + ".test")
            .query(String.class)
            .single();
    mvc.perform(
            owner.as(
                put("/api/v1/routes/" + mine + "/assignments"),
                "{\"userIds\":[\"" + repId + "\"]}"))
        .andExpect(status().isOk());

    String phone = "+88017" + Fixtures.uniquePhone().replaceAll("\\D", "").substring(5);
    String near =
        create(
            owner,
            "/api/v1/retailers",
            "{\"code\":\"S-1\",\"name\":\"Near\",\"countryCode\":\"BD\",\"routeId\":\""
                + mine
                + "\",\"phone\":\""
                + phone
                + "\"}");
    String far =
        create(
            owner,
            "/api/v1/retailers",
            "{\"code\":\"S-2\",\"name\":\"Far\",\"countryCode\":\"BD\",\"routeId\":\""
                + other
                + "\"}");
    mvc.perform(owner.as(get("/api/v1/retailers/" + near)))
        .andExpect(jsonPath("$.phone").value(phone))
        .andExpect(jsonPath("$.status").value("ACTIVE"))
        .andExpect(jsonPath("$.creditLimitMinor").doesNotExist());

    // A rep sees and creates only on their own route.
    mvc.perform(rep.as(get("/api/v1/retailers")))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].code").value("S-1"));
    mvc.perform(rep.as(get("/api/v1/retailers/" + far))).andExpect(status().isNotFound());
    mvc.perform(
            rep.as(
                post("/api/v1/retailers"),
                "{\"code\":\"S-3\",\"name\":\"Elsewhere\",\"countryCode\":\"BD\",\"routeId\":\""
                    + other
                    + "\"}"))
        .andExpect(status().isForbidden());

    // Credit needs its own permission and If-Match.
    mvc.perform(
            rep.as(
                put("/api/v1/retailers/" + near + "/credit"),
                "{\"creditLimitMinor\":1000,\"priceListId\":null}"))
        .andExpect(status().isForbidden());
    mvc.perform(
            owner.as(
                put("/api/v1/retailers/" + near + "/credit"),
                "{\"creditLimitMinor\":50000,\"priceListId\":null}"))
        .andExpect(status().isPreconditionRequired());
    mvc.perform(
            owner.as(
                put("/api/v1/retailers/" + near + "/credit")
                    .header("If-Match", "\"0\"")
                    .contentType("application/json")
                    .content("{\"creditLimitMinor\":50000,\"priceListId\":null}")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.creditLimitMinor").value(50000));

    mvc.perform(owner.as(post("/api/v1/retailers/" + near + "/block")))
        .andExpect(jsonPath("$.status").value("BLOCKED"));
    mvc.perform(owner.as(post("/api/v1/retailers/" + near + "/unblock")))
        .andExpect(jsonPath("$.status").value("ACTIVE"));
    mvc.perform(
            owner.as(
                post("/api/v1/retailers"),
                "{\"code\":\"S-4\",\"name\":\"Bad phone\",\"countryCode\":\"BD\",\"routeId\":\""
                    + mine
                    + "\",\"phone\":\"12\"}"))
        .andExpect(status().isBadRequest());
    mvc.perform(owner.as(post("/api/v1/routes/" + mine + "/archive")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ROUTE_IN_USE"));
  }

  @Test
  void priceListsDefaultItemsAndDiscountRules() throws Exception {
    Staff owner = ownerWithTax();
    String productId = product(owner, "P-1", category(owner, "C", null));
    String unitId =
        body(mvc.perform(owner.as(get("/api/v1/products/" + productId))).andReturn())
            .get("units")
            .get(0)
            .get("id")
            .asString();

    String first =
        create(owner, "/api/v1/price-lists", "{\"code\":\"RETAIL\",\"name\":\"Retail\"}");
    mvc.perform(owner.as(get("/api/v1/price-lists/" + first)))
        .andExpect(jsonPath("$.isDefault").value(true));
    String second =
        create(
            owner,
            "/api/v1/price-lists",
            "{\"code\":\"WHOLESALE\",\"name\":\"Wholesale\",\"isDefault\":true}");
    mvc.perform(owner.as(get("/api/v1/price-lists/" + first)))
        .andExpect(jsonPath("$.isDefault").value(false));
    mvc.perform(owner.as(get("/api/v1/price-lists/" + second)))
        .andExpect(jsonPath("$.isDefault").value(true));
    mvc.perform(
            owner.as(
                patch("/api/v1/price-lists/" + second)
                    .header("If-Match", "\"0\"")
                    .contentType("application/merge-patch+json")
                    .content("{\"isDefault\":false}")))
        .andExpect(status().isBadRequest());
    mvc.perform(owner.as(post("/api/v1/price-lists/" + second + "/archive")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("PRICE_LIST_IN_USE"));

    MvcResult upsert =
        mvc.perform(
                owner.as(
                    put("/api/v1/price-lists/" + first + "/items"),
                    "{\"items\":[{\"productId\":\""
                        + productId
                        + "\",\"unitId\":\""
                        + unitId
                        + "\",\"priceMinor\":4500}]}"))
            .andExpect(status().isOk())
            .andExpect(header().exists("ETag"))
            .andReturn();
    assertThat(body(upsert).get("version").asLong()).isGreaterThan(0);
    mvc.perform(
            owner.as(
                put("/api/v1/price-lists/" + first + "/items"),
                "{\"items\":[{\"productId\":\""
                    + productId
                    + "\",\"unitId\":\""
                    + unitId
                    + "\",\"priceMinor\":4700}]}"))
        .andExpect(status().isOk());
    MvcResult items =
        mvc.perform(owner.as(get("/api/v1/price-lists/" + first + "/items")))
            .andExpect(status().isOk())
            .andReturn();
    assertThat(body(items).get("items")).hasSize(1);
    assertThat(body(items).get("items").get(0).get("priceMinor").asLong()).isEqualTo(4700);
    assertThat(body(items).get("items").get(0).get("sku").asString()).isEqualTo("P-1");
    mvc.perform(owner.as(get("/api/v1/price-lists/" + first + "/items").param("q", "nothing")))
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(
            owner.as(
                put("/api/v1/price-lists/" + first + "/items"),
                "{\"items\":[{\"productId\":\""
                    + productId
                    + "\",\"unitId\":\""
                    + productId
                    + "\",\"priceMinor\":1}]}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors[0].code").value("INVALID_REFERENCE"));
    String itemId = body(items).get("items").get(0).get("id").asString();
    mvc.perform(owner.as(delete("/api/v1/price-lists/" + first + "/items/" + itemId)))
        .andExpect(status().isNoContent());
    mvc.perform(owner.as(delete("/api/v1/price-lists/" + first + "/items/" + itemId)))
        .andExpect(status().isNotFound());

    // Discount rules.
    String percent =
        create(
            owner,
            "/api/v1/discount-rules",
            "{\"name\":\"10% off\",\"type\":\"PERCENT\",\"percentBps\":1000,\"productId\":\""
                + productId
                + "\",\"validFrom\":\"2026-01-01\"}");
    mvc.perform(owner.as(get("/api/v1/discount-rules/" + percent)))
        .andExpect(jsonPath("$.priority").value(100))
        .andExpect(jsonPath("$.minQtyBase").value(0));
    mvc.perform(owner.as(get("/api/v1/discount-rules").param("activeOn", "2026-06-01")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(owner.as(get("/api/v1/discount-rules").param("activeOn", "2025-06-01")))
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(
            owner.as(
                post("/api/v1/discount-rules"),
                "{\"name\":\"Both\",\"type\":\"PERCENT\",\"percentBps\":100,\"productId\":\""
                    + productId
                    + "\",\"categoryId\":\""
                    + body(mvc.perform(owner.as(get("/api/v1/products/" + productId))).andReturn())
                        .get("categoryId")
                        .asString()
                    + "\",\"validFrom\":\"2026-01-01\"}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("DISCOUNT_RULE_INVALID"));
    mvc.perform(
            owner.as(
                post("/api/v1/discount-rules"),
                "{\"name\":\"Wrong params\",\"type\":\"FLAT_PER_UNIT\",\"percentBps\":100,\"productId\":\""
                    + productId
                    + "\",\"validFrom\":\"2026-01-01\"}"))
        .andExpect(status().isUnprocessableContent());
    mvc.perform(
            owner.as(
                post("/api/v1/discount-rules"),
                "{\"name\":\"Backwards\",\"type\":\"PERCENT\",\"percentBps\":100,\"productId\":\""
                    + productId
                    + "\",\"validFrom\":\"2026-02-01\",\"validTo\":\"2026-01-01\"}"))
        .andExpect(status().isUnprocessableContent());
    String bxgy =
        create(
            owner,
            "/api/v1/discount-rules",
            "{\"name\":\"Buy 10 get 1\",\"type\":\"BUY_X_GET_Y\",\"buyQtyBase\":10,\"freeQtyBase\":1,\"productId\":\""
                + productId
                + "\",\"validFrom\":\"2026-01-01\"}");
    mvc.perform(
            owner.as(
                patch("/api/v1/discount-rules/" + bxgy)
                    .header("If-Match", "\"0\"")
                    .contentType("application/merge-patch+json")
                    .content("{\"buyQtyBase\":null}")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("DISCOUNT_RULE_INVALID"));
    mvc.perform(owner.as(post("/api/v1/discount-rules/" + percent + "/archive")))
        .andExpect(jsonPath("$.status").value("ARCHIVED"));
  }

  @Test
  void settingsUserWarehousesAndPortalMe() throws Exception {
    Staff owner = ownerWithTax();
    MvcResult settings =
        mvc.perform(owner.as(get("/api/v1/tenant-settings")))
            .andExpect(status().isOk())
            .andReturn();
    String etag = settings.getResponse().getHeader("ETag");
    assertThat(body(settings).get("manualDiscountCapBps").asInt()).isEqualTo(500);
    mvc.perform(
            owner.as(
                patch("/api/v1/tenant-settings")
                    .contentType("application/merge-patch+json")
                    .content("{\"orderNoPrefix\":\"ORD\"}")))
        .andExpect(status().isPreconditionRequired());
    mvc.perform(
            owner.as(
                patch("/api/v1/tenant-settings")
                    .header("If-Match", etag)
                    .contentType("application/merge-patch+json")
                    .content(
                        "{\"orderNoPrefix\":\"ORD\",\"manualDiscountCapBps\":1250,\"goLiveDate\":\"2027-01-31\"}")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.orderNoPrefix").value("ORD"))
        .andExpect(jsonPath("$.manualDiscountCapBps").value(1250))
        .andExpect(jsonPath("$.goLiveDate").value("2027-01-31"))
        .andExpect(jsonPath("$.version").value(1));
    mvc.perform(
            owner.as(
                patch("/api/v1/tenant-settings")
                    .header("If-Match", etag)
                    .contentType("application/merge-patch+json")
                    .content("{\"orderNoPrefix\":\"X\"}")))
        .andExpect(status().isPreconditionFailed());
    mvc.perform(
            owner.as(
                patch("/api/v1/tenant-settings")
                    .header("If-Match", "\"1\"")
                    .contentType("application/merge-patch+json")
                    .content("{\"currency\":\"USD\",\"orderNoPrefix\":\"bad prefix\"}")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors.length()").value(2));

    Fixtures.Tenant tenant = owner.tenant();
    String wh = warehouse(owner, "MAIN");
    staff(tenant, "stock", "WAREHOUSE_STAFF");
    String userId =
        fixtures
            .superuser()
            .sql("SELECT id FROM core.users WHERE email = :e")
            .param("e", "stock@" + tenant.slug() + ".test")
            .query(String.class)
            .single();
    mvc.perform(
            owner.as(
                put("/api/v1/users/" + userId + "/warehouses"),
                "{\"warehouseIds\":[\"" + wh + "\"]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.warehouseIds[0]").value(wh));
    mvc.perform(owner.as(get("/api/v1/users/" + userId + "/warehouses")))
        .andExpect(jsonPath("$.warehouseIds.length()").value(1));
    mvc.perform(
            owner.as(
                put("/api/v1/users/" + userId + "/warehouses"),
                "{\"warehouseIds\":[\"" + userId + "\"]}"))
        .andExpect(status().isBadRequest());
    mvc.perform(owner.as(put("/api/v1/users/" + userId + "/warehouses"), "{\"warehouseIds\":[]}"))
        .andExpect(jsonPath("$.warehouseIds.length()").value(0));
  }
}
