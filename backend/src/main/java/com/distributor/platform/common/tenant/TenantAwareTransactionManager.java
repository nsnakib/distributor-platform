package com.distributor.platform.common.tenant;

import jakarta.persistence.EntityManagerFactory;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.Optional;
import javax.sql.DataSource;
import org.springframework.jdbc.datasource.ConnectionHolder;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Database design 4.4: the first statement of every transaction sets the tenant, user and request
 * with set_config(..., true), which is transaction-local (safe with pooling and PgBouncer
 * transaction mode). Without a tenant context nothing is set and RLS returns no rows (fail closed).
 */
public final class TenantAwareTransactionManager extends JpaTransactionManager {

  private static final long serialVersionUID = 1L;
  private static final String SQL =
      "SELECT set_config('app.tenant_id', ?, true), set_config('app.user_id', ?, true),"
          + " set_config('app.request_id', ?, true)";

  public TenantAwareTransactionManager(EntityManagerFactory emf, DataSource dataSource) {
    super(emf);
    setDataSource(dataSource);
  }

  @Override
  protected void doBegin(Object transaction, TransactionDefinition definition) {
    super.doBegin(transaction, definition);
    Optional<TenantContext.Values> context = TenantContext.current();
    if (context.isEmpty()) {
      return;
    }
    DataSource dataSource = getDataSource();
    ConnectionHolder holder =
        dataSource == null
            ? null
            : (ConnectionHolder) TransactionSynchronizationManager.getResource(dataSource);
    if (holder == null) {
      throw new TransactionSystemException(
          "No JDBC connection bound; cannot set the tenant context");
    }
    TenantContext.Values values = context.get();
    Connection connection = holder.getConnection();
    try (PreparedStatement statement = connection.prepareStatement(SQL)) {
      statement.setString(1, values.tenantId().toString());
      statement.setString(2, values.userId() == null ? "" : values.userId().toString());
      statement.setString(3, values.requestId() == null ? "" : values.requestId());
      statement.execute();
    } catch (SQLException e) {
      throw new TransactionSystemException("Could not set the tenant context", e);
    }
  }
}
