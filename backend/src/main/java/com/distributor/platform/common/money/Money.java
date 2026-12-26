package com.distributor.platform.common.money;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Currency;
import java.util.Objects;

/**
 * An amount in minor units of an ISO 4217 currency (engineering standards 3). The number of minor
 * units per major unit comes from the currency's exponent (BDT 2, JPY 0, KWD 3). Never a double.
 */
public record Money(long amountMinor, Currency currency) {

  public Money {
    Objects.requireNonNull(currency, "currency");
    if (currency.getDefaultFractionDigits() < 0) {
      throw new IllegalArgumentException("Currency without minor units: " + currency);
    }
  }

  public static Money ofMinor(long amountMinor, String currencyCode) {
    return new Money(amountMinor, Currency.getInstance(currencyCode));
  }

  public static Money zero(Currency currency) {
    return new Money(0, currency);
  }

  /** Converts a decimal amount, rounding half-up to the currency's minor unit. */
  public static Money of(BigDecimal amount, Currency currency) {
    BigDecimal minor =
        amount
            .setScale(currency.getDefaultFractionDigits(), RoundingMode.HALF_UP)
            .movePointRight(currency.getDefaultFractionDigits());
    return new Money(minor.longValueExact(), currency);
  }

  public int exponent() {
    return currency.getDefaultFractionDigits();
  }

  public BigDecimal toDecimal() {
    return BigDecimal.valueOf(amountMinor, exponent());
  }

  public Money plus(Money other) {
    requireSameCurrency(other);
    return new Money(Math.addExact(amountMinor, other.amountMinor), currency);
  }

  public Money minus(Money other) {
    requireSameCurrency(other);
    return new Money(Math.subtractExact(amountMinor, other.amountMinor), currency);
  }

  public Money times(long factor) {
    return new Money(Math.multiplyExact(amountMinor, factor), currency);
  }

  /** Applies a rate in basis points (200 = 2.00%), rounding half-up to the minor unit. */
  public Money percentBps(long basisPoints) {
    BigDecimal result =
        BigDecimal.valueOf(amountMinor)
            .multiply(BigDecimal.valueOf(basisPoints))
            .divide(BigDecimal.valueOf(10_000), 0, RoundingMode.HALF_UP);
    return new Money(result.longValueExact(), currency);
  }

  public boolean isNegative() {
    return amountMinor < 0;
  }

  private void requireSameCurrency(Money other) {
    if (!currency.equals(other.currency)) {
      throw new IllegalArgumentException(
          "Currency mismatch: " + currency + " vs " + other.currency);
    }
  }

  @Override
  public String toString() {
    return toDecimal().toPlainString() + " " + currency.getCurrencyCode();
  }
}
