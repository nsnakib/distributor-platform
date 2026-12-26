package com.distributor.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

/** BE-1.01, BE-1.05: invitations, user and role management, permissions, ETags. */
class UsersAndInvitationsIntegrationTest extends IntegrationTest {

  private static final String PASSWORD = "owner password 123";

  @Test
  void ownerInvitesStaffWhoAcceptsAndSignsIn() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "owner@inv.test", PASSWORD, "OWNER");
    Session owner = login(t.staffHost(), "owner@inv.test", PASSWORD);

    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/invitations"))
                    .header("Authorization", owner.bearer()),
                "{\"loginMethod\":\"EMAIL_PASSWORD\",\"email\":\"Rep@Inv.test\",\"name\":\"Rep\",\"roles\":[\"SALES_REP\"]}"))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.status").value("PENDING"));
    String token = email.lastToken("rep@inv.test");
    assertThat(email.sent().get(0).body())
        .contains("https://" + t.slug() + ".app.test/invite#token=");

    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/invitations/preview")),
                "{\"token\":\"" + token + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.email").value("rep@inv.test"))
        .andExpect(jsonPath("$.roles[0]").value("SALES_REP"));

    String accept =
        "{\"token\":\"" + token + "\",\"name\":\"Sales Rep\",\"password\":\"rep password 12345\"}";
    mvc.perform(withJson(on(t.staffHost(), post("/api/v1/auth/invitations/accept")), accept))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.user.roles[0]").value("SALES_REP"));
    mvc.perform(withJson(on(t.staffHost(), post("/api/v1/auth/invitations/accept")), accept))
        .andExpect(status().is4xxClientError());

    Session rep = login(t.staffHost(), "rep@inv.test", "rep password 12345");
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/invitations"))
                    .header("Authorization", rep.bearer()),
                "{\"loginMethod\":\"EMAIL_PASSWORD\",\"email\":\"x@inv.test\",\"name\":\"X\",\"roles\":[\"OWNER\"]}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("PERMISSION_DENIED"));
  }

  @Test
  void theLastOwnerCannotLoseTheOwnerRole() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    UUID ownerId = fixtures.staff(t, "solo@inv.test", PASSWORD, "OWNER");
    Session owner = login(t.staffHost(), "solo@inv.test", PASSWORD);
    String etag = etag(t, owner, ownerId);

    mvc.perform(
            withJson(
                on(t.staffHost(), put("/api/v1/users/" + ownerId + "/roles"))
                    .header("Authorization", owner.bearer())
                    .header("If-Match", etag),
                "{\"roles\":[\"SALES_REP\"]}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("LAST_OWNER"));
  }

  @Test
  void updatesNeedIfMatchAndAStaleVersionIsRejected() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "boss@inv.test", PASSWORD, "OWNER");
    UUID rep = fixtures.staff(t, "rep2@inv.test", "rep password 12345", "SALES_REP");
    Session owner = login(t.staffHost(), "boss@inv.test", PASSWORD);

    mvc.perform(
            on(t.staffHost(), patch("/api/v1/users/" + rep))
                .header("Authorization", owner.bearer())
                .contentType(MediaType.valueOf("application/merge-patch+json"))
                .content("{\"displayName\":\"New\"}"))
        .andExpect(status().isPreconditionRequired());
    String etag = etag(t, owner, rep);
    mvc.perform(
            on(t.staffHost(), patch("/api/v1/users/" + rep))
                .header("Authorization", owner.bearer())
                .header("If-Match", etag)
                .contentType(MediaType.valueOf("application/merge-patch+json"))
                .content("{\"displayName\":\"New\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("New"));
    mvc.perform(
            on(t.staffHost(), patch("/api/v1/users/" + rep))
                .header("Authorization", owner.bearer())
                .header("If-Match", etag)
                .contentType(MediaType.valueOf("application/merge-patch+json"))
                .content("{\"displayName\":\"Again\"}"))
        .andExpect(status().isPreconditionFailed())
        .andExpect(jsonPath("$.code").value("VERSION_CONFLICT"));
  }

  @Test
  void deactivatedUserCannotSignIn() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "o@deact.test", PASSWORD, "OWNER");
    UUID rep = fixtures.staff(t, "r@deact.test", "rep password 12345", "SALES_REP");
    Session owner = login(t.staffHost(), "o@deact.test", PASSWORD);
    mvc.perform(
            on(t.staffHost(), post("/api/v1/users/" + rep + "/deactivate"))
                .header("Authorization", owner.bearer()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("DISABLED"));
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/login")),
                "{\"email\":\"r@deact.test\",\"password\":\"rep password 12345\"}"))
        .andExpect(status().is4xxClientError());
  }

  @Test
  void userListPagesWithCursor() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "o@page.test", PASSWORD, "OWNER");
    for (int i = 0; i < 4; i++) {
      fixtures.staff(t, "u" + i + "@page.test", "some password 123", "SALES_REP");
    }
    Session owner = login(t.staffHost(), "o@page.test", PASSWORD);
    MvcResult first =
        mvc.perform(
                on(t.staffHost(), get("/api/v1/users").param("limit", "3"))
                    .header("Authorization", owner.bearer()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items.length()").value(3))
            .andReturn();
    String cursor = body(first).get("nextCursor").asString();
    mvc.perform(
            on(t.staffHost(), get("/api/v1/users").param("limit", "3").param("cursor", cursor))
                .header("Authorization", owner.bearer()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.nextCursor").doesNotExist());
    mvc.perform(
            on(
                    t.staffHost(),
                    get("/api/v1/users")
                        .param("limit", "3")
                        .param("status", "ACTIVE")
                        .param("cursor", cursor))
                .header("Authorization", owner.bearer()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_CURSOR"));
  }

  private String etag(Fixtures.Tenant t, Session session, UUID user) throws Exception {
    return mvc.perform(
            on(t.staffHost(), get("/api/v1/users/" + user))
                .header("Authorization", session.bearer()))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getHeader("ETag");
  }
}
