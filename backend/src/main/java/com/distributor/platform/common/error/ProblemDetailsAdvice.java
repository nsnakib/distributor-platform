package com.distributor.platform.common.error;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authorization.AuthorizationDeniedException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import tools.jackson.databind.DatabindException;
import tools.jackson.databind.exc.UnrecognizedPropertyException;

/** Maps every exception to Problem Details; 5xx bodies never carry internals (API design 5.6). */
@RestControllerAdvice
public class ProblemDetailsAdvice {

  private static final Logger LOG = LoggerFactory.getLogger(ProblemDetailsAdvice.class);

  private final ProblemWriter writer;

  public ProblemDetailsAdvice(ProblemWriter writer) {
    this.writer = writer;
  }

  @ExceptionHandler(ApiException.class)
  ResponseEntity<ProblemWriter.Problem> api(ApiException ex, HttpServletRequest request) {
    if (ex.code().status().is5xxServerError()) {
      LOG.error("{} on {}", ex.code(), request.getRequestURI(), ex);
    }
    return writer.entity(ex, request);
  }

  @ExceptionHandler(MethodArgumentNotValidException.class)
  ResponseEntity<ProblemWriter.Problem> invalidBody(
      MethodArgumentNotValidException ex, HttpServletRequest request) {
    List<FieldError> errors = new ArrayList<>();
    ex.getBindingResult()
        .getFieldErrors()
        .forEach(e ->
            errors.add(
                FieldError.atPointer(
                    "/" + e.getField().replace('.', '/'),
                    validationCode(e.getCode()),
                    e.getDefaultMessage())));
    ex.getBindingResult()
        .getGlobalErrors()
        .forEach(e ->
            errors.add(
                FieldError.atPointer("", validationCode(e.getCode()), e.getDefaultMessage())));
    return writer.entity(
        new ApiException(ErrorCode.VALIDATION_FAILED, null, Map.of(), errors, null), request);
  }

  @ExceptionHandler(HandlerMethodValidationException.class)
  ResponseEntity<ProblemWriter.Problem> invalidParameters(
      HandlerMethodValidationException ex, HttpServletRequest request) {
    List<FieldError> errors = new ArrayList<>();
    ex.getParameterValidationResults()
        .forEach(r ->
            r.getResolvableErrors()
                .forEach(e ->
                    errors.add(
                        FieldError.atParameter(
                            r.getMethodParameter().getParameterName() == null
                                ? "?"
                                : r.getMethodParameter().getParameterName(),
                            validationCode(
                                e.getCodes() == null || e.getCodes().length == 0
                                    ? null
                                    : e.getCodes()[e.getCodes().length - 1]),
                            e.getDefaultMessage()))));
    return writer.entity(
        new ApiException(ErrorCode.VALIDATION_FAILED, null, Map.of(), errors, null), request);
  }

  @ExceptionHandler(ConstraintViolationException.class)
  ResponseEntity<ProblemWriter.Problem> constraint(
      ConstraintViolationException ex, HttpServletRequest request) {
    List<FieldError> errors = new ArrayList<>();
    ex.getConstraintViolations()
        .forEach(v ->
            errors.add(
                FieldError.atParameter(
                    v.getPropertyPath().toString(),
                    validationCode(
                        v.getConstraintDescriptor()
                            .getAnnotation()
                            .annotationType()
                            .getSimpleName()),
                    v.getMessage())));
    return writer.entity(
        new ApiException(ErrorCode.VALIDATION_FAILED, null, Map.of(), errors, null), request);
  }

  @ExceptionHandler(HttpMessageNotReadableException.class)
  ResponseEntity<ProblemWriter.Problem> unreadable(
      HttpMessageNotReadableException ex, HttpServletRequest request) {
    FieldError error =
        FieldError.atPointer("", "MALFORMED_JSON", "The request body is not valid JSON.");
    Throwable cause = ex.getCause();
    if (cause instanceof UnrecognizedPropertyException unknown) {
      error =
          FieldError.atPointer(
              pointer(unknown), "UNKNOWN_PROPERTY", "This property is not allowed.");
    } else if (cause instanceof DatabindException mapping) {
      error =
          FieldError.atPointer(
              pointer(mapping), "INVALID_VALUE", "This value has the wrong type or format.");
    }
    return writer.entity(ApiException.validation(error), request);
  }

