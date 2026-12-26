package com.distributor.platform.imports.application;

import java.util.ArrayList;
import java.util.List;

/** Minimal RFC 4180 reader and writer: quoted fields, doubled quotes, CRLF or LF, optional BOM. */
final class Csv {

  private Csv() {}

  static List<List<String>> parse(String text) {
    String input = text.startsWith("\uFEFF") ? text.substring(1) : text;
    List<List<String>> rows = new ArrayList<>();
    List<String> row = new ArrayList<>();
    StringBuilder field = new StringBuilder();
    boolean quoted = false;
    boolean fieldStarted = false;
    for (int i = 0; i < input.length(); i++) {
      char c = input.charAt(i);
      if (quoted) {
        if (c == '"') {
          if (i + 1 < input.length() && input.charAt(i + 1) == '"') {
            field.append('"');
            i++;
          } else {
            quoted = false;
          }
        } else {
          field.append(c);
        }
      } else if (c == '"' && field.isEmpty() && !fieldStarted) {
        quoted = true;
        fieldStarted = true;
      } else if (c == ',') {
        row.add(field.toString());
        field.setLength(0);
        fieldStarted = false;
      } else if (c == '\n' || c == '\r') {
        if (c == '\r' && i + 1 < input.length() && input.charAt(i + 1) == '\n') {
          i++;
        }
        row.add(field.toString());
        field.setLength(0);
        fieldStarted = false;
        if (!(row.size() == 1 && row.get(0).isEmpty())) {
          rows.add(row);
        }
        row = new ArrayList<>();
      } else {
        field.append(c);
        fieldStarted = true;
      }
    }
    if (quoted) {
      throw new IllegalArgumentException("Unclosed quote");
    }
    if (!field.isEmpty() || !row.isEmpty() || fieldStarted) {
      row.add(field.toString());
      rows.add(row);
    }
    return rows;
  }

  static String line(List<String> fields) {
    StringBuilder out = new StringBuilder();
    for (String field : fields) {
      if (!out.isEmpty()) {
        out.append(',');
      }
      out.append(escape(field));
    }
    return out.append("\r\n").toString();
  }

  private static String escape(String value) {
    String safe = value;
    // Spreadsheet formula injection: a cell that starts with one of these is read as a formula.
    if (!safe.isEmpty() && "=+-@\t\r".indexOf(safe.charAt(0)) >= 0 && !isNumber(safe)) {
      safe = "'" + safe;
    }
    if (safe.contains(",") || safe.contains("\"") || safe.contains("\n") || safe.contains("\r")) {
      return "\"" + safe.replace("\"", "\"\"") + "\"";
    }
    return safe;
  }

  private static boolean isNumber(String value) {
    try {
      Double.parseDouble(value);
      return true;
    } catch (NumberFormatException e) {
      return false;
    }
  }
}
