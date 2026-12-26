package com.distributor.platform.common.messaging;

/** Outgoing SMS (D2): a local gateway with an international fallback. */
public interface SmsSender {

  /** Which provider accepted the message, and its id. */
  record Receipt(String provider, String messageId) {}

  /** Sends, or throws ApiException SMS_DELIVERY_FAILED when every provider failed. */
  Receipt send(String phoneE164, String text);
}
