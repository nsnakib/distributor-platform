package com.distributor.platform.reporting;

import static org.assertj.core.api.Assertions.assertThat;

import com.distributor.platform.reporting.application.NotificationService;
import com.distributor.platform.support.IntegrationTest;
import java.util.Locale;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** ASVS review G15: payload text can never add lines to a rendered (e-mailed) subject or body. */
class NotificationRenderTest extends IntegrationTest {

  @Autowired private NotificationService notifications;

  @Test
  void lineBreaksInPayloadValuesAreFlattened() {
    var payload = json.createObjectNode().put("orderNo", "SO-1\r\nBcc: attacker@example.com");
    String body = notifications.render("ORDER_ON_HOLD", "body", payload, Locale.ENGLISH);
    assertThat(body)
        .doesNotContain("\r")
        .doesNotContain("\n")
        .isEqualTo("Order SO-1 Bcc: attacker@example.com is on hold and needs a decision.");
  }
}
