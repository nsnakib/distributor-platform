package com.distributor.platform.common.web;

import com.distributor.platform.common.config.AppProperties;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.info.BuildProperties;
import org.springframework.boot.info.GitProperties;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** GET /api/v1/meta/version (BE-0.05): anonymous, on every host. */
@RestController
public class VersionController {

  public static final String API_VERSION = "1.0.0";

  private final AppProperties properties;
  private final @Nullable BuildProperties build;
  private final @Nullable GitProperties git;

  public VersionController(
      AppProperties properties,
      ObjectProvider<BuildProperties> build,
      ObjectProvider<GitProperties> git) {
    this.properties = properties;
    this.build = build.getIfAvailable();
    this.git = git.getIfAvailable();
  }

  /** Response body. */
  public record VersionInfo(
      String apiVersion, String build, @Nullable String commit, String cell) {}

  @GetMapping("/api/v1/meta/version")
  public VersionInfo version() {
    String buildVersion = build == null || build.getVersion() == null ? "dev" : build.getVersion();
    String commit = git == null ? null : git.getShortCommitId();
    return new VersionInfo(API_VERSION, buildVersion, commit, properties.cell().id());
  }
}
