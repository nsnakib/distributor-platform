package com.distributor.platform.common.error;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** One entry of `errors[]`: a JSON Pointer into the body, or a parameter name, plus a code. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record FieldError(
    @Nullable String pointer,
    @Nullable String parameter,
    String code,
    @Nullable String detail,
    @Nullable Map<String, Object> data) {

  public static FieldError atPointer(String pointer, String code, @Nullable String detail) {
    return new FieldError(pointer, null, code, detail, null);
  }

  public static FieldError atParameter(String parameter, String code, @Nullable String detail) {
    return new FieldError(null, parameter, code, detail, null);
  }
}
