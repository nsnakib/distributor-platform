package com.distributor.platform.auth.domain;

/** Known-breached password lookup port. */
public interface BreachedPasswords {

  boolean contains(String password);
}
