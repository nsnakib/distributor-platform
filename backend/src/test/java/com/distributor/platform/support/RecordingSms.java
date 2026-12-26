package com.distributor.platform.support;

import com.distributor.platform.common.messaging.SmsSender;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Keeps sent SMS in memory instead of calling a gateway. */
public final class RecordingSms implements SmsSender {

  public record Sms(String phone, String text) {}

  private static final Pattern CODE = Pattern.compile("\\b(\\d{6})\\b");
  private final List<Sms> sent = new CopyOnWriteArrayList<>();

  @Override
  public Receipt send(String phoneE164, String text) {
    sent.add(new Sms(phoneE164, text));
    return new Receipt("test", "m" + sent.size());
  }

  public List<Sms> sent() {
    return List.copyOf(sent);
  }

  public void clear() {
    sent.clear();
  }

  /** The six-digit code of the last SMS to this phone. */
  public String lastCode(String phone) {
    for (int i = sent.size() - 1; i >= 0; i--) {
      Sms sms = sent.get(i);
      if (sms.phone().equals(phone)) {
        Matcher m = CODE.matcher(sms.text());
        if (m.find()) {
          return m.group(1);
        }
      }
    }
    throw new AssertionError("No SMS code sent to " + phone + "; sent: " + sent);
  }
}
