package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.auth.domain.OtpChallenge;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** OTP challenges of the current tenant. */
public interface OtpChallengeRepository extends JpaRepository<OtpChallenge, UUID> {

  @Query(
      value =
          "SELECT * FROM core.otp_challenges WHERE phone_e164 = :phone AND status = 'ACTIVE' FOR UPDATE",
      nativeQuery = true)
  Optional<OtpChallenge> lockActiveForPhone(@Param("phone") String phone);

  @Query(value = "SELECT * FROM core.otp_challenges WHERE id = :id FOR UPDATE", nativeQuery = true)
  Optional<OtpChallenge> lockById(@Param("id") UUID id);

  /** SMS sent to a phone since a time (each challenge counts its resends). */
  @Query(
      value =
          "SELECT coalesce(sum(send_count), 0) FROM core.otp_challenges WHERE phone_e164 = :phone AND created_at >= :since",
      nativeQuery = true)
  long sendsToPhoneSince(@Param("phone") String phone, @Param("since") Instant since);

  /** SMS sent by the tenant since a time, for the daily spend cap (D51). */
  @Query(
      value =
          "SELECT coalesce(sum(send_count), 0) FROM core.otp_challenges WHERE created_at >= :since AND user_id IS NOT NULL",
      nativeQuery = true)
  long sendsSince(@Param("since") Instant since);
}
