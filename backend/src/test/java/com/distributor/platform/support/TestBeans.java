package com.distributor.platform.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/** Replaces the clock and the outgoing SMS and e-mail with test doubles. */
@TestConfiguration(proxyBeanMethods = false)
public class TestBeans {

  @Bean
  @Primary
  MutableClock testClock() {
    return new MutableClock();
  }

  @Bean
  @Primary
  RecordingSms recordingSms() {
    return new RecordingSms();
  }

  @Bean
  @Primary
  RecordingEmail recordingEmail() {
    return new RecordingEmail();
  }
}
