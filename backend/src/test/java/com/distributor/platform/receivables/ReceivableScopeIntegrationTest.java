package com.distributor.platform.receivables;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** A sales rep reads balances and the ledger of their own routes only; other retailers are 404. */
class ReceivableScopeIntegrationTest extends IntegrationTest {

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  private void importBalances(Staff owner, String csv) throws Exception {
    MockMultipartFile file =
        new MockMultipartFile(
            "file", "balances.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
    String host = owner.tenant().staffHost();
    MvcResult accepted =
        mvc.perform(
                multipart("/api/v1/imports/opening-balances")
                    .file(file)
                    .header("Idempotency-Key", "ob-1")
                    .header("Host", host)
                    .header("Origin", "https://" + host)
                    .header("Authorization", owner.session().bearer())
                    .secure(true)
                    .with(r -> {
                      r.setServerName(host);
                      r.setRemoteAddr("10.0.0.1");
                      return r;
                    }))
            .andReturn();
    assertThat(accepted.getResponse().getStatus()).isEqualTo(202);
    String id = body(accepted).get("id").asString();
    for (int i = 0; i < 100; i++) {
      JsonNode job = body(mvc.perform(owner.as(get("/api/v1/imports/" + id))).andReturn());
      if (job.get("status").asString().equals("COMPLETED")) {
        return;
      }
      assertThat(job.get("status").asString()).isIn("QUEUED", "VALIDATING");
      Thread.sleep(100);
    }
    throw new AssertionError("Import did not finish");
  }

  @Test
  void aRepSeesOnlyTheirOwnRoutes() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    String warehouse =
        create(
            owner,
            "/api/v1/warehouses",
            "{\"code\":\"MAIN\",\"name\":\"Main\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}");
    String mine =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-1\",\"name\":\"Mine\",\"warehouseId\":\"" + warehouse + "\"}");
    String other =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-2\",\"name\":\"Other\",\"warehouseId\":\"" + warehouse + "\"}");
    String ownShop =
        create(
            owner,
            "/api/v1/retailers",
            "{\"code\":\"S-1\",\"name\":\"Own\",\"countryCode\":\"BD\",\"routeId\":\""
                + mine
                + "\"}");
    String otherShop =
        create(
            owner,
            "/api/v1/retailers",
            "{\"code\":\"S-2\",\"name\":\"Elsewhere\",\"countryCode\":\"BD\",\"routeId\":\""
                + other
                + "\"}");
    importBalances(
        owner,
        "retailer_code,amount_minor,effective_date\nS-1,150000,2026-12-31\nS-2,90000,2026-12-31\n");

    Staff rep = staff(owner.tenant(), "rep", "SALES_REP");
    String repId =
        fixtures
            .superuser()
            .sql("SELECT id FROM core.users WHERE email = :e")
            .param("e", "rep@" + owner.tenant().slug() + ".test")
            .query(String.class)
            .single();
    mvc.perform(
            owner.as(
                put("/api/v1/routes/" + mine + "/assignments"),
                "{\"userIds\":[\"" + repId + "\"]}"))
        .andExpect(status().isOk());

    mvc.perform(owner.as(get("/api/v1/receivables/balances")))
        .andExpect(jsonPath("$.items.length()").value(2));
    mvc.perform(rep.as(get("/api/v1/receivables/balances")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].retailerId").value(ownShop));
    mvc.perform(rep.as(get("/api/v1/receivables/balances/" + ownShop)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.balance.amountMinor").value(150000));
    mvc.perform(rep.as(get("/api/v1/receivables/balances/" + otherShop)))
        .andExpect(status().isNotFound());
    mvc.perform(rep.as(get("/api/v1/receivables/entries").param("retailerId", ownShop)))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(rep.as(get("/api/v1/receivables/entries").param("retailerId", otherShop)))
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(rep.as(get("/api/v1/receivables/entries")))
        .andExpect(jsonPath("$.items.length()").value(1));
  }
}
