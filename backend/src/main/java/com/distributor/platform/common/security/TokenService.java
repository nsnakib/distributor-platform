package com.distributor.platform.common.security;

import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.id.Ids;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jose.crypto.ECDSAVerifier;
import com.nimbusds.jose.jwk.ECKey;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.text.ParseException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

/**
 * Issues and verifies access tokens (API design 3.4): ES256, issued by this cell, audience per
 * surface. Tenant tokens and platform tokens use different key sets.
 */
@Component
public final class TokenService {

  /** Claims of a verified access token. */
  public record AccessClaims(
      UUID subject,
      String audience,
      @Nullable UUID tenantId,
      @Nullable String tenantSlug,
      List<Role> roles,
      UUID sessionId,
      @Nullable UUID retailerId,
      List<String> amr,
      Instant expiresAt) {}

  /** What to put in a new token. */
  public record Grant(
      UUID subject,
      String audience,
      @Nullable UUID tenantId,
      @Nullable String tenantSlug,
      List<Role> roles,
      UUID sessionId,
      @Nullable UUID retailerId,
      List<String> amr) {}

  private final JwtKeys tenantKeys;
  private final JwtKeys platformKeys;
  private final String issuer;
  private final String cellId;
  private final Duration accessTtl;
  private final Duration platformTtl;
  private final Clock clock;

  public TokenService(AppProperties properties, Clock clock) {
    AppProperties.Security security = properties.security();
    this.tenantKeys = JwtKeys.load(security.tenantJwks(), security.generateDevKeys(), "tenant");
    this.platformKeys =
        JwtKeys.load(security.platformJwks(), security.generateDevKeys(), "platform");
    this.issuer = properties.cell().issuer();
    this.cellId = properties.cell().id();
    this.accessTtl = security.accessTokenTtl();
    this.platformTtl = security.platformAccessTokenTtl();
    this.clock = clock;
  }

  public Duration ttlFor(String audience) {
    return "platform".equals(audience) ? platformTtl : accessTtl;
  }

  public String issue(Grant grant) {
    Instant now = clock.instant();
    JWTClaimsSet.Builder claims =
        new JWTClaimsSet.Builder()
            .issuer(issuer)
            .audience(grant.audience())
            .subject(grant.subject().toString())
            .issueTime(Date.from(now))
            .notBeforeTime(Date.from(now))
            .expirationTime(Date.from(now.plus(ttlFor(grant.audience()))))
            .jwtID(Ids.newId().toString())
            .claim("cell", cellId)
            .claim("roles", grant.roles().stream().map(Enum::name).toList())
            .claim("sid", grant.sessionId().toString())
            .claim("amr", grant.amr());
    if (grant.tenantId() != null) {
      claims.claim("tid", grant.tenantId().toString()).claim("tsl", grant.tenantSlug());
    }
    if (grant.retailerId() != null) {
      claims.claim("rid", grant.retailerId().toString());
    }
    ECKey key = keysFor(grant.audience()).signingKey();
    SignedJWT jwt =
        new SignedJWT(
            new JWSHeader.Builder(JWSAlgorithm.ES256)
                .keyID(key.getKeyID())
                .type(JOSEObjectType.JWT)
                .build(),
            claims.build());
    try {
      jwt.sign(new ECDSASigner(key));
    } catch (JOSEException e) {
      throw new IllegalStateException("Could not sign the access token", e);
    }
    return jwt.serialize();
  }

  /** Verifies signature, issuer, audience and expiry; codes per API design 3.10. */
  public AccessClaims verify(String token, String expectedAudience) {
    try {
      SignedJWT jwt = SignedJWT.parse(token);
      if (!JWSAlgorithm.ES256.equals(jwt.getHeader().getAlgorithm())) {
        throw invalid();
      }
      Optional<ECKey> key = keysFor(expectedAudience).byKid(jwt.getHeader().getKeyID());
      if (key.isEmpty() || !jwt.verify(new ECDSAVerifier(key.get().toECPublicKey()))) {
        throw invalid();
      }
      JWTClaimsSet claims = jwt.getJWTClaimsSet();
      if (!issuer.equals(claims.getIssuer())
          || claims.getAudience() == null
          || !claims.getAudience().contains(expectedAudience)
          || claims.getExpirationTime() == null
          || claims.getSubject() == null) {
        throw invalid();
      }
      Instant expiresAt = claims.getExpirationTime().toInstant();
      if (!expiresAt.isAfter(clock.instant())) {
        throw new ApiException(ErrorCode.AUTH_TOKEN_EXPIRED);
      }
      String sid = claims.getStringClaim("sid");
      if (sid == null) {
        throw invalid();
      }
      List<Role> roles = new ArrayList<>();
      List<String> roleClaims = claims.getStringListClaim("roles");
      if (roleClaims != null) {
        for (String role : roleClaims) {
          roles.add(Role.valueOf(role));
        }
      }
      List<String> amr = claims.getStringListClaim("amr");
      return new AccessClaims(
          UUID.fromString(claims.getSubject()),
          expectedAudience,
          uuidClaim(claims, "tid"),
          claims.getStringClaim("tsl"),
          List.copyOf(roles),
          UUID.fromString(sid),
          uuidClaim(claims, "rid"),
          amr == null ? List.of() : List.copyOf(amr),
          expiresAt);
    } catch (ParseException | JOSEException | IllegalArgumentException e) {
      throw invalid();
    }
  }

  public JwtKeys tenantKeys() {
    return tenantKeys;
  }

  private JwtKeys keysFor(String audience) {
    return "platform".equals(audience) ? platformKeys : tenantKeys;
  }

  private static @Nullable UUID uuidClaim(JWTClaimsSet claims, String name) throws ParseException {
    String value = claims.getStringClaim(name);
    return value == null ? null : UUID.fromString(value);
  }

  private static ApiException invalid() {
    return new ApiException(ErrorCode.AUTH_TOKEN_INVALID);
  }
}
