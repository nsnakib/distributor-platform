package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.BreachedPasswords;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** API design 3.8: at least 10 characters, not a known breached password, no composition rules. */
@Component
public class PasswordPolicy {

  public static final int MIN_LENGTH = 10;
  public static final int MAX_LENGTH = 200;
  private final BreachedPasswords breached;

  public PasswordPolicy(BreachedPasswords breached) {
    this.breached = breached;
  }

  public void check(String password, String pointer) {
    int length = password.codePointCount(0, password.length());
    String reason = null;
    if (length < MIN_LENGTH) {
      reason = "TOO_SHORT";
    } else if (length > MAX_LENGTH) {
      reason = "TOO_LONG";
    } else if (breached.contains(password)) {
      reason = "BREACHED";
    }
    if (reason != null) {
      throw new ApiException(
          ErrorCode.PASSWORD_POLICY_VIOLATION,
          null,
          Map.of("reason", reason, "minLength", MIN_LENGTH),
          List.of(FieldError.atPointer(pointer, "PASSWORD_" + reason, null)),
          null);
    }
  }
}
