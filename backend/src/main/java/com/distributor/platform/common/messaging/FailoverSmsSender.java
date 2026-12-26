package com.distributor.platform.common.messaging;

import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.id.Ids;
import java.net.URI;
import java.net.http.HttpClient;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * Tries the primary gateway, then the fallback (D2). Each call has a short timeout. Locally both
 * point at the SMS sink container, which logs every message.
 */
@Component
final class FailoverSmsSender implements SmsSender {

  private static final Logger LOG = LoggerFactory.getLogger(FailoverSmsSender.class);

  private final RestClient client;
  private final URI primary;
  private final URI fallback;

  FailoverSmsSender(AppProperties properties, RestClient.Builder builder) {
    AppProperties.Sms sms = properties.sms();
    JdkClientHttpRequestFactory factory =
        new JdkClientHttpRequestFactory(
            HttpClient.newBuilder().connectTimeout(sms.timeout()).build());
    factory.setReadTimeout(sms.timeout());
    this.client = builder.requestFactory(factory).build();
    this.primary = sms.primaryUrl();
    this.fallback = sms.fallbackUrl();
  }

  @Override
  public Receipt send(String phoneE164, String text) {
    try {
      return post("primary", primary, phoneE164, text);
    } catch (RestClientException e) {
      LOG.warn("Primary SMS gateway failed, trying fallback: {}", e.getMessage());
    }
    try {
      return post("fallback", fallback, phoneE164, text);
    } catch (RestClientException e) {
      LOG.error("Both SMS gateways failed: {}", e.getMessage());
      throw new ApiException(ErrorCode.SMS_DELIVERY_FAILED);
    }
  }

  private Receipt post(String provider, URI url, String phone, String text) {
    String messageId = Ids.newId().toString();
    client
        .post()
        .uri(url)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("to", phone, "text", text, "messageId", messageId))
        .retrieve()
        .toBodilessEntity();
    return new Receipt(provider, messageId);
  }
}
