package com.distributor.platform.masterdata;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

/**
 * BE-2.01, BE-2.02 on tax rates: the generic resource behaviour (pagination, sorting, ETag,
 * archive).
 */
class CatalogueIntegrationTest extends IntegrationTest {

  @Test
  void taxRateLifecycleWithEtagsAndArchive() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    MvcResult created =
        mvc.perform(
                owner.as(
                    post("/api/v1/tax-rates"),
                    "{\"categoryCode\":\"STD\",\"name\":\"Standard\",\"rateBps\":1500}"))
            .andExpect(status().isCreated())
            .andExpect(header().exists("Location"))
            .andExpect(header().string("ETag", "\"0\""))
            .andExpect(jsonPath("$.status").value("ACTIVE"))
            .andExpect(jsonPath("$.rateBps").value(1500))
            .andReturn();
    String id = body(created).get("id").asString();

    mvc.perform(
            owner.as(
                post("/api/v1/tax-rates"),
                "{\"categoryCode\":\"STD\",\"name\":\"Again\",\"rateBps\":0}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("CONFLICT_DUPLICATE"))
        .andExpect(jsonPath("$.data.field").value("categoryCode"));
    mvc.perform(
            owner.as(
                post("/api/v1/tax-rates"),
                "{\"categoryCode\":\"x\",\"name\":\"\",\"rateBps\":20000,\"status\":\"ARCHIVED\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors.length()").value(4));

    mvc.perform(
            owner.as(
                patch("/api/v1/tax-rates/" + id)
                    .contentType("application/merge-patch+json")
                    .content("{\"rateBps\":500}")))
        .andExpect(status().isPreconditionRequired());
    mvc.perform(
            owner.as(
                patch("/api/v1/tax-rates/" + id)
                    .header("If-Match", "\"0\"")
                    .contentType("application/merge-patch+json")
                    .content("{\"rateBps\":500}")))
        .andExpect(status().isOk())
        .andExpect(header().string("ETag", "\"1\""))
        .andExpect(jsonPath("$.rateBps").value(500));
    mvc.perform(
            owner.as(
                patch("/api/v1/tax-rates/" + id)
                    .header("If-Match", "\"0\"")
                    .contentType("application/merge-patch+json")
                    .content("{\"name\":\"X\"}")))
        .andExpect(status().isPreconditionFailed());
    mvc.perform(
            owner.as(
                patch("/api/v1/tax-rates/" + id)
                    .header("If-Match", "\"1\"")
                    .contentType("application/merge-patch+json")
                    .content("{\"categoryCode\":\"NEW\"}")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors[0].code").value("UNKNOWN_PROPERTY"));

    mvc.perform(owner.as(post("/api/v1/tax-rates/" + id + "/archive")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("ARCHIVED"));
    mvc.perform(owner.as(get("/api/v1/tax-rates")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(owner.as(get("/api/v1/tax-rates").param("includeArchived", "true")))
        .andExpect(jsonPath("$.items.length()").value(1));
  }

  @Test
  void listsPageSortAndRejectBadParameters() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    for (String code : List.of("C", "A", "D", "B", "E")) {
      mvc.perform(
              owner.as(
                  post("/api/v1/tax-rates"),
                  "{\"categoryCode\":\"" + code + "\",\"name\":\"N" + code + "\",\"rateBps\":100}"))
          .andExpect(status().isCreated());
    }
    List<String> seen = new ArrayList<>();
    String cursor = null;
    do {
      var request =
          owner.as(get("/api/v1/tax-rates").param("limit", "2").param("sort", "-categoryCode"));
      if (cursor != null) {
        request.param("cursor", cursor);
      }
      MvcResult page = mvc.perform(request).andExpect(status().isOk()).andReturn();
      body(page).get("items").forEach(i -> seen.add(i.get("categoryCode").asString()));
      cursor =
          body(page).get("nextCursor").isNull() ? null : body(page).get("nextCursor").asString();
    } while (cursor != null);
    assertThat(seen).containsExactly("E", "D", "C", "B", "A");

    mvc.perform(owner.as(get("/api/v1/tax-rates").param("sort", "rateBps")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_SORT_FIELD"));
    mvc.perform(owner.as(get("/api/v1/tax-rates").param("colour", "red")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    mvc.perform(owner.as(get("/api/v1/tax-rates").param("limit", "500")))
        .andExpect(status().isBadRequest());
    mvc.perform(owner.as(get("/api/v1/tax-rates").param("q", "nc")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(owner.as(get("/api/v1/tax-rates").param("q", "zz")))
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(owner.as(get("/api/v1/tax-rates").param("q", "%")))
        .andExpect(jsonPath("$.items.length()").value(0));
  }

  @Test
  void permissionsAreEnforced() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    Staff rep = staff(t, "rep", "SALES_REP");
    mvc.perform(rep.as(get("/api/v1/tax-rates"))).andExpect(status().isOk());
    mvc.perform(
            rep.as(
                post("/api/v1/tax-rates"),
                "{\"categoryCode\":\"STD\",\"name\":\"S\",\"rateBps\":1}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("PERMISSION_DENIED"));
    mvc.perform(rep.as(post("/api/v1/tax-rates").contentType(MediaType.TEXT_PLAIN).content("x")))
        .andExpect(status().is4xxClientError());
  }
}
