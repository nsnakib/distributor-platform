package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.auth.domain.PasswordResetToken;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Password reset tokens of the current tenant. */
public interface PasswordResetTokenRepository extends JpaRepository<PasswordResetToken, UUID> {

  @Query(
      value = "SELECT * FROM core.password_reset_tokens WHERE token_hash = :hash FOR UPDATE",
      nativeQuery = true)
  Optional<PasswordResetToken> lockByHash(@Param("hash") byte[] hash);
}
