package com.distributor.platform.common.tenant;

import jakarta.persistence.EntityManagerFactory;
import javax.sql.DataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.transaction.PlatformTransactionManager;

/** Replaces Boot's transaction manager with the tenant-aware one (also used by JdbcClient). */
@Configuration(proxyBeanMethods = false)
public class PersistenceConfig {

  @Bean
  PlatformTransactionManager transactionManager(EntityManagerFactory emf, DataSource dataSource) {
    return new TenantAwareTransactionManager(emf, dataSource);
  }
}
