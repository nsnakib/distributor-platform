package com.distributor.platform.support;

import com.distributor.platform.common.messaging.EmailSender;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Keeps sent e-mail in memory instead of using SMTP. */
public final class RecordingEmail implements EmailSender {

  public record Mail(String to, String subject, String body) {}

  private static final Pattern TOKEN = Pattern.compile("#token=([A-Za-z0-9_-]+)");
  private final List<Mail> sent = new CopyOnWriteArrayList<>();

  @Override
  public void send(String to, String subject, String body) {
    sent.add(new Mail(to, subject, body));
  }

  public List<Mail> sent() {
    return List.copyOf(sent);
  }

  public void clear() {
    sent.clear();
  }

  /** The token from the link in the last e-mail to this address. */
  public String lastToken(String to) {
    for (int i = sent.size() - 1; i >= 0; i--) {
      Mail mail = sent.get(i);
      if (mail.to().equalsIgnoreCase(to)) {
        Matcher m = TOKEN.matcher(mail.body());
        if (m.find()) {
          return m.group(1);
        }
      }
    }
    throw new AssertionError("No link e-mailed to " + to + "; sent: " + sent);
  }
}
