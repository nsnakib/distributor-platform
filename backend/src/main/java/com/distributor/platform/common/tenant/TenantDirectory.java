package com.distributor.platform.common.tenant;

import java.util.Optional;

/**
 * Maps a host slug to a tenant (database design 4.4). The MVP has one cell, so the implementation
 * reads this cell's database; at stage 2 it is backed by the global tenant directory.
 */
public interface TenantDirectory {

  Optional<TenantInfo> findBySlug(String slug);

  /** Drops any cached entry, e.g. after a status change in this instance. */
  void evict(String slug);
}
