package com.distributor.platform.architecture;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * The published contract may grow but must not break clients (BE-2.05). The baseline is the last
 * accepted contract; after a deliberate, reviewed breaking change run {@code ./gradlew
 * refreshOpenApiBaseline}.
 */
class OpenApiBreakingChangeTest {

  private static String read(String resource) throws Exception {
    try (InputStream in = OpenApiBreakingChangeTest.class.getResourceAsStream(resource)) {
      assertThat(in).as(resource).isNotNull();
      return new String(in.readAllBytes(), StandardCharsets.UTF_8);
    }
  }

  @Test
  void theContractHasNoBreakingChangesSinceTheBaseline() throws Exception {
    Map<String, Object> baseline =
        OpenApiCompatibility.parse(read("/openapi/api-v1.baseline.yaml"));
    Map<String, Object> current = OpenApiCompatibility.parse(read("/openapi/api-v1.yaml"));
    assertThat(OpenApiCompatibility.breakingChanges(baseline, current))
        .as("breaking changes; if intended, run ./gradlew refreshOpenApiBaseline")
        .isEmpty();
  }

  // The checks below prove the gate itself: each edit is a break a client would feel.

  private static List<String> breaksAfter(String from, String to) throws Exception {
    String baselineText = read("/openapi/api-v1.baseline.yaml");
    assertThat(baselineText).contains(from);
    return OpenApiCompatibility.breakingChanges(
        OpenApiCompatibility.parse(baselineText),
        OpenApiCompatibility.parse(baselineText.replace(from, to)));
  }

  @Test
  void aRemovedResponsePropertyIsCaught() throws Exception {
    assertThat(
            breaksAfter(
                "        countryCode: { type: string, pattern: '^[A-Z]{2}$' }\n        timeZone: { type: string }",
                "        timeZone: { type: string }"))
        .anyMatch(b -> b.contains("countryCode") && b.contains("removed"));
  }

  @Test
  void aNewRequiredRequestFieldIsCaught() throws Exception {
    assertThat(
            breaksAfter(
                "      required: [code, name]\n      properties:\n        code: { type: string, pattern: '^[A-Za-z0-9._-]{1,32}$' }\n        name: { type: string, minLength: 1, maxLength: 200 }\n        parentId: { type: [string, 'null'], format: uuid, description: 'Top-level category",
                "      required: [code, name, parentId]\n      properties:\n        code: { type: string, pattern: '^[A-Za-z0-9._-]{1,32}$' }\n        name: { type: string, minLength: 1, maxLength: 200 }\n        parentId: { type: [string, 'null'], format: uuid, description: 'Top-level category"))
        .anyMatch(b -> b.contains("new required property parentId"));
  }

  @Test
  void aRemovedOperationIsCaught() throws Exception {
    String baselineText = read("/openapi/api-v1.baseline.yaml");
    Map<String, Object> current = OpenApiCompatibility.parse(baselineText);
    @SuppressWarnings("unchecked")
    Map<String, Object> paths = (Map<String, Object>) current.get("paths");
    paths.remove("/categories");
    assertThat(
            OpenApiCompatibility.breakingChanges(OpenApiCompatibility.parse(baselineText), current))
        .anyMatch(b -> b.startsWith("POST /categories") && b.contains("operation removed"));
  }

  @Test
  void aRemovedRequestEnumValueIsCaught() throws Exception {
    assertThat(
            breaksAfter(
                "enum: [categories, products, retailers, routes, price-lists, opening-stock, opening-balances]",
                "enum: [categories, products, retailers, routes, price-lists, opening-stock]"))
        .anyMatch(b -> b.contains("enum values removed"));
  }

  @Test
  void additionsAreAllowed() throws Exception {
    assertThat(
            breaksAfter(
                "        sortOrder: { type: integer, minimum: 0, maximum: 100000 }\n    CategoryPage:",
                "        sortOrder: { type: integer, minimum: 0, maximum: 100000 }\n        extra: { type: string }\n    CategoryPage:"))
        .isEmpty();
  }
}
