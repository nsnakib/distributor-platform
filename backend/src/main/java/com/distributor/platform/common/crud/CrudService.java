package com.distributor.platform.common.crud;

import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.web.Page;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Base of a master-data application service. Subclasses add the permission checks
 * ({@code @PreAuthorize}) and transactions to the public methods and call these helpers.
 */
public abstract class CrudService {

  protected final ResourceEngine engine;
  protected final ResourceSpec spec;
  protected final ResourceHooks hooks;

  protected CrudService(ResourceEngine engine, ResourceSpec spec, ResourceHooks hooks) {
    this.engine = engine;
    this.spec = spec;
    this.hooks = hooks;
  }

  protected Page<ObjectNode> doList(Map<String, String> params) {
    return engine.list(spec, hooks, params, CurrentUsers.require(), null);
  }

  protected Row doGet(UUID id) {
    return engine.get(spec, hooks, id, CurrentUsers.require(), null);
  }

  protected Row doCreate(JsonNode body) {
    return engine.create(spec, hooks, body, CurrentUsers.require(), Map.of());
  }

  /** Creates a row for a background job that has no request security context (CSV imports). */
  public Row importCreate(JsonNode body, CurrentUser caller) {
    return engine.create(spec, hooks, body, caller, Map.of());
  }

  protected Row doUpdate(UUID id, @Nullable String ifMatch, JsonNode body) {
    return engine.update(spec, hooks, id, ifMatch, body, CurrentUsers.require(), null);
  }

  protected Row doArchive(UUID id) {
    return engine.transition(
        spec,
        hooks,
        id,
        "archived",
        Set.of("ACTIVE", "INACTIVE", "BLOCKED"),
        "ARCHIVED",
        CurrentUsers.require(),
        null);
  }

  protected Row doRestore(UUID id) {
    return engine.transition(
        spec, hooks, id, "restored", Set.of("ARCHIVED"), "ACTIVE", CurrentUsers.require(), null);
  }
}
