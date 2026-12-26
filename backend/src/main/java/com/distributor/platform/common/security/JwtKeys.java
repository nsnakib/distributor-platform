package com.distributor.platform.common.security;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.jwk.Curve;
import com.nimbusds.jose.jwk.ECKey;
import com.nimbusds.jose.jwk.JWK;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.KeyUse;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import java.text.ParseException;
import java.util.List;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * An ES256 key set: the first key signs, every key verifies, so a new key is added in front and the
 * old one is kept until its tokens expire (kid rotation, BE-1.02).
 */
public final class JwtKeys {

  private final List<ECKey> keys;

  private JwtKeys(List<ECKey> keys) {
    if (keys.isEmpty()) {
      throw new IllegalArgumentException("A key set needs at least one key");
    }
    this.keys = List.copyOf(keys);
  }

  /**
   * Parses a JWKS with private P-256 keys; generates an ephemeral key only when allowed (local).
   */
  public static JwtKeys load(@Nullable String jwks, boolean generateIfMissing, String purpose) {
    if (jwks == null || jwks.isBlank()) {
      if (!generateIfMissing) {
        throw new IllegalStateException(
            "No signing keys for " + purpose + " tokens: set the JWKS (see tech stack section 11)");
      }
      return new JwtKeys(List.of(generate(purpose + "-dev")));
    }
    try {
      List<ECKey> parsed = JWKSet.parse(jwks).getKeys().stream().map(JWK::toECKey).toList();
      parsed.forEach(k -> {
        if (!k.isPrivate() || !Curve.P_256.equals(k.getCurve()) || k.getKeyID() == null) {
          throw new IllegalStateException(
              "Every " + purpose + " key must be a private P-256 key with a kid");
        }
      });
      return new JwtKeys(parsed);
    } catch (ParseException e) {
      throw new IllegalStateException("Invalid JWKS for " + purpose + " tokens", e);
    }
  }

  public static ECKey generate(String kid) {
    try {
      return new ECKeyGenerator(Curve.P_256).keyUse(KeyUse.SIGNATURE).keyID(kid).generate();
    } catch (JOSEException e) {
      throw new IllegalStateException(e);
    }
  }

  public ECKey signingKey() {
    return keys.get(0);
  }

  public Optional<ECKey> byKid(@Nullable String kid) {
    return keys.stream().filter(k -> k.getKeyID().equals(kid)).findFirst();
  }

  /** The public keys, as served at /.well-known/jwks.json. */
  public JWKSet publicSet() {
    return new JWKSet(keys.stream().map(k -> (JWK) k.toPublicJWK()).toList());
  }
}
