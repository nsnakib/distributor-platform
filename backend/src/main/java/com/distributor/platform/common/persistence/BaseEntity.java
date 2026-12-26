package com.distributor.platform.common.persistence;

import com.distributor.platform.common.id.Ids;
import jakarta.persistence.Column;
import jakarta.persistence.Id;
import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Transient;
import java.util.UUID;
import org.springframework.data.domain.Persistable;

/**
 * Tenant-owned entity: UUIDv7 id assigned before insert, tenant_id from the tenant context (never
 * from a request). Implements Persistable so save() inserts without a SELECT first.
 */
@MappedSuperclass
public abstract class BaseEntity implements Persistable<UUID> {

  @Id
  @Column(name = "id", nullable = false, updatable = false)
  private UUID id;

  @Column(name = "tenant_id", nullable = false, updatable = false)
  private UUID tenantId;

  @Transient private boolean isNew;

  /** For JPA. */
  @SuppressWarnings("NullAway.Init")
  protected BaseEntity() {}

  protected BaseEntity(UUID tenantId) {
    this.id = Ids.newId();
    this.tenantId = tenantId;
    this.isNew = true;
  }

  @Override
  public UUID getId() {
    return id;
  }

  public UUID tenantId() {
    return tenantId;
  }

  @Override
  public boolean isNew() {
    return isNew;
  }

  @PostLoad
  @PostPersist
  void markNotNew() {
    this.isNew = false;
  }
}
