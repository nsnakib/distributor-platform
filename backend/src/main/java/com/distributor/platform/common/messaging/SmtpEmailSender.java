package com.distributor.platform.common.messaging;

import com.distributor.platform.common.config.AppProperties;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

/** E-mail through Spring Mail (SMTP; the provider is configuration). */
@Component
final class SmtpEmailSender implements EmailSender {

  private final JavaMailSender mail;
  private final String from;

  SmtpEmailSender(JavaMailSender mail, AppProperties properties) {
    this.mail = mail;
    this.from = properties.mail().from();
  }

  @Override
  public void send(String to, String subject, String body) {
    SimpleMailMessage message = new SimpleMailMessage();
    message.setFrom(from);
    message.setTo(to);
    message.setSubject(subject);
    message.setText(body);
    mail.send(message);
  }
}
