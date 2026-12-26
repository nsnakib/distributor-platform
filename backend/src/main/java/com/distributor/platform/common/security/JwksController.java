package com.distributor.platform.common.security;

import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Public keys of this cell's tenant tokens (API design 3.4). */
@RestController
public class JwksController {

  private final TokenService tokens;

  public JwksController(TokenService tokens) {
    this.tokens = tokens;
  }

  @GetMapping("/.well-known/jwks.json")
  public ResponseEntity<Map<String, Object>> jwks() {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.maxAge(java.time.Duration.ofMinutes(5)).cachePublic())
        .body(tokens.tenantKeys().publicSet().toJSONObject());
  }
}
