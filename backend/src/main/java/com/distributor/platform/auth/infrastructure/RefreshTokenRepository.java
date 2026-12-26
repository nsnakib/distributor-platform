package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.auth.domain.RefreshToken;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Refresh tokens of the current tenant. */
public interface RefreshTokenRepository extends JpaRepository<RefreshToken, UUID> {

  /** Locks the token row so two refreshes of the same token cannot both rotate it. */
  @Query(
      value = "SELECT * FROM core.refresh_tokens WHERE token_hash = :hash FOR UPDATE",
      nativeQuery = true)
  Optional<RefreshToken> lockByHash(@Param("hash") byte[] hash);

  @Query(
      value = "SELECT min(created_at) FROM core.refresh_tokens WHERE family_id = :family",
      nativeQuery = true)
  Optional<Instant> familyStart(@Param("family") UUID family);

  @Modifying
  @Query(
      value =
          "UPDATE core.refresh_tokens SET revoked_at = :now, revoked_reason = :reason, updated_at = now()"
              + " WHERE family_id = :family AND revoked_at IS NULL",
      nativeQuery = true)
  int revokeFamily(
      @Param("family") UUID family, @Param("reason") String reason, @Param("now") Instant now);

  /**
   * Revokes every session of a user except one (null keeps none); returns the affected families.
   */
  @Query(
      value =
          "WITH revoked AS (UPDATE core.refresh_tokens SET revoked_at = :now, revoked_reason = :reason, updated_at = now()"
              + " WHERE user_id = :user AND revoked_at IS NULL"
              + " AND (CAST(:keep AS uuid) IS NULL OR family_id <> CAST(:keep AS uuid)) RETURNING family_id)"
              + " SELECT DISTINCT family_id FROM revoked",
      nativeQuery = true)
  List<UUID> revokeAllOfUser(
      @Param("user") UUID user,
      @Param("reason") String reason,
      @Param("now") Instant now,
      @Param("keep") UUID keep);

  @Query(
      value =
          "SELECT count(*) > 0 FROM core.refresh_tokens WHERE family_id = :family AND revoked_at IS NULL",
      nativeQuery = true)
  boolean familyActive(@Param("family") UUID family);
}
