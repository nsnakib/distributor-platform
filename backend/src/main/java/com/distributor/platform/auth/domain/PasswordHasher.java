package com.distributor.platform.auth.domain;

/** Password hashing port (Argon2id in infrastructure). */
public interface PasswordHasher {

  String hash(String password);

  boolean matches(String password, String hash);

  /** Spends the same time as a real check, for unknown users (no timing oracle). */
  void spendTime(String password);
}
