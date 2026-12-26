package com.distributor.platform.common.tenant;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Single-cell TenantDirectory over core.resolve_tenant (a narrow SECURITY DEFINER function: app
 * cannot read tenants before a tenant context exists). Cached 30 s, so a suspension takes effect in
 * other instances within 30 s.
 */
@Component
final class JdbcTenantDirectory implements TenantDirectory {

  private final JdbcClient jdbc;
  private final TransactionTemplate readOnly;
  private final Cache<String, Optional<TenantInfo>> cache =
      Caffeine.newBuilder().expireAfterWrite(Duration.ofSeconds(30)).maximumSize(10_000).build();

  JdbcTenantDirectory(JdbcClient jdbc, PlatformTransactionManager transactions) {
    this.jdbc = jdbc;
    this.readOnly = new TransactionTemplate(transactions);
    this.readOnly.setReadOnly(true);
  }

  @Override
  public Optional<TenantInfo> findBySlug(String slug) {
    return cache.get(slug, this::load);
  }

  @Override
  public void evict(String slug) {
    cache.invalidate(slug);
  }

  private Optional<TenantInfo> load(String slug) {
    Optional<TenantInfo> found =
        readOnly.execute(status ->
            jdbc.sql(
                    "SELECT id, subdomain, name, status, cell_id, time_zone, default_currency, locale"
                        + " FROM core.resolve_tenant(:slug)")
                .param("slug", slug)
                .query((rs, i) ->
                    new TenantInfo(
                        rs.getObject("id", java.util.UUID.class),
                        rs.getString("subdomain"),
                        rs.getString("name"),
                        rs.getString("status"),
                        rs.getString("cell_id"),
                        rs.getString("time_zone"),
                        rs.getString("default_currency"),
                        rs.getString("locale")))
                .optional());
    return found == null ? Optional.empty() : found;
  }
}
