package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.auth.domain.Invitation;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Invitations of the current tenant. */
public interface InvitationRepository extends JpaRepository<Invitation, UUID> {

  @Query(
      value = "SELECT * FROM core.invitations WHERE token_hash = :hash FOR UPDATE",
      nativeQuery = true)
  Optional<Invitation> lockByTokenHash(@Param("hash") byte[] hash);

  @Query(value = "SELECT * FROM core.invitations WHERE token_hash = :hash", nativeQuery = true)
  Optional<Invitation> findByTokenHash(@Param("hash") byte[] hash);

  @Query(
      value =
          "SELECT count(*) > 0 FROM core.invitations WHERE accepted_at IS NULL AND revoked_at IS NULL"
              + " AND (email = CAST(:email AS citext) OR phone_e164 = :phone)",
      nativeQuery = true)
  boolean openExistsFor(@Param("email") String email, @Param("phone") String phone);
}