  @ExceptionHandler({
    MissingServletRequestParameterException.class,
    MethodArgumentTypeMismatchException.class
  })
  ResponseEntity<ProblemWriter.Problem> badParameter(Exception ex, HttpServletRequest request) {
    String name =
        ex instanceof MissingServletRequestParameterException m
            ? m.getParameterName()
            : ((MethodArgumentTypeMismatchException) ex).getName();
    String code =
        ex instanceof MissingServletRequestParameterException ? "REQUIRED" : "INVALID_VALUE";
    return writer.entity(
        ApiException.validation(FieldError.atParameter(name, code, null)), request);
  }

  @ExceptionHandler(MissingRequestHeaderException.class)
  ResponseEntity<ProblemWriter.Problem> missingHeader(
      MissingRequestHeaderException ex, HttpServletRequest request) {
    if ("If-Match".equalsIgnoreCase(ex.getHeaderName())) {
      return writer.entity(new ApiException(ErrorCode.PRECONDITION_REQUIRED), request);
    }
    if ("Idempotency-Key".equalsIgnoreCase(ex.getHeaderName())) {
      return writer.entity(new ApiException(ErrorCode.IDEMPOTENCY_KEY_REQUIRED), request);
    }
    return writer.entity(
        ApiException.validation(FieldError.atParameter(ex.getHeaderName(), "REQUIRED", null)),
        request);
  }

  @ExceptionHandler({AccessDeniedException.class, AuthorizationDeniedException.class})
  ResponseEntity<ProblemWriter.Problem> denied(Exception ex, HttpServletRequest request) {
    return writer.entity(new ApiException(ErrorCode.PERMISSION_DENIED), request);
  }

  @ExceptionHandler(NoResourceFoundException.class)
  ResponseEntity<ProblemWriter.Problem> noResource(
      NoResourceFoundException ex, HttpServletRequest request) {
    return writer.entity(ApiException.notFound(), request);
  }

  @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
  ResponseEntity<ProblemWriter.Problem> method(Exception ex, HttpServletRequest request) {
    return writer.entity(new ApiException(ErrorCode.METHOD_NOT_ALLOWED), request);
  }

  @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
  ResponseEntity<ProblemWriter.Problem> mediaType(Exception ex, HttpServletRequest request) {
    return writer.entity(new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE), request);
  }

  @ExceptionHandler(MaxUploadSizeExceededException.class)
  ResponseEntity<ProblemWriter.Problem> tooLarge(Exception ex, HttpServletRequest request) {
    return writer.entity(new ApiException(ErrorCode.PAYLOAD_TOO_LARGE), request);
  }

  @ExceptionHandler(OptimisticLockingFailureException.class)
  ResponseEntity<ProblemWriter.Problem> optimistic(Exception ex, HttpServletRequest request) {
    return writer.entity(new ApiException(ErrorCode.VERSION_CONFLICT), request);
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<ProblemWriter.Problem> integrity(
      DataIntegrityViolationException ex, HttpServletRequest request) {
    // Unique violations that services did not pre-check (races) still return a stable 409.
    String message = String.valueOf(ex.getMostSpecificCause().getMessage());
    if (message.contains("duplicate key")) {
      return writer.entity(new ApiException(ErrorCode.CONFLICT_DUPLICATE), request);
    }
    LOG.error("Integrity violation on {}", request.getRequestURI(), ex);
    return writer.entity(new ApiException(ErrorCode.INTERNAL_ERROR), request);
  }

  @ExceptionHandler(Exception.class)
  ResponseEntity<ProblemWriter.Problem> unexpected(Exception ex, HttpServletRequest request) {
    LOG.error("Unexpected error on {}", request.getRequestURI(), ex);
    return writer.entity(new ApiException(ErrorCode.INTERNAL_ERROR), request);
  }

  private static String pointer(DatabindException ex) {
    StringBuilder pointer = new StringBuilder();
    ex.getPath()
        .forEach(ref -> {
          pointer.append('/');
          String property = ref.getPropertyName();
          pointer.append(property != null ? property : Integer.toString(ref.getIndex()));
        });
    return pointer.toString();
  }

  /** Bean Validation constraint names become the stable field codes of API design 8.7. */
  private static String validationCode(@org.jspecify.annotations.Nullable String constraint) {
    if (constraint == null) {
      return "INVALID_VALUE";
    }
    return switch (constraint) {
      case "NotNull", "NotBlank", "NotEmpty" -> "REQUIRED";
      case "Size", "Length" -> "LENGTH";
      case "Email" -> "EMAIL_INVALID";
      case "Pattern" -> "FORMAT";
      case "Min", "Positive", "PositiveOrZero", "DecimalMin" -> "MIN_VALUE";
      case "Max", "DecimalMax" -> "MAX_VALUE";
      case "E164" -> "PHONE_INVALID";
      default -> constraint.toUpperCase(java.util.Locale.ROOT);
    };
  }
}
