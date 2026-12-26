package com.distributor.platform.masterdata;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** BE-2.04: catalogue CSV imports are validated first and applied all-or-nothing. */
class ImportIntegrationTest extends IntegrationTest {

  private static org.springframework.test.web.servlet.RequestBuilder as(
      Staff who,
      org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder request) {
    String host = who.tenant().staffHost();
    return request
        .header("Host", host)
        .header("Origin", "https://" + host)
        .header("Authorization", who.session().bearer())
        .secure(true)
        .with(r -> {
          r.setServerName(host);
          r.setRemoteAddr("10.0.0.1");
          return r;
        });
  }

  private JsonNode upload(Staff who, String type, String csv, String key) throws Exception {
    MockMultipartFile file =
        new MockMultipartFile(
            "file", type + ".csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
    var request = multipart("/api/v1/imports/" + type).file(file);
    if (key != null) {
      request.header("Idempotency-Key", key);
    }
    MvcResult result = mvc.perform(as(who, request)).andReturn();
    assertThat(result.getResponse().getStatus())
        .as(result.getResponse().getContentAsString())
        .isEqualTo(202);
    return body(result);
  }

  private JsonNode await(Staff who, String id) throws Exception {
    for (int i = 0; i < 100; i++) {
      JsonNode job =
          body(
              mvc.perform(who.as(get("/api/v1/imports/" + id)))
                  .andExpect(status().isOk())
                  .andReturn());
      String status = job.get("status").asString();
      if (!status.equals("QUEUED") && !status.equals("VALIDATING")) {
        return job;
      }
      Thread.sleep(100);
    }
    throw new AssertionError("Import did not finish");
  }

  @Test
  void validFilesApplyCompletelyAndTheSameFileIsNotImportedTwice() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    mvc.perform(
            owner.as(
                post("/api/v1/tax-rates"),
                "{\"categoryCode\":\"STD\",\"name\":\"Standard\",\"rateBps\":1500}"))
        .andExpect(status().isCreated());

    String categories =
        "code,name,parent_code,sort_order\r\nFOOD,Food,,1\r\nRICE,\"Rice, loose\",FOOD,2\r\n";
    JsonNode queued = upload(owner, "categories", categories, "k-1");
    assertThat(queued.get("status").asString()).isIn("QUEUED", "VALIDATING", "COMPLETED");
    JsonNode done = await(owner, queued.get("id").asString());
    assertThat(done.get("status").asString()).isEqualTo("COMPLETED");
    assertThat(done.get("rowsTotal").asInt()).isEqualTo(2);
    assertThat(done.get("rowsProcessed").asInt()).isEqualTo(2);
    assertThat(done.get("fileName").asString()).isEqualTo("categories.csv");
    mvc.perform(owner.as(get("/api/v1/categories").param("q", "loose")))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].level").value(2));

    MockMultipartFile again =
        new MockMultipartFile(
            "file", "categories.csv", "text/csv", categories.getBytes(StandardCharsets.UTF_8));
    mvc.perform(
            as(
                owner,
                multipart("/api/v1/imports/categories")
                    .file(again)
                    .header("Idempotency-Key", "k-2")))
        .andExpect(status().isConflict());

    String products =
        "sku,name,barcode,category_code,base_unit,tax_category\nP-1,Rice 5kg,,RICE,PC,STD\nP-2,Rice 25kg,,RICE,PC,STD\n";
    assertThat(
            await(owner, upload(owner, "products", products, "k-3").get("id").asString())
                .get("status")
                .asString())
        .isEqualTo("COMPLETED");

    mvc.perform(owner.as(post("/api/v1/price-lists"), "{\"code\":\"RETAIL\",\"name\":\"Retail\"}"))
        .andExpect(status().isCreated());
    String prices =
        "price_list_code,sku,unit_name,price_minor\nRETAIL,P-1,PC,4500\nRETAIL,P-2,PC,21000\n";
    assertThat(
            await(owner, upload(owner, "price-lists", prices, "k-4").get("id").asString())
                .get("status")
                .asString())
        .isEqualTo("COMPLETED");
    mvc.perform(owner.as(get("/api/v1/imports").param("status", "COMPLETED")))
        .andExpect(jsonPath("$.items.length()").value(3));
  }

  @Test
  void anyBadRowFailsTheWholeFileAndProducesAnErrorReport() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    String csv =
        "code,name,parent_code,sort_order\nOK-1,Fine,,1\nOK-2,Fine too,,x\n,No code,,3\nOK-3,Orphan,MISSING,4\nOK-1,Duplicate,,5\n";
    JsonNode job = await(owner, upload(owner, "categories", csv, "k-1").get("id").asString());
    assertThat(job.get("status").asString()).isEqualTo("FAILED");
    assertThat(job.get("rowsTotal").asInt()).isEqualTo(5);
    assertThat(job.get("rowsFailed").asInt()).isEqualTo(4);
    assertThat(job.get("errorReportUrl").asString()).endsWith("/error-report");
    // Nothing was kept, not even the good rows.
    mvc.perform(owner.as(get("/api/v1/categories")))
        .andExpect(jsonPath("$.items.length()").value(0));

    String report =
        mvc.perform(owner.as(get("/api/v1/imports/" + job.get("id").asString() + "/error-report")))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString(StandardCharsets.UTF_8);
    assertThat(report).startsWith("row,column,code,message");
    assertThat(report)
        .contains("3,sort_order,INVALID_FORMAT")
        .contains("4,code,REQUIRED")
        .contains("5,parent_code,INVALID_REFERENCE");
    assertThat(report).contains("6,code,CONFLICT_DUPLICATE");
  }

  @Test
  void headerSizeAndRequestRulesAreEnforced() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    JsonNode wrong =
        await(owner, upload(owner, "categories", "name,code\nA,B\n", "k-1").get("id").asString());
    assertThat(wrong.get("status").asString()).isEqualTo("FAILED");

    MockMultipartFile ok =
        new MockMultipartFile(
            "file",
            "c.csv",
            "text/csv",
            "code,name,parent_code,sort_order\n".getBytes(StandardCharsets.UTF_8));
    mvc.perform(as(owner, multipart("/api/v1/imports/categories").file(ok)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REQUIRED"));
    mvc.perform(
            as(owner, multipart("/api/v1/imports/widgets").file(ok).header("Idempotency-Key", "k")))
        .andExpect(status().isNotFound());
    mvc.perform(owner.as(get("/api/v1/imports/templates/products"))).andExpect(status().isOk());
    String template =
        mvc.perform(owner.as(get("/api/v1/imports/templates/products")))
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(template).startsWith("sku,name,barcode,category_code,base_unit,tax_category");

    mvc.perform(owner.as(post("/api/v1/imports/" + UUID.randomUUID() + "/cancel")))
        .andExpect(status().isNotFound());
    mvc.perform(owner.as(post("/api/v1/imports/" + wrong.get("id").asString() + "/cancel")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("IMPORT_NOT_CANCELLABLE"));

    Staff rep = staff(owner.tenant(), "rep", "SALES_REP");
    mvc.perform(rep.as(get("/api/v1/imports"))).andExpect(status().isForbidden());
  }
}
