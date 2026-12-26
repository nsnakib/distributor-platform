package com.distributor.platform.fulfilment.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;

/** Request-body readers shared by the delivery, return and check-in services. */
final class Inputs {

  private Inputs() {}

  /** The body must be an object with only the allowed properties. */
  static void object(JsonNode body, String pointer, Set<String> allowed, List<FieldError> errors) {
    if (!body.isObject()) {
      errors.add(FieldError.atPointer(pointer, "INVALID_TYPE", "Send a JSON object."));
      return;
    }
    body.propertyNames().stream()
        .filter(name -> !allowed.contains(name))
        .forEach(name ->
            errors.add(
                FieldError.atPointer(
                    pointer + "/" + name, "UNKNOWN_FIELD", "This field does not exist.")));
  }

  static void throwIf(List<FieldError> errors) {
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
  }

  static @Nullable UUID uuid(JsonNode body, String name, String pointer, List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node != null && node.isString()) {
      try {
        return UUID.fromString(node.asString());
      } catch (IllegalArgumentException e) {
        // reported below
      }
    }
    errors.add(FieldError.atPointer(pointer + "/" + name, "INVALID_FORMAT", "Use an id."));
    return null;
  }

  /** A whole number of base units, zero or more; absent counts as zero when optional. */
  static long quantity(
      JsonNode body, String name, String pointer, boolean required, List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node == null || node.isNull()) {
      if (required) {
        errors.add(FieldError.atPointer(pointer + "/" + name, "REQUIRED", "Send a quantity."));
      }
      return 0;
    }
    if (!node.isIntegralNumber() || !node.canConvertToLong() || node.asLong() < 0) {
      errors.add(
          FieldError.atPointer(
              pointer + "/" + name, "INVALID_VALUE", "Use a whole number of zero or more."));
      return 0;
    }
    return node.asLong();
  }

  static @Nullable Instant instant(
      JsonNode body, String name, String pointer, boolean required, List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node == null || node.isNull()) {
      if (required) {
        errors.add(FieldError.atPointer(pointer + "/" + name, "REQUIRED", "Send a timestamp."));
      }
      return null;
    }
    if (node.isString()) {
      try {
        return java.time.OffsetDateTime.parse(node.asString()).toInstant();
      } catch (DateTimeParseException e) {
        // reported below
      }
    }
    errors.add(
        FieldError.atPointer(
            pointer + "/" + name, "INVALID_FORMAT", "Use a timestamp like 2026-12-16T05:02:11Z."));
    return null;
  }

  static @Nullable String text(
      JsonNode body,
      String name,
      String pointer,
      int maxLength,
      boolean required,
      List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node == null || node.isNull() || (node.isString() && node.asString().isBlank())) {
      if (required) {
        errors.add(FieldError.atPointer(pointer + "/" + name, "REQUIRED", "This is required."));
      }
      return null;
    }
    if (!node.isString() || node.asString().length() > maxLength) {
      errors.add(
          FieldError.atPointer(
              pointer + "/" + name, "LENGTH", "Use text of up to " + maxLength + " characters."));
      return null;
    }
    return node.asString().trim();
  }

  static @Nullable String choice(
      JsonNode body,
      String name,
      String pointer,
      Set<String> allowed,
      boolean required,
      List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node == null || node.isNull()) {
      if (required) {
        errors.add(FieldError.atPointer(pointer + "/" + name, "REQUIRED", "This is required."));
      }
      return null;
    }
    if (!node.isString() || !allowed.contains(node.asString())) {
      errors.add(
          FieldError.atPointer(
              pointer + "/" + name, "INVALID_VALUE", "Use one of " + new ArrayList<>(allowed)));
      return null;
    }
    return node.asString();
  }

  /** The array at the name, or null (and an error) when it is missing or not an array. */
  static @Nullable JsonNode array(
      JsonNode body, String name, String pointer, int min, int max, List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node == null || !node.isArray() || node.size() < min || node.size() > max) {
      errors.add(
          FieldError.atPointer(
              pointer + "/" + name,
              "INVALID_VALUE",
              "Send a list of " + min + " to " + max + " items."));
      return null;
    }
    return node;
  }
}
