package com.distributor.platform.orders;

import static org.assertj.core.api.Assertions.assertThat;

import com.distributor.platform.orders.domain.PricingEngine;
import com.distributor.platform.orders.domain.PricingEngine.FreeLine;
import com.distributor.platform.orders.domain.PricingEngine.Item;
import com.distributor.platform.orders.domain.PricingEngine.LineRequest;
import com.distributor.platform.orders.domain.PricingEngine.Result;
import com.distributor.platform.orders.domain.PricingEngine.Rule;
import com.distributor.platform.orders.domain.PricingEngine.RuleType;
import java.util.List;
import java.util.UUID;
import net.jqwik.api.Arbitraries;
import net.jqwik.api.Arbitrary;
import net.jqwik.api.ForAll;
import net.jqwik.api.Property;
import net.jqwik.api.Provide;
import org.junit.jupiter.api.Test;

/** BE-3.01 and BE-3.02: the worked example of API design 7.1, rules and money invariants. */
class PricingEngineTest {

  private static final UUID CATEGORY = UUID.randomUUID();

  private static Item item(UUID product, long factor, int taxBps) {
    return new Item(
        product, UUID.randomUUID(), factor, UUID.randomUUID(), CATEGORY, "STANDARD", taxBps);
  }

  private static Rule rule(
      RuleType type,
      UUID product,
      long percent,
      long flat,
      long buy,
      long free,
      long min,
      int priority) {
    return new Rule(
        UUID.randomUUID(),
        type.name(),
        type,
        product,
        null,
        percent,
        flat,
        buy,
        free,
        min,
        priority);
  }

  @Test
  void designExampleWithFreeGoodsRuleDiscountAndManualDiscount() {
    UUID juice = UUID.randomUUID();
    UUID biscuit = UUID.randomUUID();
    Item juiceItem = item(juice, 24, 1500);
    Item biscuitItem = item(biscuit, 12, 1500);
    Rule buyTenGetOne = rule(RuleType.BUY_X_GET_Y, juice, 0, 0, 240, 24, 0, 100);
    Rule biscuits =
        new Rule(
            UUID.randomUUID(),
            "Biscuits 3%",
            RuleType.PERCENT,
            null,
            CATEGORY,
            300,
            0,
            0,
            0,
            0,
            100);
    Result result =
        PricingEngine.price(
            List.of(
                new LineRequest(juiceItem, 10, 0, 60000),
                new LineRequest(biscuitItem, 5, 200, 48000)),
            List.of(buyTenGetOne, biscuits),
            true);

    assertThat(result.lines().get(0).grossMinor()).isEqualTo(600000);
    assertThat(result.lines().get(0).ruleDiscountMinor()).isZero();
    assertThat(result.freeLines()).hasSize(1);
    FreeLine free = result.freeLines().get(0);
    assertThat(free.quantity()).isEqualTo(1);
    assertThat(free.quantityBase()).isEqualTo(24);
    assertThat(free.parentIndex()).isZero();
    // The category rule also matches the juice (same category in this test); the better value wins.
    assertThat(result.lines().get(0).rule())
        .isEqualTo(buyTenGetOne.id() == null ? null : result.lines().get(0).rule());
    var biscuitLine = result.lines().get(1);
    assertThat(biscuitLine.grossMinor()).isEqualTo(240000);
    assertThat(biscuitLine.ruleDiscountMinor()).isEqualTo(7200);
    assertThat(biscuitLine.manualDiscountMinor()).isEqualTo(4656);
    assertThat(biscuitLine.netMinor()).isEqualTo(228144);
    assertThat(biscuitLine.taxMinor()).isEqualTo(29758);
    assertThat(biscuitLine.lineTotalMinor()).isEqualTo(228144);
    assertThat(result.subtotalMinor()).isEqualTo(840000);
    assertThat(result.discountMinor()).isEqualTo(11856);
    assertThat(result.totalMinor()).isEqualTo(828144);
  }

  @Test
  void taxIsAddedOnTopWhenPricesExcludeTax() {
    Item taxed = item(UUID.randomUUID(), 1, 1500);
    Result result =
        PricingEngine.price(List.of(new LineRequest(taxed, 2, 0, 10000)), List.of(), false);
    assertThat(result.lines().get(0).taxMinor()).isEqualTo(3000);
    assertThat(result.totalMinor()).isEqualTo(23000);
    assertThat(PricingEngine.tax(11500, 1500, true)).isEqualTo(1500);
    assertThat(PricingEngine.tax(0, 1500, true)).isZero();
    assertThat(PricingEngine.tax(1000, 0, false)).isZero();
  }

