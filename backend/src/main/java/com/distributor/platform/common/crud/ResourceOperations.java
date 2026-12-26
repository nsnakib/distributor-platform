package com.distributor.platform.common.crud;

import com.distributor.platform.common.web.Page;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** What the generic controller needs from a resource's application service. */
public interface ResourceOperations {

  Page<ObjectNode> list(Map<String, String> params);

  Row get(UUID id);

  Row create(JsonNode body);

  Row update(UUID id, @Nullable String ifMatch, JsonNode body);
}
