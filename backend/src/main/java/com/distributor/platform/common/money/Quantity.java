package com.distributor.platform.common.money;

/** A whole quantity in a product's base unit (D7). Quantities are integers; never negative. */
public record Quantity(long value) implements Comparable<Quantity> {

  public static final Quantity ZERO = new Quantity(0);

  public Quantity {
    if (value < 0) {
      throw new IllegalArgumentException("Quantity cannot be negative: " + value);
    }
  }

  public static Quantity of(long value) {
    return new Quantity(value);
  }

  /** Converts a quantity in a pack unit to base units (e.g. 3 cartons of 24 = 72). */
  public static Quantity ofUnits(long units, long baseUnitsPerUnit) {
    if (baseUnitsPerUnit <= 0) {
      throw new IllegalArgumentException("Conversion factor must be positive");
    }
    return new Quantity(Math.multiplyExact(units, baseUnitsPerUnit));
  }

  public Quantity plus(Quantity other) {
    return new Quantity(Math.addExact(value, other.value));
  }

  /** Subtracts; fails rather than going below zero. */
  public Quantity minus(Quantity other) {
    return new Quantity(Math.subtractExact(value, other.value));
  }

  public boolean isZero() {
    return value == 0;
  }

  @Override
  public int compareTo(Quantity other) {
    return Long.compare(value, other.value);
  }
}
