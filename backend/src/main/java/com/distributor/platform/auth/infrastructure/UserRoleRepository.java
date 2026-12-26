package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.auth.domain.UserRole;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Role assignments. */
public interface UserRoleRepository extends JpaRepository<UserRole, UserRole.Key> {

  @Query("SELECT r FROM UserRole r WHERE r.userId = :userId ORDER BY r.role")
  List<UserRole> findByUser(@Param("userId") UUID userId);

  @Query("SELECT r FROM UserRole r WHERE r.userId IN :userIds")
  List<UserRole> findByUsers(@Param("userIds") Collection<UUID> userIds);

  @Modifying
  @Query("DELETE FROM UserRole r WHERE r.userId = :userId")
  void deleteByUser(@Param("userId") UUID userId);

  /** Active Owners, locked so two concurrent removals cannot both pass the last-Owner rule. */
  @Query(
      value =
          "SELECT u.id FROM core.users u JOIN core.user_roles r ON r.tenant_id = u.tenant_id AND r.user_id = u.id"
              + " WHERE r.role = 'OWNER' AND u.status = 'ACTIVE' FOR UPDATE OF u",
      nativeQuery = true)
  List<UUID> lockActiveOwners();
}
