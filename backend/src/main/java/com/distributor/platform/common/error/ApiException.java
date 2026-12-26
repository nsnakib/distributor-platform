package com.distributor.platform.common.error;

import java.io.Serial;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** A failure with a stable code, rendered as RFC 9457 Problem Details. */
public class ApiException extends RuntimeException {

  @Serial private static final long serialVersionUID = 1L;

  private final ErrorCode code;
  private final transient Map<String, Object> data;
  private final transient List<FieldError> errors;
  private final @Nullable Duration retryAfter;

  public ApiException(ErrorCode code) {
    this(code, null, Map.of(), List.of(), null);
  }

  public ApiException(ErrorCode code, @Nullable String detail) {
    this(code, detail, Map.of(), List.of(), null);
  }

  public ApiException(
      ErrorCode code,
      @Nullable String detail,
      Map<String, Object> data,
      List<FieldError> errors,
      @Nullable Duration retryAfter) {
    super(detail == null ? code.name() : detail);
    this.code = code;
    this.data = Map.copyOf(data);
    this.errors = List.copyOf(errors);
    this.retryAfter = retryAfter;
  }

  public static ApiException notFound() {
    return new ApiException(ErrorCode.NOT_FOUND);
  }

  public static ApiException validation(FieldError... errors) {
    return new ApiException(ErrorCode.VALIDATION_FAILED, null, Map.of(), List.of(errors), null);
  }

  public static ApiException withRetryAfter(ErrorCode code, Duration retryAfter) {
    return new ApiException(code, null, Map.of(), List.of(), retryAfter);
  }

  public static ApiException withData(ErrorCode code, Map<String, Object> data) {
    return new ApiException(code, null, data, List.of(), null);
  }

  public ErrorCode code() {
    return code;
  }

  public Map<String, Object> data() {
    return data;
  }

  public List<FieldError> errors() {
    return errors;
  }

  public @Nullable Duration retryAfter() {
    return retryAfter;
  }

  /** The caller-facing detail, if one was given explicitly. */
  public @Nullable String detail() {
    String message = getMessage();
    return message == null || message.equals(code.name()) ? null : message;
  }
}
