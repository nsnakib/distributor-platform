package com.distributor.platform.partners;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

/** A retailer's portal users are invited by SMS, accept on the portal host and can be disabled. */
class RetailerPortalUserIntegrationTest extends IntegrationTest {

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  @Test
  void inviteAcceptAndDeactivate() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    String warehouse =
        create(
            owner,
            "/api/v1/warehouses",
            "{\"code\":\"MAIN\",\"name\":\"Main\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}");
    String route =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-1\",\"name\":\"One\",\"warehouseId\":\"" + warehouse + "\"}");
    String retailer =
        create(
            owner,
            "/api/v1/retailers",
            "{\"code\":\"S-1\",\"name\":\"Shop\",\"countryCode\":\"BD\",\"routeId\":\""
                + route
                + "\"}");
    String phone = Fixtures.uniquePhone();
    String path = "/api/v1/retailers/" + retailer + "/users";

    mvc.perform(owner.as(post(path), "{\"name\":\"Karim\",\"phone\":\"" + phone + "\"}"))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.status").value("INVITED"))
        .andExpect(jsonPath("$.name").value("Karim"));
    mvc.perform(owner.as(post(path), "{\"name\":\"Again\",\"phone\":\"" + phone + "\"}"))
        .andExpect(status().isConflict());
    mvc.perform(owner.as(post(path), "{\"name\":\"X\"}")).andExpect(status().isBadRequest());
    mvc.perform(owner.as(get(path)))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].status").value("INVITED"));

    assertThat(sms.sent()).hasSize(1);
    Matcher link =
        Pattern.compile("https://\\S+/invite#token=(\\S+)").matcher(sms.sent().get(0).text());
    assertThat(link.find()).isTrue();
    assertThat(sms.sent().get(0).text()).contains(".shop.test");
    String token = link.group(1);

    String host = owner.tenant().shopHost();
    mvc.perform(
            withJson(
                on(host, post("/api/v1/auth/invitations/accept")),
                "{\"token\":\"" + token + "\",\"name\":\"Karim Uddin\"}"))
        .andExpect(status().isNoContent());
    MvcResult users = mvc.perform(owner.as(get(path))).andExpect(status().isOk()).andReturn();
    assertThat(body(users).get("items")).hasSize(1);
    assertThat(body(users).get("items").get(0).get("status").asString()).isEqualTo("ACTIVE");
    assertThat(body(users).get("items").get(0).get("name").asString()).isEqualTo("Karim Uddin");
    String userId = body(users).get("items").get(0).get("id").asString();

    // Retailer users belong to the portal: they cannot be managed through the staff user API.
    mvc.perform(owner.as(post("/api/v1/users/" + userId + "/deactivate")))
        .andExpect(status().isNotFound());
    mvc.perform(owner.as(post(path + "/" + userId + "/deactivate")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("DISABLED"));
    mvc.perform(owner.as(post(path + "/" + java.util.UUID.randomUUID() + "/deactivate")))
        .andExpect(status().isNotFound());

    Staff rep = staff(owner.tenant(), "rep", "SALES_REP");
    mvc.perform(rep.as(get(path))).andExpect(status().isNotFound());
    mvc.perform(rep.as(post(path), "{\"name\":\"N\",\"phone\":\"" + Fixtures.uniquePhone() + "\"}"))
        .andExpect(status().isNotFound());
  }
}
