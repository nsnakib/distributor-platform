package com.distributor.platform.common.phone;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.google.i18n.phonenumbers.NumberParseException;
import com.google.i18n.phonenumbers.PhoneNumberUtil;
import com.google.i18n.phonenumbers.Phonenumber;

/** Phone numbers are parsed with libphonenumber and stored as E.164. */
public final class Phones {

  private static final PhoneNumberUtil UTIL = PhoneNumberUtil.getInstance();

  private Phones() {}

  /** Normalises an international number ("+880 1711-000000" → "+8801711000000") or fails. */
  public static String toE164(String raw, String pointer) {
    try {
      if (raw.isBlank() || !raw.trim().startsWith("+")) {
        throw invalid(pointer);
      }
      Phonenumber.PhoneNumber number = UTIL.parse(raw, null);
      if (!UTIL.isPossibleNumber(number)) {
        throw invalid(pointer);
      }
      return UTIL.format(number, PhoneNumberUtil.PhoneNumberFormat.E164);
    } catch (NumberParseException e) {
      throw invalid(pointer);
    }
  }

  private static ApiException invalid(String pointer) {
    return ApiException.validation(
        FieldError.atPointer(
            pointer, "PHONE_INVALID", "Use international format, e.g. +8801711000000."));
  }
}
