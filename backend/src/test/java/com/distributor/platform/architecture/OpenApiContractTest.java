package com.distributor.platform.architecture;

import static org.assertj.core.api.Assertions.assertThat;

import com.distributor.platform.support.IntegrationTest;
import java.io.InputStream;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

/**
 * The published contract (openapi/api-v1.yaml) and the running application expose exactly the same
 * operations, and every operation in the contract states its permission and idempotency.
 */
class OpenApiContractTest extends IntegrationTest {

  private static final Set<String> METHODS = Set.of("get", "post", "put", "patch", "delete");

  @Autowired
  @Qualifier("requestMappingHandlerMapping")
  private RequestMappingHandlerMapping mappings;

  @Test
  void contractAndCodeExposeTheSameOperations() throws Exception {
    Map<String, Object> spec = load();
    Set<String> inContract = new TreeSet<>();
    @SuppressWarnings("unchecked")
    Map<String, Map<String, Object>> paths = (Map<String, Map<String, Object>>) spec.get("paths");
    for (var path : paths.entrySet()) {
      for (var operation : path.getValue().entrySet()) {
        if (!METHODS.contains(operation.getKey())) {
          continue;
        }
        inContract.add(operation.getKey().toUpperCase(Locale.ROOT) + " /api/v1" + path.getKey());
        @SuppressWarnings("unchecked")
        Map<String, Object> op = (Map<String, Object>) operation.getValue();
        assertThat(op)
            .as(operation.getKey() + " " + path.getKey())
            .containsKeys("x-permission", "x-idempotency", "operationId");
      }
    }
    Set<String> inCode = new TreeSet<>();
    for (RequestMappingInfo info : mappings.getHandlerMethods().keySet()) {
      for (String pattern : info.getPatternValues()) {
        if (!pattern.startsWith("/api/v1/")) {
          continue;
        }
        for (var method : info.getMethodsCondition().getMethods()) {
          inCode.add(method.name() + " " + pattern);
        }
      }
    }
    assertThat(inCode).as("implemented operations").containsExactlyInAnyOrderElementsOf(inContract);
  }

  private static Map<String, Object> load() throws Exception {
    try (InputStream in = OpenApiContractTest.class.getResourceAsStream("/openapi/api-v1.yaml")) {
      return new Yaml(new SafeConstructor(new LoaderOptions())).load(in);
    }
  }
}
