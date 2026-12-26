package com.distributor.platform.common.web;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import org.jspecify.annotations.Nullable;

/** Page size rules (API design 5.3): default 50, maximum 200. */
public final class Limits {

  private Limits() {}

  public static int pageSize(@Nullable Integer limit) {
    if (limit == null) {
      return 50;
    }
    if (limit < 1 || limit > 200) {
      throw ApiException.validation(FieldError.atParameter("limit", "MAX_VALUE", "Use 1 to 200."));
    }
    return limit;
  }
}
