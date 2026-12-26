package com.distributor.platform.auth.domain;

/** How a user signs in (D46): exactly one method per user. */
public enum LoginMethod {
  EMAIL_PASSWORD,
  PHONE_OTP
}