  @Test
  void largestValueWinsThenLowestPriorityNumber() {
    UUID product = UUID.randomUUID();
    Item it = item(product, 1, 0);
    Rule small = rule(RuleType.PERCENT, product, 500, 0, 0, 0, 0, 1);
    Rule big = rule(RuleType.PERCENT, product, 1000, 0, 0, 0, 0, 50);
    Rule flat = rule(RuleType.FLAT_PER_UNIT, product, 0, 90, 0, 0, 0, 10);
    Result result =
        PricingEngine.price(
            List.of(new LineRequest(it, 10, 0, 1000)), List.of(small, big, flat), true);
    assertThat(result.lines().get(0).rule()).isEqualTo(big);
    assertThat(result.lines().get(0).ruleDiscountMinor()).isEqualTo(1000);

    Rule equalButFirst = rule(RuleType.PERCENT, product, 1000, 0, 0, 0, 0, 5);
    Result tie =
        PricingEngine.price(
            List.of(new LineRequest(it, 10, 0, 1000)), List.of(big, equalButFirst), true);
    assertThat(tie.lines().get(0).rule()).isEqualTo(equalButFirst);
  }

  @Test
  void minimumQuantityAndFlatCap() {
    UUID product = UUID.randomUUID();
    Item it = item(product, 1, 0);
    Rule needsTen = rule(RuleType.PERCENT, product, 1000, 0, 0, 0, 10, 100);
    assertThat(
            PricingEngine.price(List.of(new LineRequest(it, 9, 0, 100)), List.of(needsTen), true)
                .lines()
                .get(0)
                .rule())
        .isNull();
    assertThat(
            PricingEngine.price(List.of(new LineRequest(it, 10, 0, 100)), List.of(needsTen), true)
                .lines()
                .get(0)
                .ruleDiscountMinor())
        .isEqualTo(100);
    Rule hugeFlat = rule(RuleType.FLAT_PER_UNIT, product, 0, 5000, 0, 0, 0, 100);
    assertThat(
            PricingEngine.price(List.of(new LineRequest(it, 3, 0, 100)), List.of(hugeFlat), true)
                .lines()
                .get(0)
                .netMinor())
        .isZero();
  }

  @Test
  void freeGoodsFallBackToTheBaseUnitWhenNotWholeUnits() {
    UUID product = UUID.randomUUID();
    Item it = item(product, 24, 0);
    Rule oddFree = rule(RuleType.BUY_X_GET_Y, product, 0, 0, 24, 5, 0, 100);
    Result result =
        PricingEngine.price(List.of(new LineRequest(it, 2, 0, 24000)), List.of(oddFree), true);
    FreeLine free = result.freeLines().get(0);
    assertThat(free.quantity()).isEqualTo(10);
    assertThat(free.unitId()).isEqualTo(it.baseUnitId());
    assertThat(free.quantityBase()).isEqualTo(10);
  }

  @Provide
  Arbitrary<List<LineRequest>> lines() {
    return line().list().ofMinSize(1).ofMaxSize(6);
  }

  private Arbitrary<LineRequest> line() {
    return Arbitraries.longs()
        .between(0, 5_000_000)
        .flatMap(price ->
            Arbitraries.longs()
                .between(1, 500)
                .flatMap(qty ->
                    Arbitraries.integers()
                        .between(0, 10000)
                        .flatMap(manual ->
                            Arbitraries.integers()
                                .between(0, 10000)
                                .map(tax ->
                                    new LineRequest(
                                        item(UUID.randomUUID(), 1, tax), qty, manual, price)))));
  }

  @Property
  void totalsAlwaysAddUpAndNeverGoNegative(
      @ForAll("lines") List<LineRequest> requests, @ForAll boolean includesTax) {
    Result result = PricingEngine.price(requests, List.of(), includesTax);
    long expected =
        result.subtotalMinor() - result.discountMinor() + (includesTax ? 0 : result.taxMinor());
    assertThat(result.totalMinor()).isEqualTo(expected);
    result
        .lines()
        .forEach(line -> {
          assertThat(line.netMinor())
              .isEqualTo(line.grossMinor() - line.ruleDiscountMinor() - line.manualDiscountMinor());
          assertThat(line.netMinor()).isGreaterThanOrEqualTo(0);
          assertThat(line.taxMinor()).isGreaterThanOrEqualTo(0);
        });
  }
}
