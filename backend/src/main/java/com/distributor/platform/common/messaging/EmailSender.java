package com.distributor.platform.common.messaging;

/** Outgoing e-mail (Mailpit locally). */
public interface EmailSender {

  void send(String to, String subject, String body);
}
