package com.distributor.platform.common.crud;

import com.distributor.platform.common.security.CurrentUser;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Resource-specific rules the generic engine calls; every method has a harmless default. */
public interface ResourceHooks {

  ResourceHooks NONE = new ResourceHooks() {};

  /** Handles a filter that is not a plain column; returns true if it did. */
  default boolean customFilter(String name, String value, Where where, CurrentUser caller) {
    return false;
  }

  /** Extra condition limiting what the caller may see (for example a sales rep's own routes). */
  default @Nullable Where scope(CurrentUser caller) {
    return null;
  }

  /**
   * May add or change column values (keyed by column name) or refuse; values are validated already.
   */
  default void beforeCreate(Map<String, @Nullable Object> columns, CurrentUser caller) {}

  default void afterCreate(UUID id, Map<String, @Nullable Object> columns, CurrentUser caller) {}

  /**
   * current: json-keyed values before the change; changes: column-keyed values about to be written.
   */
  default void beforeUpdate(
      UUID id,
      Map<String, @Nullable Object> current,
      Map<String, @Nullable Object> changes,
      CurrentUser caller) {}

  /** Called before a status change such as archive; throw to refuse. */
  default void beforeTransition(
      String action, UUID id, Map<String, @Nullable Object> current, CurrentUser caller) {}
}
