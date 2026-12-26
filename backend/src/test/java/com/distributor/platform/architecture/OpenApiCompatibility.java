package com.distributor.platform.architecture;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

/**
 * Finds changes to an OpenAPI document that can break an existing client: removed operations,
 * parameters, response properties or request enum values, new required inputs, and changed types.
 * Additions that clients can ignore (new operations, optional request fields, new response
 * properties) are allowed.
 */
final class OpenApiCompatibility {

  private static final Set<String> METHODS = Set.of("get", "post", "put", "patch", "delete");

  private final Map<String, Object> baseline;
  private final Map<String, Object> current;
  private final List<String> breaks = new ArrayList<>();
  private final Set<String> active = new HashSet<>();

  private OpenApiCompatibility(Map<String, Object> baseline, Map<String, Object> current) {
    this.baseline = baseline;
    this.current = current;
  }

  static Map<String, Object> parse(String yaml) {
    return new Yaml(new SafeConstructor(new LoaderOptions())).load(yaml);
  }

  /** Every breaking change found, each as one readable line; empty when compatible. */
  static List<String> breakingChanges(Map<String, Object> baseline, Map<String, Object> current) {
    OpenApiCompatibility check = new OpenApiCompatibility(baseline, current);
    check.compare();
    return check.breaks;
  }

  private void compare() {
    Map<String, Object> oldPaths = map(baseline.get("paths"));
    Map<String, Object> newPaths = map(current.get("paths"));
    for (var path : oldPaths.entrySet()) {
      Map<String, Object> newPath = map(newPaths.get(path.getKey()));
      for (var operation : map(path.getValue()).entrySet()) {
        if (!METHODS.contains(operation.getKey())) {
          continue;
        }
        String name = operation.getKey().toUpperCase(Locale.ROOT) + " " + path.getKey();
        Map<String, Object> newOp = map(newPath.get(operation.getKey()));
        if (newOp.isEmpty()) {
          breaks.add(name + ": operation removed");
          continue;
        }
        Map<String, Object> oldOp = map(operation.getValue());
        compareParameters(
            name,
            parameters(map(path.getValue()), oldOp, baseline),
            parameters(newPath, newOp, current));
        compareRequest(name, oldOp, newOp);
        compareResponses(name, oldOp, newOp);
      }
    }
  }

  // ------------------------------------------------------------ parameters

  private void compareParameters(
      String name,
      Map<String, Map<String, Object>> before,
      Map<String, Map<String, Object>> after) {
    for (var parameter : before.entrySet()) {
      if (!after.containsKey(parameter.getKey())) {
        breaks.add(name + ": parameter " + parameter.getKey() + " removed");
      } else {
        compareSchema(
            name + " parameter " + parameter.getKey(),
            schemaOf(parameter.getValue()),
            schemaOf(after.get(parameter.getKey())),
            true,
            new HashSet<>());
      }
    }
    for (var parameter : after.entrySet()) {
      if (!before.containsKey(parameter.getKey())
          && Boolean.TRUE.equals(parameter.getValue().get("required"))) {
        breaks.add(name + ": new required parameter " + parameter.getKey());
      }
      if (before.containsKey(parameter.getKey())
          && Boolean.TRUE.equals(parameter.getValue().get("required"))
          && !Boolean.TRUE.equals(before.get(parameter.getKey()).get("required"))) {
        breaks.add(name + ": parameter " + parameter.getKey() + " became required");
      }
    }
  }

  private Map<String, Map<String, Object>> parameters(
      Map<String, Object> path, Map<String, Object> operation, Map<String, Object> document) {
    Map<String, Map<String, Object>> out = new LinkedHashMap<>();
    for (Object source : List.of(list(path.get("parameters")), list(operation.get("parameters")))) {
      for (Object item : (List<?>) source) {
        Map<String, Object> parameter = resolve(map(item), document);
        out.put(parameter.get("in") + ":" + parameter.get("name"), parameter);
      }
    }
    return out;
  }

  private static Map<String, Object> schemaOf(Map<String, Object> parameter) {
    return map(parameter.get("schema"));
  }

  // ------------------------------------------------------------ bodies

  private void compareRequest(String name, Map<String, Object> oldOp, Map<String, Object> newOp) {
    Map<String, Object> before = jsonBody(map(oldOp.get("requestBody")), baseline);
    Map<String, Object> after = jsonBody(map(newOp.get("requestBody")), current);
    if (before.isEmpty()) {
      return;
    }
    if (after.isEmpty()) {
      breaks.add(name + ": request body removed");
      return;
    }
    compareSchema(name + " request", before, after, true, new HashSet<>());
  }

  private void compareResponses(String name, Map<String, Object> oldOp, Map<String, Object> newOp) {
    Map<String, Object> oldResponses = map(oldOp.get("responses"));
    Map<String, Object> newResponses = map(newOp.get("responses"));
    for (var response : oldResponses.entrySet()) {
      String status = String.valueOf(response.getKey());
      if (!status.startsWith("2")) {
        continue;
      }
      if (!newResponses.containsKey(response.getKey())) {
        breaks.add(name + ": response " + status + " removed");
        continue;
      }
      Map<String, Object> before = jsonBody(map(response.getValue()), baseline);
      Map<String, Object> after = jsonBody(map(newResponses.get(response.getKey())), current);
      if (!before.isEmpty()) {
        if (after.isEmpty()) {
          breaks.add(name + ": response " + status + " body removed");
        } else {
          compareSchema(name + " response " + status, before, after, false, new HashSet<>());
        }
      }
    }
  }

