package com.distributor.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

/** BE-1.04: SMS code login for retailers (shop host) and phone-login staff (staff host). */
class OtpIntegrationTest extends IntegrationTest {

  @Test
  void retailerSignsInWithSmsCode() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    String phone = Fixtures.uniquePhone();
    Fixtures.Retailer retailer = fixtures.retailer(t, phone);

    String challenge = requestCode(t.shopHost(), "/api/v1/portal/auth/otp", phone);
    MvcResult result =
        mvc.perform(
                withJson(
                    on(t.shopHost(), post("/api/v1/portal/auth/otp/verify")),
                    "{\"challengeId\":\""
                        + challenge
                        + "\",\"code\":\""
                        + sms.lastCode(phone)
                        + "\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.user.userType").value("RETAILER"))
            .andExpect(jsonPath("$.user.retailerId").value(retailer.retailerId().toString()))
            .andReturn();
    assertThat(result.getResponse().getCookie("__Host-rt")).isNotNull();
  }

  @Test
  void wrongCodeCountsAttemptsAndLocksAfterFive() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    String phone = Fixtures.uniquePhone();
    fixtures.retailer(t, phone);
    String challenge = requestCode(t.shopHost(), "/api/v1/portal/auth/otp", phone);
    String right = sms.lastCode(phone);
    String wrong = right.equals("000000") ? "111111" : "000000";
    for (int i = 0; i < 4; i++) {
      mvc.perform(
              withJson(
                  on(t.shopHost(), post("/api/v1/portal/auth/otp/verify")),
                  verify(challenge, wrong)))
          .andExpect(status().isUnauthorized())
          .andExpect(jsonPath("$.code").value("OTP_INVALID"));
    }
    mvc.perform(
        withJson(
            on(t.shopHost(), post("/api/v1/portal/auth/otp/verify")), verify(challenge, wrong)));
    mvc.perform(
            withJson(
                on(t.shopHost(), post("/api/v1/portal/auth/otp/verify")), verify(challenge, right)))
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("OTP_TOO_MANY_ATTEMPTS"));
  }

  @Test
  void resendWaitsSixtySecondsAndCodesExpireAfterFiveMinutes() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    String phone = Fixtures.uniquePhone();
    fixtures.retailer(t, phone);
    String challenge = requestCode(t.shopHost(), "/api/v1/portal/auth/otp", phone);
    mvc.perform(
            withJson(
                on(t.shopHost(), post("/api/v1/portal/auth/otp/request")),
                "{\"phone\":\"" + phone + "\"}"))
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("OTP_RESEND_TOO_SOON"));
    String code = sms.lastCode(phone);
    clock.advance(Duration.ofMinutes(6));
    mvc.perform(
            withJson(
                on(t.shopHost(), post("/api/v1/portal/auth/otp/verify")), verify(challenge, code)))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.code").value("OTP_EXPIRED"));
  }

  @Test
  void phoneLoginStaffUsesTheStaffHost() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    String phone = Fixtures.uniquePhone();
    fixtures.phoneStaff(t, phone, "DELIVERY_STAFF");
    String challenge = requestCode(t.staffHost(), "/api/v1/auth/otp", phone);
    mvc.perform(
            withJson(
                on(t.staffHost(), post("/api/v1/auth/otp/verify")),
                verify(challenge, sms.lastCode(phone))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.user.roles[0]").value("DELIVERY_STAFF"));
  }

  @Test
  void unknownPhoneGetsTheSameAnswerButNoSms() throws Exception {
    Fixtures.Tenant t = fixtures.tenant();
    mvc.perform(
            withJson(
                on(t.shopHost(), post("/api/v1/portal/auth/otp/request")),
                "{\"phone\":\"" + Fixtures.uniquePhone() + "\"}"))
        .andExpect(status().isAccepted())
        .andExpect(jsonPath("$.challengeId").exists());
    assertThat(sms.sent()).isEmpty();
  }

  private String requestCode(String host, String base, String phone) throws Exception {
    MvcResult result =
        mvc.perform(withJson(on(host, post(base + "/request")), "{\"phone\":\"" + phone + "\"}"))
            .andExpect(status().isAccepted())
            .andReturn();
    return body(result).get("challengeId").asString();
  }

  private static String verify(String challenge, String code) {
    return "{\"challengeId\":\"" + challenge + "\",\"code\":\"" + code + "\"}";
  }
}
