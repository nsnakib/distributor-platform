package com.distributor.platform.common.error;

import com.distributor.platform.common.web.RequestIds;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.jspecify.annotations.Nullable;
import org.springframework.context.MessageSource;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Builds Problem Details bodies (API design 5.6) for controllers and for servlet filters. Titles
 * are localised from messages*.properties by Accept-Language (en, bn); codes never are.
 */
@Component
public final class ProblemWriter {

  public static final String PROBLEM_JSON = "application/problem+json";

  private final MessageSource messages;
  private final JsonMapper json;

  public ProblemWriter(MessageSource messages, JsonMapper json) {
    this.messages = messages;
    this.json = json;
  }

  /** Body of a problem response. */
  @JsonInclude(JsonInclude.Include.NON_EMPTY)
  public record Problem(
      String type,
      String title,
      int status,
      @Nullable String detail,
      String instance,
      String code,
      String requestId,
      Map<String, Object> data,
      List<FieldError> errors) {}

  public Problem problem(ApiException ex, HttpServletRequest request) {
    ErrorCode code = ex.code();
    Locale locale = LocaleContextHolder.getLocale();
    String title = messages.getMessage("error." + code.name(), null, code.name(), locale);
    return new Problem(
        code.typeUri(),
        title == null ? code.name() : title,
        code.status().value(),
        ex.detail(),
        request.getRequestURI(),
        code.name(),
        RequestIds.current(request),
        ex.data(),
        ex.errors());
  }

  public ResponseEntity<Problem> entity(ApiException ex, HttpServletRequest request) {
    ResponseEntity.BodyBuilder builder =
        ResponseEntity.status(ex.code().status())
            .header(HttpHeaders.CONTENT_TYPE, PROBLEM_JSON)
            .header(HttpHeaders.CONTENT_LANGUAGE, LocaleContextHolder.getLocale().getLanguage());
    if (ex.retryAfter() != null) {
      builder.header(
          HttpHeaders.RETRY_AFTER, Long.toString(Math.max(1, ex.retryAfter().toSeconds())));
    }
    return builder.body(problem(ex, request));
  }

  /** For filters, which run outside Spring MVC's exception handling. */
  public void write(ApiException ex, HttpServletRequest request, HttpServletResponse response)
      throws IOException {
    response.setStatus(ex.code().status().value());
    response.setContentType(PROBLEM_JSON);
    response.setCharacterEncoding("UTF-8");
    response.setHeader(HttpHeaders.CONTENT_LANGUAGE, LocaleContextHolder.getLocale().getLanguage());
    if (ex.retryAfter() != null) {
      response.setHeader(
          HttpHeaders.RETRY_AFTER, Long.toString(Math.max(1, ex.retryAfter().toSeconds())));
    }
    json.writeValue(response.getOutputStream(), problem(ex, request));
  }
}
