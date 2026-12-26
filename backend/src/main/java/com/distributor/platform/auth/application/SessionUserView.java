package com.distributor.platform.auth.application;

import com.distributor.platform.common.security.Role;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** The user part of a session response. */
public record SessionUserView(
    UUID id, String displayName, String userType, List<Role> roles, @Nullable UUID retailerId) {}
