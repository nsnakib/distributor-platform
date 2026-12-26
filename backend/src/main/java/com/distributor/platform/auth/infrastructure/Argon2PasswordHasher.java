package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.auth.domain.PasswordHasher;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Argon2id (Bouncy Castle) with OWASP parameters: 19 MiB memory, 2 iterations, 1 lane. Unknown
 * users are checked against a dummy hash so timing does not reveal which e-mails exist.
 */
@Component
final class Argon2PasswordHasher implements PasswordHasher {

  private final Argon2PasswordEncoder encoder = new Argon2PasswordEncoder(16, 32, 1, 19_456, 2);
  private final String dummyHash = encoder.encode("dummy-password-for-timing");

  @Override
  public String hash(String password) {
    String hash = encoder.encode(password);
    if (hash == null) {
      throw new IllegalStateException("Hashing failed");
    }
    return hash;
  }

  @Override
  public boolean matches(String password, String hash) {
    return encoder.matches(password, hash);
  }

  @Override
  public void spendTime(String password) {
    encoder.matches(password, dummyHash);
  }
}
