package com.distributor.platform.support;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.common.security.RateLimiter;
import com.distributor.platform.console.infrastructure.TotpSecretCipher;
import jakarta.servlet.http.Cookie;
import java.nio.file.Path;
import java.util.Map;
import java.util.Objects;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Base of every integration test (BE-0.05): one PostgreSQL 18 container per test run, set up
 * exactly like a cell (database/bootstrap roles, then every Flyway migration as migrator); the
 * application connects as the unprivileged app role, so row-level security is really enforced.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestBeans.class)
public abstract class IntegrationTest {

  private static final Path BOOTSTRAP =
      Path.of("../database/bootstrap").toAbsolutePath().normalize();
  private static final String SUPERUSER_PASSWORD = "postgres-test";

  @SuppressWarnings("resource") // one container for the whole run; Testcontainers' reaper stops it
  protected static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer("postgres:18")
          .withUsername("postgres")
          .withPassword(SUPERUSER_PASSWORD)
          .withDatabaseName("postgres")
          .withEnv(
              Map.of(
                  "DB_NAME", "distributor",
                  "MIGRATOR_PASSWORD", "migrator-test",
                  "APP_PASSWORD", "app-test",
                  "OUTBOX_RELAY_PASSWORD", "outbox-test",
                  "MAINTENANCE_PASSWORD", "maintenance-test",
                  "PLATFORM_CONSOLE_PASSWORD", "console-test"))
          .withCopyFileToContainer(
              MountableFile.forHostPath(BOOTSTRAP.resolve("cell-roles.sql")),
              "/bootstrap/cell-roles.sql")
          .withCopyFileToContainer(
              MountableFile.forHostPath(BOOTSTRAP.resolve("cell-database.sql")),
              "/bootstrap/cell-database.sql")
          .withCopyFileToContainer(
              MountableFile.forHostPath(BOOTSTRAP.resolve("docker-init.sh"), 0755),
              "/docker-entrypoint-initdb.d/10-cell.sh")
          .withCommand(
              "postgres",
              "-c",
              "shared_preload_libraries=pg_stat_statements",
              "-c",
              "max_connections=200",
              "-c",
              "fsync=off");

  static {
    POSTGRES.start();
    Flyway.configure()
        .dataSource(url(), "migrator", "migrator-test")
        .schemas("core")
        .defaultSchema("core")
        .locations("classpath:db/migration")
        .load()
        .migrate();
  }

  protected static String url() {
    return "jdbc:postgresql://"
        + POSTGRES.getHost()
        + ":"
        + POSTGRES.getMappedPort(5432)
        + "/distributor";
  }

  @DynamicPropertySource
  static void database(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", IntegrationTest::url);
    registry.add("spring.datasource.username", () -> "app");
    registry.add("spring.datasource.password", () -> "app-test");
    registry.add("app.console-datasource.url", IntegrationTest::url);
    registry.add("app.console-datasource.username", () -> "platform_console");
    registry.add("app.console-datasource.password", () -> "console-test");
  }

  /** A browser session: access token plus the two cookies. */
  public record Session(String accessToken, Cookie refresh, Cookie csrf) {
    public String bearer() {
      return "Bearer " + accessToken;
    }
  }

  @Autowired protected MockMvc mvc;
  @Autowired protected JsonMapper json;
  @Autowired protected MutableClock clock;
  @Autowired protected RecordingSms sms;
  @Autowired protected RecordingEmail email;
  @Autowired private RateLimiter rateLimiter;
  @Autowired private PasswordHasher hasher;
  @Autowired private TotpSecretCipher cipher;
  protected Fixtures fixtures;

  @BeforeEach
  void resetSharedState() {
    rateLimiter.reset();
    clock.reset();
    sms.clear();
    email.clear();
    fixtures = new Fixtures(url(), "postgres", SUPERUSER_PASSWORD, hasher, cipher);
  }

  /** A request as a browser on that host sends it: Host, same-origin Origin, HTTPS. */
  protected static MockHttpServletRequestBuilder on(
      String host, MockHttpServletRequestBuilder request) {
    return request
        .header("Host", host)
        .header("Origin", "https://" + host)
        .secure(true)
        .with(r -> {
          r.setServerName(host);
          r.setRemoteAddr("10.0.0.1");
          return r;
        });
  }

  protected static MockHttpServletRequestBuilder withJson(
      MockHttpServletRequestBuilder request, String body) {
    return request.contentType(MediaType.APPLICATION_JSON).content(body);
  }

  protected JsonNode body(MvcResult result) throws Exception {
    return json.readTree(result.getResponse().getContentAsString());
  }

  protected Session login(String host, String emailAddress, String password) throws Exception {
    MvcResult result =
        mvc.perform(
                withJson(
                    on(host, post("/api/v1/auth/login")),
                    "{\"email\":\"" + emailAddress + "\",\"password\":\"" + password + "\"}"))
            .andExpect(status().isOk())
            .andReturn();
    return session(result);
  }

  protected Session session(MvcResult result) throws Exception {
    return new Session(
        body(result).get("accessToken").asString(),
        Objects.requireNonNull(result.getResponse().getCookie("__Host-rt"), "refresh cookie"),
        Objects.requireNonNull(result.getResponse().getCookie("__Host-csrf"), "csrf cookie"));
  }

  /** A signed-in user of a staff host: creates the user and logs in. */
  public record Staff(Fixtures.Tenant tenant, Session session) {
    public MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder request) {
      return on(tenant.staffHost(), request).header("Authorization", session.bearer());
    }

    public MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder request, String json) {
      return withJson(as(request), json);
    }
  }

  protected Staff staff(Fixtures.Tenant tenant, String name, String... roles) throws Exception {
    String email = name + "@" + tenant.slug() + ".test";
    fixtures.staff(tenant, email, "staff password 12345", roles);
    return new Staff(tenant, login(tenant.staffHost(), email, "staff password 12345"));
  }

  protected MockHttpServletRequestBuilder refresh(String host, Session session) {
    return on(host, post("/api/v1/auth/refresh"))
        .cookie(session.refresh(), session.csrf())
        .header("X-CSRF-Token", session.csrf().getValue());
  }
}
