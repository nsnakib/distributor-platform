package com.distributor.platform.console.infrastructure;

import com.distributor.platform.common.config.AppProperties;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

/**
 * Encrypts platform admins' TOTP secrets at rest (platform_admins.totp_secret_enc): AES-256-GCM
 * with the key from TOTP_ENCRYPTION_KEY (base64, 32 bytes). Stored as 12-byte nonce || ciphertext
 * || 16-byte tag; the admin id is the associated data, so a value cannot be moved to another row.
 */
@Component
public final class TotpSecretCipher {

  private static final SecureRandom RANDOM = new SecureRandom();
  private final SecretKeySpec key;

  public TotpSecretCipher(AppProperties properties) {
    byte[] raw = Base64.getDecoder().decode(properties.security().totpEncryptionKey());
    if (raw.length != 32) {
      throw new IllegalStateException("TOTP_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    }
    this.key = new SecretKeySpec(raw, "AES");
  }

  public byte[] encrypt(String secret, String adminId) {
    try {
      byte[] nonce = new byte[12];
      RANDOM.nextBytes(nonce);
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, nonce));
      cipher.updateAAD(adminId.getBytes(StandardCharsets.UTF_8));
      byte[] sealed = cipher.doFinal(secret.getBytes(StandardCharsets.UTF_8));
      return ByteBuffer.allocate(nonce.length + sealed.length).put(nonce).put(sealed).array();
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  public String decrypt(byte[] stored, String adminId) {
    try {
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, stored, 0, 12));
      cipher.updateAAD(adminId.getBytes(StandardCharsets.UTF_8));
      return new String(cipher.doFinal(stored, 12, stored.length - 12), StandardCharsets.UTF_8);
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("Could not decrypt a TOTP secret", e);
    }
  }
}