  private static Map<String, Object> jsonBody(
      Map<String, Object> holder, Map<String, Object> document) {
    Map<String, Object> resolved = resolve(holder, document);
    Map<String, Object> content = map(resolved.get("content"));
    for (var entry : content.entrySet()) {
      if (entry.getKey().startsWith("application/json")) {
        return map(map(entry.getValue()).get("schema"));
      }
    }
    return Map.of();
  }

  // ------------------------------------------------------------ schemas

  /**
   * Compares two schemas. For a request ("input") the new schema must accept everything the old one
   * did; for a response the new schema must still promise everything the old one did.
   */
  private void compareSchema(
      String where,
      Map<String, Object> before,
      Map<String, Object> after,
      boolean input,
      Set<String> seen) {
    String key = where + "|" + before.get("$ref") + "|" + after.get("$ref");
    if (!seen.add(key) || seen.size() > 5000) {
      return;
    }
    // A schema that contains itself (a category tree) is compared once per path, not forever.
    String pair = before.get("$ref") + "|" + after.get("$ref");
    boolean tracked = before.get("$ref") != null && after.get("$ref") != null;
    if (tracked && !active.add(pair)) {
      return;
    }
    try {
      compareResolved(where, before, after, input, seen);
    } finally {
      if (tracked) {
        active.remove(pair);
      }
    }
  }

  private void compareResolved(
      String where,
      Map<String, Object> before,
      Map<String, Object> after,
      boolean input,
      Set<String> seen) {
    Map<String, Object> oldSchema = resolveSchema(before, baseline);
    Map<String, Object> newSchema = resolveSchema(after, current);
    if (oldSchema.isEmpty() || newSchema.isEmpty()) {
      return;
    }
    if (!Objects.equals(oldSchema.get("type"), newSchema.get("type"))
        && oldSchema.get("type") != null) {
      breaks.add(
          where + ": type changed from " + oldSchema.get("type") + " to " + newSchema.get("type"));
      return;
    }
    List<?> oldEnum = list(oldSchema.get("enum"));
    List<?> newEnum = list(newSchema.get("enum"));
    if (!oldEnum.isEmpty()) {
      if (input && !newEnum.isEmpty() && !newEnum.containsAll(oldEnum)) {
        breaks.add(where + ": enum values removed " + without(oldEnum, newEnum));
      }
      if (!input && !newEnum.isEmpty() && !oldEnum.containsAll(newEnum)) {
        breaks.add(where + ": response enum gained values " + without(newEnum, oldEnum));
      }
    }
    Map<String, Object> oldProperties = map(oldSchema.get("properties"));
    Map<String, Object> newProperties = map(newSchema.get("properties"));
    Set<?> oldRequired = new HashSet<>(list(oldSchema.get("required")));
    Set<?> newRequired = new HashSet<>(list(newSchema.get("required")));
    for (var property : oldProperties.entrySet()) {
      if (!newProperties.containsKey(property.getKey())) {
        breaks.add(where + ": property " + property.getKey() + " removed");
        continue;
      }
      if (!input
          && oldRequired.contains(property.getKey())
          && !newRequired.contains(property.getKey())) {
        breaks.add(where + ": property " + property.getKey() + " is no longer always present");
      }
      compareSchema(
          where + "." + property.getKey(),
          map(property.getValue()),
          map(newProperties.get(property.getKey())),
          input,
          seen);
    }
    if (input) {
      for (Object required : newRequired) {
        if (!oldRequired.contains(required)) {
          breaks.add(where + ": new required property " + required);
        }
      }
    }
    if (oldSchema.containsKey("items") && newSchema.containsKey("items")) {
      compareSchema(
          where + "[]", map(oldSchema.get("items")), map(newSchema.get("items")), input, seen);
    }
  }

  private static List<?> without(List<?> from, List<?> remove) {
    List<Object> out = new ArrayList<>(from);
    out.removeAll(remove);
    return out;
  }

  // ------------------------------------------------------------ references

  private static Map<String, Object> resolveSchema(
      Map<String, Object> schema, Map<String, Object> document) {
    Map<String, Object> resolved = resolve(schema, document);
    // allOf is merged shallowly: properties and required are combined.
    List<?> parts = list(resolved.get("allOf"));
    if (parts.isEmpty()) {
      return resolved;
    }
    Map<String, Object> merged = new LinkedHashMap<>(resolved);
    Map<String, Object> properties = new LinkedHashMap<>(map(resolved.get("properties")));
    List<Object> required = new ArrayList<>(list(resolved.get("required")));
    for (Object part : parts) {
      Map<String, Object> inner = resolveSchema(map(part), document);
      properties.putAll(map(inner.get("properties")));
      required.addAll(list(inner.get("required")));
      if (!merged.containsKey("type") && inner.containsKey("type")) {
        merged.put("type", inner.get("type"));
      }
    }
    merged.put("properties", properties);
    merged.put("required", required);
    return merged;
  }

  private static Map<String, Object> resolve(
      Map<String, Object> node, Map<String, Object> document) {
    Map<String, Object> out = node;
    for (int hops = 0; out.get("$ref") instanceof String ref && hops < 20; hops++) {
      Object target = document;
      for (String part : ref.replaceFirst("^#/", "").split("/", -1)) {
        target = map(target).get(part);
      }
      out = map(target);
    }
    return out;
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> map(Object value) {
    return value instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
  }

  private static List<?> list(Object value) {
    return value instanceof List<?> l ? l : List.of();
  }
}
