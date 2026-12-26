package com.distributor.platform.common.messaging;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Runs a side effect only after the surrounding transaction committed. Used for messages that carry
 * one-time secrets (invitation and reset links), which must not be stored in the outbox in plain
 * text. Failures are logged; the user can request the message again.
 */
public final class AfterCommit {

  private static final Logger LOG = LoggerFactory.getLogger(AfterCommit.class);

  private AfterCommit() {}

  public static void run(String what, Runnable action) {
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      throw new IllegalStateException("AfterCommit needs an active transaction");
    }
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void afterCommit() {
            try {
              action.run();
            } catch (RuntimeException e) {
              LOG.error("After-commit action '{}' failed", what, e);
            }
          }
        });
  }
}
