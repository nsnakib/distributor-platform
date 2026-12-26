package com.distributor.platform.masterdata;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.console.infrastructure.ConsoleDatabase;
import com.distributor.platform.devseed.SyntheticTenantSeeder;
import com.distributor.platform.stock.application.StockService;
import com.distributor.platform.support.IntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;

/**
 * The synthetic tenant seeder builds usable, ledger-consistent tenants and is safe to run twice.
 */
class SyntheticTenantSeederTest extends IntegrationTest {

  @Autowired private JdbcClient jdbc;
  @Autowired private PlatformTransactionManager transactions;
  @Autowired private ConsoleDatabase console;
  @Autowired private PasswordHasher hasher;
  @Autowired private AppProperties properties;
  @Autowired private StockService stock;

  @Test
  void seedsUsableTenantsOnceAndOnlyTopsUpOnRerun() throws Exception {
    SyntheticTenantSeeder seeder =
        new SyntheticTenantSeeder(jdbc, transactions, console, hasher, properties, stock, 0);
    long before =
        fixtures
            .superuser()
            .sql("SELECT count(*) FROM core.tenants WHERE subdomain LIKE 'synthetic-%'")
            .query(Long.class)
            .single();
    assertThat(seeder.seed(3) + before).isGreaterThanOrEqualTo(3);
    assertThat(seeder.seed(3)).as("second run creates nothing").isZero();

    var tenant =
        new com.distributor.platform.support.Fixtures.Tenant(
            fixtures
                .superuser()
                .sql("SELECT id FROM core.tenants WHERE subdomain = 'synthetic-001'")
                .query(java.util.UUID.class)
                .single(),
            "synthetic-001");
    Staff owner =
        new Staff(
            tenant,
            login(
                tenant.staffHost(),
                "owner@synthetic-001.local",
                SyntheticTenantSeeder.OWNER_PASSWORD));
    mvc.perform(owner.as(get("/api/v1/products")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(10));
    mvc.perform(owner.as(get("/api/v1/retailers")))
        .andExpect(jsonPath("$.items.length()").value(20));
    mvc.perform(owner.as(get("/api/v1/stock/balances")))
        .andExpect(jsonPath("$.items.length()").value(10))
        .andExpect(jsonPath("$.items[0].onHandBase").value(1200));
  }
}
