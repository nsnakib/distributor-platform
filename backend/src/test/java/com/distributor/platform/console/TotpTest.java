package com.distributor.platform.console;

import static org.assertj.core.api.Assertions.assertThat;

import com.distributor.platform.console.infrastructure.Totp;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class TotpTest {

  /** RFC 6238 appendix B secret "12345678901234567890" in Base32. */
  private static final String RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

  @Test
  void matchesTheRfc6238TestVectors() {
    assertThat(Totp.code(RFC_SECRET, Instant.ofEpochSecond(59))).isEqualTo("287082");
    assertThat(Totp.code(RFC_SECRET, Instant.ofEpochSecond(1111111109))).isEqualTo("081804");
    assertThat(Totp.code(RFC_SECRET, Instant.ofEpochSecond(1234567890))).isEqualTo("005924");
  }

  @Test
  void acceptsOneStepOfClockDriftButNoMore() {
    Instant now = Instant.ofEpochSecond(1_700_000_000);
    String previous = Totp.code(RFC_SECRET, now.minusSeconds(30));
    String old = Totp.code(RFC_SECRET, now.minusSeconds(90));
    assertThat(Totp.matchingStep(RFC_SECRET, previous, now)).isEqualTo(Totp.step(now) - 1);
    assertThat(Totp.matchingStep(RFC_SECRET, old, now)).isEqualTo(-1);
  }

  @Test
  void newSecretsAre160BitBase32() {
    assertThat(Totp.newSecret()).matches("^[A-Z2-7]{32}$");
  }
}
