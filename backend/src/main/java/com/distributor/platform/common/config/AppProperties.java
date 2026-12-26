package com.distributor.platform.common.config;

import java.net.URI;
import java.time.Duration;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** Cell-level configuration (tech stack section 11). Secrets come from the environment only. */
@ConfigurationProperties("app")
public record AppProperties(Cell cell, Hosts hosts, Security security, Sms sms, Mail mail) {

  /** This cell: token issuer and routing. */
  public record Cell(String id, String region, String issuer) {}

  /**
   * Host names. Staff: {slug}.{staffDomain}; portal: {slug}.{portalDomain}; platform: consoleHost.
   * publicScheme is the scheme browsers use (https in every deployed environment).
   */
  public record Hosts(
      String staffDomain,
      String portalDomain,
      String consoleHost,
      @DefaultValue("https") String publicScheme,
      @Nullable Integer staffPublicPort,
      @Nullable Integer portalPublicPort) {

    /** Browser origin of a tenant's staff app, for links in e-mails and SMS. */
    public String staffOrigin(String slug) {
      return publicScheme
          + "://"
          + slug
          + "."
          + staffDomain
          + (staffPublicPort == null ? "" : ":" + staffPublicPort);
    }

    /** Browser origin of a tenant's retailer portal. */
    public String portalOrigin(String slug) {
      return publicScheme
          + "://"
          + slug
          + "."
          + portalDomain
          + (portalPublicPort == null ? "" : ":" + portalPublicPort);
    }
  }

  /**
   * Keys and secrets. JWKS values are JSON Web Key Sets with private EC P-256 keys, current key
   * first.
   */
  public record Security(
      @Nullable String tenantJwks,
      @Nullable String platformJwks,
      @DefaultValue("false") boolean generateDevKeys,
      @DefaultValue("10m") Duration accessTokenTtl,
      @DefaultValue("5m") Duration platformAccessTokenTtl,
      String otpPepper,
      String totpEncryptionKey) {}

  /** SMS gateways: a local primary and an international fallback (D2). */
  public record Sms(URI primaryUrl, URI fallbackUrl, @DefaultValue("5s") Duration timeout) {}

  /** Outgoing e-mail. */
  public record Mail(String from) {}
}
