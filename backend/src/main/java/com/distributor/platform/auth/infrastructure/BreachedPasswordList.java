package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.auth.domain.BreachedPasswords;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Rejects commonly breached passwords (API design 3.8). The bundled list is a starter; production
 * swaps in a full offline breach corpus behind the same interface.
 */
@Component
final class BreachedPasswordList implements BreachedPasswords {

  private final Set<String> passwords;

  BreachedPasswordList() {
    Set<String> loaded = new HashSet<>();
    try (BufferedReader reader =
        new BufferedReader(
            new InputStreamReader(
                new ClassPathResource("security/breached-passwords.txt").getInputStream(),
                StandardCharsets.UTF_8))) {
      reader
          .lines()
          .map(String::trim)
          .filter(l -> !l.isEmpty() && !l.startsWith("#"))
          .forEach(l -> loaded.add(l.toLowerCase(Locale.ROOT)));
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
    this.passwords = Set.copyOf(loaded);
  }

  @Override
  public boolean contains(String password) {
    return passwords.contains(password.toLowerCase(Locale.ROOT));
  }
}
