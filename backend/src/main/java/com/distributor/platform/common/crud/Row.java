package com.distributor.platform.common.crud;

import java.util.UUID;
import tools.jackson.databind.node.ObjectNode;

/** A resource as returned to clients, with the version for the ETag header. */
public record Row(UUID id, long version, ObjectNode body) {}
