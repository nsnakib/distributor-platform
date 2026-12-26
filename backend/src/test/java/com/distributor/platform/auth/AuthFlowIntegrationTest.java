package com.distributor.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

/** BE-1.01 to BE-1.03: staff login, lockout, cookies, refresh rotation and reuse, CSRF, Origin. */
class AuthFlowIntegrationTest extends IntegrationTest {

  private static final String PASSWORD = "correct horse battery";

  @Test
  void loginSetsHostOnlyCookiesAndTokenWorks() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "owner@a.test", PASSWORD, "OWNER");

    MvcResult result =
        mvc.perform(
                withJson(
                    on(t.staffHost(), post("/api/v1/auth/login")),
                    "{\"email\":\"OWNER@a.test\",\"password\":\"" + PASSWORD + "\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.user.roles[0]").value("OWNER"))
            .andExpect(jsonPath("$.expiresIn").value(600))
            .andReturn();
    String setCookie = String.join("\n", result.getResponse().getHeaders("Set-Cookie"));
    assertThat(setCookie)
        .contains("__Host-rt=")
        .contains("HttpOnly")
        .contains("Secure")
        .contains("SameSite=Strict")
        .contains("Path=/");
    assertThat(setCookie).doesNotContain("Domain=");
    Session s = session(result);

    mvc.perform(on(t.staffHost(), get("/api/v1/me")).header("Authorization", s.bearer()))
        .andExpect(status().isOk())
        .andExpect(header().exists("ETag"))
        .andExpect(jsonPath("$.email").value("owner@a.test"));
  }

  @Test
  void wrongPasswordAndUnknownUserLookTheSame() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "user@a.test", PASSWORD, "SALES_REP");
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/login")),
                "{\"email\":\"user@a.test\",\"password\":\"wrong password!\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("AUTH_INVALID_CREDENTIALS"));
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/login")),
                "{\"email\":\"nobody@a.test\",\"password\":\"wrong password!\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("AUTH_INVALID_CREDENTIALS"));
  }

  @Test
  void tenFailuresLockTheAccountForFifteenMinutes() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "lock@a.test", PASSWORD, "SALES_REP");
    String wrong = "{\"email\":\"lock@a.test\",\"password\":\"wrong password!\"}";
    for (int i = 0; i < 10; i++) {
      mvc.perform(withJson(on(t.staffHost(), post("/api/v1/auth/login")), wrong));
    }
    String right = "{\"email\":\"lock@a.test\",\"password\":\"" + PASSWORD + "\"}";
    mvc.perform(withJson(on(t.staffHost(), post("/api/v1/auth/login")), right))
        .andExpect(status().isLocked())
        .andExpect(jsonPath("$.code").value("AUTH_ACCOUNT_LOCKED"))
        .andExpect(header().exists("Retry-After"));

    clock.advance(Duration.ofMinutes(16));
    mvc.perform(withJson(on(t.staffHost(), post("/api/v1/auth/login")), right))
        .andExpect(status().isOk());
  }

  @Test
  void refreshRotatesAndReuseRevokesTheWholeFamily() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "rot@a.test", PASSWORD, "OWNER");
    Session first = login(t.staffHost(), "rot@a.test", PASSWORD);

    Session second =
        session(mvc.perform(refresh(t.staffHost(), first)).andExpect(status().isOk()).andReturn());
    assertThat(second.refresh().getValue()).isNotEqualTo(first.refresh().getValue());

    clock.advance(Duration.ofSeconds(11)); // past the 10 s grace window
    mvc.perform(refresh(t.staffHost(), first))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("AUTH_REFRESH_REUSED"));
    // The successor was revoked with the family, and so is the access token's session.
    mvc.perform(refresh(t.staffHost(), second)).andExpect(status().isUnauthorized());
  }

  @Test
  void parallelRefreshWithinGraceGetsAnAccessTokenButNoNewCookie() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "grace@a.test", PASSWORD, "OWNER");
    Session first = login(t.staffHost(), "grace@a.test", PASSWORD);
    mvc.perform(refresh(t.staffHost(), first)).andExpect(status().isOk());

    MvcResult again =
        mvc.perform(refresh(t.staffHost(), first)).andExpect(status().isOk()).andReturn();
    assertThat(again.getResponse().getCookie("__Host-rt")).isNull();
    assertThat(body(again).get("accessToken").asString()).isNotBlank();
  }

  @Test
  void refreshNeedsTheCsrfHeader() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "csrf@a.test", PASSWORD, "OWNER");
    Session s = login(t.staffHost(), "csrf@a.test", PASSWORD);
    mvc.perform(on(t.staffHost(), post("/api/v1/auth/refresh")).cookie(s.refresh(), s.csrf()))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("CSRF_TOKEN_INVALID"));
    mvc.perform(
            on(t.staffHost(), post("/api/v1/auth/refresh"))
                .cookie(s.refresh(), s.csrf())
                .header("X-CSRF-Token", "forged"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("CSRF_TOKEN_INVALID"));
  }

  @Test
  void stateChangingRequestFromAnotherOriginIsRefused() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "origin@a.test", PASSWORD, "OWNER");
    Session s = login(t.staffHost(), "origin@a.test", PASSWORD);
    mvc.perform(
            post("/api/v1/auth/refresh")
                .header("Host", t.staffHost())
                .header("Origin", "https://evil.test")
                .secure(true)
                .cookie(s.refresh(), s.csrf())
                .header("X-CSRF-Token", s.csrf().getValue()))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ORIGIN_NOT_ALLOWED"));
    // A second, foreign Origin value next to the right one is refused too.
    mvc.perform(refresh(t.staffHost(), s).header("Origin", "https://evil.test"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ORIGIN_NOT_ALLOWED"));
    // Cookie-authenticated request without any Origin: refused.
    mvc.perform(
            post("/api/v1/auth/refresh")
                .header("Host", t.staffHost())
                .secure(true)
                .cookie(s.refresh(), s.csrf())
                .header("Cookie", "__Host-rt=" + s.refresh().getValue())
                .header("X-CSRF-Token", s.csrf().getValue()))
        .andExpect(status().isForbidden());
  }

  @Test
  void logoutRevokesTheSessionAndClearsCookies() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "out@a.test", PASSWORD, "OWNER");
    Session s = login(t.staffHost(), "out@a.test", PASSWORD);
    MvcResult out =
        mvc.perform(
                on(t.staffHost(), post("/api/v1/auth/logout"))
                    .cookie(s.refresh(), s.csrf())
                    .header("X-CSRF-Token", s.csrf().getValue()))
            .andExpect(status().isNoContent())
            .andReturn();
    assertThat(String.join("\n", out.getResponse().getHeaders("Set-Cookie"))).contains("Max-Age=0");
    mvc.perform(refresh(t.staffHost(), s)).andExpect(status().isUnauthorized());
    mvc.perform(on(t.staffHost(), get("/api/v1/me")).header("Authorization", s.bearer()))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void passwordChangeEnforcesPolicyAndAllowsNewLogin() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "pw@a.test", PASSWORD, "SALES_REP");
    Session s = login(t.staffHost(), "pw@a.test", PASSWORD);
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/password/change"))
                    .header("Authorization", s.bearer()),
                "{\"currentPassword\":\"" + PASSWORD + "\",\"newPassword\":\"short\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("PASSWORD_POLICY_VIOLATION"));
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/password/change"))
                    .header("Authorization", s.bearer()),
                "{\"currentPassword\":\""
                    + PASSWORD
                    + "\",\"newPassword\":\"a much longer new password\"}"))
        .andExpect(status().isNoContent());
    login(t.staffHost(), "pw@a.test", "a much longer new password");
  }

  @Test
  void passwordResetByEmailLink() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    fixtures.staff(t, "reset@a.test", PASSWORD, "SALES_REP");
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/password-reset/request")),
                "{\"email\":\"reset@a.test\"}"))
        .andExpect(status().isAccepted());
    // Unknown address: same answer, no e-mail (no account enumeration).
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/password-reset/request")),
                "{\"email\":\"ghost@a.test\"}"))
        .andExpect(status().isAccepted());
    String token = email.lastToken("reset@a.test");
    assertThat(email.sent()).hasSize(1);
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/password-reset/confirm")),
                "{\"token\":\"" + token + "\",\"newPassword\":\"brand new password here\"}"))
        .andExpect(status().isNoContent());
    login(t.staffHost(), "reset@a.test", "brand new password here");
  }

  @Test
  void unknownJsonPropertyIsRejected() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/login")),
                "{\"email\":\"a@a.test\",\"password\":\"x\",\"admin\":true}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
        .andExpect(jsonPath("$.requestId").exists());
  }
}
