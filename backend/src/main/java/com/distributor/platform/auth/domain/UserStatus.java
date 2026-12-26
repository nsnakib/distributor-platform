package com.distributor.platform.auth.domain;

/** users.status. Temporary lockout uses locked_until on an ACTIVE user. */
public enum UserStatus {
  INVITED,
  ACTIVE,
  LOCKED,
  DISABLED
}
