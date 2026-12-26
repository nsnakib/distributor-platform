package com.distributor.platform.auth.api;

import com.distributor.platform.auth.application.ClientInfo;
import jakarta.servlet.http.HttpServletRequest;

/** Request helpers shared by the auth controllers. */
final class Requests {

  private Requests() {}

  static ClientInfo client(HttpServletRequest request) {
    return new ClientInfo(request.getRemoteAddr(), request.getHeader("User-Agent"));
  }
}
