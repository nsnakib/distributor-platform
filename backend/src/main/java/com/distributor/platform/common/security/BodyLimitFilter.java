package com.distributor.platform.common.security;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.ProblemWriter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * API design 5.1: JSON bodies are at most 1 MiB (uploads are multipart and have their own 10 MB
 * limit). Refuses a declared Content-Length above the limit with 413 before any parsing. A chunked
 * body has no declared length, so the edge (WAF/ALB) must cap those too (ASVS review G11).
 */
public final class BodyLimitFilter extends OncePerRequestFilter {

  static final long MAX_JSON_BYTES = 1024 * 1024;

  private final ProblemWriter problems;

  public BodyLimitFilter(ProblemWriter problems) {
    this.problems = problems;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    String type = request.getContentType();
    boolean multipart = type != null && type.regionMatches(true, 0, "multipart/", 0, 10);
    if (!multipart && request.getContentLengthLong() > MAX_JSON_BYTES) {
      problems.write(new ApiException(ErrorCode.PAYLOAD_TOO_LARGE), request, response);
      return;
    }
    chain.doFilter(request, response);
  }
}
