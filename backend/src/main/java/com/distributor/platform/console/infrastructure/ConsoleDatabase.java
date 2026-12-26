package com.distributor.platform.console.infrastructure;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * The platform console's own small pool, connected as platform_console: it can read every tenant
 * row and the platform_admins table, which the app role cannot. Deliberately not a DataSource bean,
 * so Spring Boot's main DataSource, JPA and transaction setup stay untouched.
 */
@Component
public final class ConsoleDatabase implements DisposableBean {

  private final HikariDataSource dataSource;
  private final JdbcClient jdbc;

  public ConsoleDatabase(ConsoleDataSourceProperties properties) {
    HikariConfig config = new HikariConfig();
    config.setPoolName("console");
    config.setJdbcUrl(properties.url());
    config.setUsername(properties.username());
    config.setPassword(properties.password());
    config.setMaximumPoolSize(2);
    config.setMinimumIdle(0);
    config.setConnectionTimeout(3000);
    config.setInitializationFailTimeout(
        -1); // the staff API must start even if this role is unavailable
    this.dataSource = new HikariDataSource(config);
    this.jdbc = JdbcClient.create(dataSource);
  }

  public JdbcClient jdbc() {
    return jdbc;
  }

  @Override
  public void destroy() {
    dataSource.close();
  }
}
