package com.distributor.platform.portal.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.portal.application.PortalCatalogueService;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import org.jspecify.annotations.Nullable;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** What the retailer can order (API design 6.17); ETag and a one-minute private cache. */
@RestController
@RequestMapping("/api/v1/portal/catalogue")
class PortalCatalogueController {

  private final PortalCatalogueService catalogue;
  private final JsonMapper json;

  PortalCatalogueController(PortalCatalogueService catalogue, JsonMapper json) {
    this.catalogue = catalogue;
    this.json = json;
  }

  @GetMapping
  ResponseEntity<Page<ObjectNode>> list(
      @RequestHeader(value = "If-None-Match", required = false) @Nullable String ifNoneMatch,
      HttpServletRequest request) {
    return cached(catalogue.catalogue(Http.params(request)), ifNoneMatch);
  }

  @GetMapping("/categories")
  ResponseEntity<ObjectNode> categories(
      @RequestHeader(value = "If-None-Match", required = false) @Nullable String ifNoneMatch) {
    return cached(catalogue.categories(), ifNoneMatch);
  }

  private <T> ResponseEntity<T> cached(T body, @Nullable String ifNoneMatch) {
    String etag = "\"" + hash(json.writeValueAsString(body)) + "\"";
    CacheControl cache = CacheControl.maxAge(Duration.ofSeconds(60)).cachePrivate();
    if (etag.equals(ifNoneMatch)) {
      return ResponseEntity.status(HttpStatus.NOT_MODIFIED).eTag(etag).cacheControl(cache).build();
    }
    return ResponseEntity.ok().eTag(etag).cacheControl(cache).body(body);
  }

  private static String hash(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)),
              0,
              12);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
