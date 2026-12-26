package com.distributor.platform.common;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.IntegrationTest;
import org.junit.jupiter.api.Test;

/** BE-9.03 (ASVS V14.4): every API response carries the hardening headers. */
class SecurityHeadersIntegrationTest extends IntegrationTest {

  @Test
  void apiResponsesCarryHardeningHeaders() throws Exception {
    mvc.perform(on("anything.app.test", get("/api/v1/meta/version")))
        .andExpect(status().isOk())
        .andExpect(header().string("X-Content-Type-Options", "nosniff"))
        .andExpect(header().string("Referrer-Policy", "no-referrer"))
        .andExpect(header().string("Cross-Origin-Opener-Policy", "same-origin"))
        .andExpect(header().string("Cross-Origin-Resource-Policy", "same-site"))
        .andExpect(
            header().string("Permissions-Policy", "geolocation=(), camera=(), microphone=()"))
        .andExpect(
            header()
                .string("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"));
  }

  @Test
  void oversizedJsonBodyIsRefusedBeforeParsing() throws Exception {
    String big = "{\"phone\":\"" + "1".repeat(2 * 1024 * 1024) + "\"}";
    mvc.perform(withJson(on(fixtures.tenant().staffHost(), post("/api/v1/auth/login")), big))
        .andExpect(status().isContentTooLarge())
        .andExpect(jsonPath("$.code").value("PAYLOAD_TOO_LARGE"));
  }
}
