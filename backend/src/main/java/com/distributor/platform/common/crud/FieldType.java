package com.distributor.platform.common.crud;

/** JSON/database types the generic resource engine understands. */
public enum FieldType {
  STRING,
  INT,
  LONG,
  BOOLEAN,
  DATE,
  UUID,
  ENUM,
  /** smallint[] column, JSON array of integers. */
  INT_ARRAY
}
