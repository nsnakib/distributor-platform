package com.distributor.platform.common.storage;

/** Where uploaded and generated files live (local directory now; object storage later). */
public interface FileStore {

  void put(String key, byte[] content);

  byte[] get(String key);
}
