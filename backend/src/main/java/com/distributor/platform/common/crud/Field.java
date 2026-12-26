package com.distributor.platform.common.crud;

import java.util.Set;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/**
 * One property of a resource: its JSON name, column, type and rules. Immutable; the fluent methods
 * return a changed copy.
 */
public record Field(
    String json,
    String column,
    FieldType type,
    Access access,
    boolean isRequired,
    boolean isNullable,
    @Nullable Long min,
    @Nullable Long max,
    @Nullable Pattern pattern,
    Set<String> allowed,
    @Nullable String refTable) {

  /** Who may write the field. */
  public enum Access {
    /** Settable at creation only. */
    CREATE_ONLY,
    /** Settable at creation and by PATCH. */
    READ_WRITE,
    /** Output only; the service or database sets it. */
    READ_ONLY
  }

  public static Field of(String json, String column, FieldType type) {
    return new Field(
        json, column, type, Access.READ_WRITE, false, false, null, null, null, Set.of(), null);
  }

  public static Field string(String json, String column) {
    return of(json, column, FieldType.STRING);
  }

  public static Field string(String json) {
    return of(json, snake(json), FieldType.STRING);
  }

  public static Field integer(String json, String column) {
    return of(json, column, FieldType.INT);
  }

  public static Field longValue(String json, String column) {
    return of(json, column, FieldType.LONG);
  }

  public static Field bool(String json, String column) {
    return of(json, column, FieldType.BOOLEAN);
  }

  public static Field date(String json, String column) {
    return of(json, column, FieldType.DATE);
  }

  public static Field uuid(String json, String column) {
    return of(json, column, FieldType.UUID);
  }

  public static Field enumeration(String json, String column, String... values) {
    return new Field(
        json,
        column,
        FieldType.ENUM,
        Access.READ_WRITE,
        false,
        false,
        null,
        null,
        null,
        Set.of(values),
        null);
  }

  public Field required() {
    return new Field(
        json, column, type, access, true, isNullable, min, max, pattern, allowed, refTable);
  }

  public Field nullable() {
    return new Field(
        json, column, type, access, isRequired, true, min, max, pattern, allowed, refTable);
  }

  public Field createOnly() {
    return new Field(
        json,
        column,
        type,
        Access.CREATE_ONLY,
        isRequired,
        isNullable,
        min,
        max,
        pattern,
        allowed,
        refTable);
  }

  public Field readOnly() {
    return new Field(
        json,
        column,
        type,
        Access.READ_ONLY,
        isRequired,
        isNullable,
        min,
        max,
        pattern,
        allowed,
        refTable);
  }

  /** Length bounds for strings, value bounds for numbers. */
  public Field range(long minimum, long maximum) {
    return new Field(
        json,
        column,
        type,
        access,
        isRequired,
        isNullable,
        minimum,
        maximum,
        pattern,
        allowed,
        refTable);
  }

  public Field atLeast(long minimum) {
    return new Field(
        json,
        column,
        type,
        access,
        isRequired,
        isNullable,
        minimum,
        max,
        pattern,
        allowed,
        refTable);
  }

  public Field atMost(long maximum) {
    return new Field(
        json,
        column,
        type,
        access,
        isRequired,
        isNullable,
        min,
        maximum,
        pattern,
        allowed,
        refTable);
  }

  public Field pattern(String regex) {
    return new Field(
        json,
        column,
        type,
        access,
        isRequired,
        isNullable,
        min,
        max,
        Pattern.compile(regex),
        allowed,
        refTable);
  }

  /**
   * The value must be the id of a live row of this table (archived rows give RESOURCE_ARCHIVED).
   */
  public Field references(String table) {
    return new Field(
        json, column, type, access, isRequired, isNullable, min, max, pattern, allowed, table);
  }

  public boolean writableOnCreate() {
    return access != Access.READ_ONLY;
  }

  public boolean writableOnUpdate() {
    return access == Access.READ_WRITE;
  }

  private static String snake(String camel) {
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < camel.length(); i++) {
      char c = camel.charAt(i);
      if (Character.isUpperCase(c)) {
        out.append('_').append(Character.toLowerCase(c));
      } else {
        out.append(c);
      }
    }
    return out.toString();
  }
}
