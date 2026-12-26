package com.distributor.platform.auth.domain;

import com.distributor.platform.common.security.Role;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serial;
import java.io.Serializable;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** One role of a user (core.user_roles). */
@Entity
@Table(name = "user_roles", schema = "core")
@IdClass(UserRole.Key.class)
public class UserRole {

  /** Composite key. */
  public record Key(UUID tenantId, UUID userId, Role role) implements Serializable {
    @Serial private static final long serialVersionUID = 1L;
  }

  @Id
  @Column(name = "tenant_id", nullable = false, updatable = false)
  private UUID tenantId;

  @Id
  @Column(name = "user_id", nullable = false, updatable = false)
  private UUID userId;

  @Id
  @Enumerated(EnumType.STRING)
  @Column(name = "role", nullable = false, updatable = false)
  private Role role;

  @Column(name = "created_by", updatable = false)
  private @Nullable UUID createdBy;

  /** For JPA. */
  @SuppressWarnings("NullAway.Init")
  protected UserRole() {}

  public UserRole(UUID tenantId, UUID userId, Role role, @Nullable UUID createdBy) {
    this.tenantId = tenantId;
    this.userId = userId;
    this.role = role;
    this.createdBy = createdBy;
  }

  public UUID userId() {
    return userId;
  }

  public Role role() {
    return role;
  }
}
