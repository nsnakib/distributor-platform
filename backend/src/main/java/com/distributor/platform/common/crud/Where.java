package com.distributor.platform.common.crud;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A growing SQL condition with named parameters. */
public final class Where {

  private final List<String> clauses = new ArrayList<>();
  private final Map<String, Object> params = new LinkedHashMap<>();
  private int counter;

  /** Adds "clause" (use :name placeholders registered with {@link #param}). */
  public Where and(String clause) {
    clauses.add("(" + clause + ")");
    return this;
  }

  /** Registers a named parameter and returns its placeholder, e.g. ":p3". */
  public String param(Object value) {
    String name = "w" + counter++;
    params.put(name, value);
    return ":" + name;
  }

  public Where and(String clauseWithOnePlaceholder, Object value) {
    return and(clauseWithOnePlaceholder.replace("?", param(value)));
  }

  /** Adds the other condition, renaming its parameters so they cannot clash with this one's. */
  public Where merge(Where other) {
    Map<String, String> renamed = new LinkedHashMap<>();
    other.params.forEach((name, value) -> renamed.put(":" + name, param(value)));
    for (String clause : other.clauses) {
      String text = clause;
      // Placeholders are replaced through a marker first so one rename cannot hit another.
      int marker = 0;
      Map<String, String> pending = new LinkedHashMap<>();
      for (Map.Entry<String, String> entry : renamed.entrySet()) {
        String token = "@@" + marker++ + "@@";
        text = text.replaceAll(java.util.regex.Pattern.quote(entry.getKey()) + "\\b", token);
        pending.put(token, entry.getValue());
      }
      for (Map.Entry<String, String> entry : pending.entrySet()) {
        text = text.replace(entry.getKey(), entry.getValue());
      }
      clauses.add(text);
    }
    return this;
  }

  public String sql() {
    return clauses.isEmpty() ? "true" : String.join(" AND ", clauses);
  }

  public Map<String, Object> params() {
    return params;
  }

  public boolean isEmpty() {
    return clauses.isEmpty();
  }
}
