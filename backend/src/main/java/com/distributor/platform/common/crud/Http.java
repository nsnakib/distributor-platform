package com.distributor.platform.common.crud;

import com.distributor.platform.common.web.ETags;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import tools.jackson.databind.node.ObjectNode;

/** Response helpers for resource controllers. */
public final class Http {

  private Http() {}

  /** First value of every query parameter. */
  public static Map<String, String> params(HttpServletRequest request) {
    Map<String, String> out = new LinkedHashMap<>();
    request
        .getParameterMap()
        .forEach((name, values) -> {
          if (values.length > 0) {
            out.put(name, values[0]);
          }
        });
    return out;
  }

  public static ResponseEntity<ObjectNode> ok(Row row) {
    return ResponseEntity.ok().eTag(ETags.of(row.version())).body(row.body());
  }

  public static ResponseEntity<ObjectNode> created(Row row, HttpServletRequest request) {
    String base = request.getRequestURI().replaceAll("/+$", "");
    return ResponseEntity.status(HttpStatus.CREATED)
        .location(URI.create(base + "/" + row.id()))
        .eTag(ETags.of(row.version()))
        .body(row.body());
  }
}
