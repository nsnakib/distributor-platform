package com.distributor.platform.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.distributor.platform.common.money.Money;
import com.distributor.platform.common.money.Quantity;
import java.math.BigDecimal;
import java.util.Currency;
import org.junit.jupiter.api.Test;

class MoneyAndQuantityTest {

  @Test
  void minorUnitsFollowTheCurrencyExponent() {
    assertThat(Money.of(new BigDecimal("12.345"), Currency.getInstance("BDT")).amountMinor())
        .isEqualTo(1235);
    assertThat(Money.of(new BigDecimal("1200.5"), Currency.getInstance("JPY")).amountMinor())
        .isEqualTo(1201);
    assertThat(Money.of(new BigDecimal("1.2345"), Currency.getInstance("KWD")).amountMinor())
        .isEqualTo(1235);
    assertThat(Money.ofMinor(150, "BDT").toString()).isEqualTo("1.50 BDT");
  }

  @Test
  void arithmeticIsExactAndCurrencySafe() {
    Money a = Money.ofMinor(1000, "BDT");
    assertThat(a.plus(Money.ofMinor(5, "BDT")).amountMinor()).isEqualTo(1005);
    assertThat(a.minus(Money.ofMinor(1500, "BDT")).isNegative()).isTrue();
    assertThat(a.times(3).amountMinor()).isEqualTo(3000);
    assertThat(Money.ofMinor(1005, "BDT").percentBps(250).amountMinor())
        .isEqualTo(25); // 25.125 -> 25
    assertThat(Money.ofMinor(1010, "BDT").percentBps(250).amountMinor())
        .isEqualTo(25); // 25.25 -> 25
    assertThat(Money.ofMinor(1020, "BDT").percentBps(250).amountMinor())
        .isEqualTo(26); // 25.5 -> 26 (half up)
    assertThatThrownBy(() -> a.plus(Money.ofMinor(1, "USD")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> Money.ofMinor(Long.MAX_VALUE, "BDT").plus(Money.ofMinor(1, "BDT")))
        .isInstanceOf(ArithmeticException.class);
  }

  @Test
  void quantitiesAreWholeAndNeverNegative() {
    assertThat(Quantity.ofUnits(3, 24)).isEqualTo(Quantity.of(72));
    assertThat(Quantity.of(5).plus(Quantity.of(2)).value()).isEqualTo(7);
    assertThat(Quantity.of(5).minus(Quantity.of(5)).isZero()).isTrue();
    assertThatThrownBy(() -> Quantity.of(1).minus(Quantity.of(2)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> Quantity.of(-1)).isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> Quantity.ofUnits(1, 0)).isInstanceOf(IllegalArgumentException.class);
  }
}
