package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.auth.domain.User;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Users of the current tenant (RLS limits every query to it). */
public interface UserRepository extends JpaRepository<User, UUID> {

  /** citext comparison: the cast keeps the lookup case-insensitive and on the unique index. */
  @Query(
      value =
          "SELECT * FROM core.users WHERE email = CAST(:email AS citext) AND user_type = 'STAFF'",
      nativeQuery = true)
  Optional<User> findStaffByEmail(@Param("email") String email);

  @Query(
      value =
          "SELECT * FROM core.users WHERE phone_e164 = :phone AND login_method = 'PHONE_OTP' AND user_type = :type",
      nativeQuery = true)
  Optional<User> findPhoneUser(@Param("phone") String phone, @Param("type") String userType);

  @Query(
      value = "SELECT count(*) > 0 FROM core.users WHERE email = CAST(:email AS citext)",
      nativeQuery = true)
  boolean existsByEmailIgnoreCase(@Param("email") String email);

  @Query(
      value = "SELECT count(*) > 0 FROM core.users WHERE phone_e164 = :phone",
      nativeQuery = true)
  boolean existsByPhone(@Param("phone") String phone);
}
