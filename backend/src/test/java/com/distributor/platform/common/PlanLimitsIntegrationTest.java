package com.distributor.platform.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.tenant.PlanLimits;
import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import org.junit.jupiter.api.Test;

/** BE-9.01: plan quotas answer 422 PLAN_LIMIT_REACHED and ENTERPRISE has none. */
class PlanLimitsIntegrationTest extends IntegrationTest {

  private static String warehouseJson(String code) {
    return "{\"code\":\""
        + code
        + "\",\"name\":\"WH "
        + code
        + "\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}";
  }

  private void setPlan(Fixtures.Tenant tenant, String plan) {
    fixtures
        .superuser()
        .sql("UPDATE core.tenants SET plan = :plan WHERE id = :id")
        .param("plan", plan)
        .param("id", tenant.id())
        .update();
  }

  @Test
  void trialPlanAllowsOneWarehouseThenRefuses() throws Exception {
    Fixtures.Tenant tenant = fixtures.tenant();
    setPlan(tenant, "TRIAL");
    Staff owner = staff(tenant, "owner", "OWNER");
    mvc.perform(owner.as(post("/api/v1/warehouses"), warehouseJson("W1")))
        .andExpect(status().isCreated());
    mvc.perform(owner.as(post("/api/v1/warehouses"), warehouseJson("W2")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("PLAN_LIMIT_REACHED"))
        .andExpect(jsonPath("$.data.resource").value("warehouses"))
        .andExpect(jsonPath("$.data.limit").value(1));
  }

  @Test
  void enterprisePlanHasNoWarehouseCap() throws Exception {
    Fixtures.Tenant tenant = fixtures.tenant();
    setPlan(tenant, "ENTERPRISE");
    Staff owner = staff(tenant, "owner", "OWNER");
    for (int i = 0; i < 12; i++) {
      mvc.perform(owner.as(post("/api/v1/warehouses"), warehouseJson("E" + i)))
          .andExpect(status().isCreated());
    }
  }

  @Test
  void trialPlanCapsStaffInvitations() throws Exception {
    Fixtures.Tenant tenant = fixtures.tenant();
    setPlan(tenant, "TRIAL");
    Staff owner = staff(tenant, "owner", "OWNER");
    // The owner already counts as one of five; four invitations fit, the fifth does not.
    for (int i = 0; i < 4; i++) {
      mvc.perform(
              owner.as(
                  post("/api/v1/invitations"),
                  "{\"name\":\"Staff "
                      + i
                      + "\",\"loginMethod\":\"EMAIL_PASSWORD\",\"email\":\"s"
                      + i
                      + "@example.com\",\"roles\":[\"WAREHOUSE_STAFF\"]}"))
          .andExpect(status().isCreated());
    }
    mvc.perform(
            owner.as(
                post("/api/v1/invitations"),
                "{\"name\":\"One too many\",\"loginMethod\":\"EMAIL_PASSWORD\","
                    + "\"email\":\"extra@example.com\",\"roles\":[\"WAREHOUSE_STAFF\"]}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("PLAN_LIMIT_REACHED"));
  }

  @Test
  void unknownPlanFallsBackToStandardCaps() {
    assertThat(PlanLimits.limitOf("SOMETHING_ELSE", PlanLimits.Resource.WAREHOUSES)).isEqualTo(10);
    assertThat(PlanLimits.limitOf("ENTERPRISE", PlanLimits.Resource.RETAILERS))
        .isEqualTo(Long.MAX_VALUE);
  }
}
