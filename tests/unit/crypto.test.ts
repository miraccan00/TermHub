import { describe, it, expect, beforeAll } from 'vitest';
import { initEncryptionKey, encrypt, decrypt } from '../../server/crypto.js';

describe('Crypto Module', () => {
  beforeAll(() => {
    initEncryptionKey('test-secret-key-for-crypto-tests');
  });

  describe('encrypt / decrypt', () => {
    it('should round-trip a plaintext string', () => {
      // Arrange
      const plaintext = 'my-ssh-password-123';

      // Act
      const ciphertext = encrypt(plaintext);
      const result = decrypt(ciphertext);

      // Assert
      expect(ciphertext).not.toBe(plaintext);
      expect(result).toBe(plaintext);
    });

    it('should produce different ciphertexts for identical inputs (random IV)', () => {
      // Arrange
      const plaintext = 'same-password';

      // Act
      const cipher1 = encrypt(plaintext);
      const cipher2 = encrypt(plaintext);

      // Assert
      expect(cipher1).not.toBe(cipher2);
      expect(decrypt(cipher1)).toBe(plaintext);
      expect(decrypt(cipher2)).toBe(plaintext);
    });

    it('should return empty string for empty input', () => {
      // Arrange
      const plaintext = '';

      // Act
      const result = encrypt(plaintext);

      // Assert
      expect(result).toBe('');
    });

    it('should handle special characters and unicode', () => {
      // Arrange
      const plaintext = 'p@$$w0rd!#%^&*()_+ türkçe 日本語 🔐';

      // Act
      const ciphertext = encrypt(plaintext);
      const result = decrypt(ciphertext);

      // Assert
      expect(result).toBe(plaintext);
    });

    it('should handle very long strings', () => {
      // Arrange
      const plaintext = 'A'.repeat(10000);

      // Act
      const ciphertext = encrypt(plaintext);
      const result = decrypt(ciphertext);

      // Assert
      expect(result).toBe(plaintext);
    });
  });

  describe('tamper detection', () => {
    it('should throw on tampered ciphertext data', () => {
      // Arrange
      const ciphertext = encrypt('secret');
      const parts = ciphertext.split(':');
      parts[2] = parts[2].replace(/.$/, parts[2].endsWith('0') ? '1' : '0');
      const tampered = parts.join(':');

      // Act & Assert
      expect(() => decrypt(tampered)).toThrow();
    });

    it('should throw on tampered auth tag', () => {
      // Arrange
      const ciphertext = encrypt('secret');
      const parts = ciphertext.split(':');
      parts[1] = 'a'.repeat(32);
      const tampered = parts.join(':');

      // Act & Assert
      expect(() => decrypt(tampered)).toThrow();
    });

    it('should throw on invalid ciphertext format', () => {
      // Arrange
      const invalid = 'not-a-valid-ciphertext';

      // Act & Assert
      expect(() => decrypt(invalid)).toThrow('Invalid ciphertext format');
    });

    it('should throw on ciphertext with wrong number of parts', () => {
      // Arrange
      const invalid = 'part1:part2';

      // Act & Assert
      expect(() => decrypt(invalid)).toThrow('Invalid ciphertext format');
    });
  });

  describe('edge cases', () => {
    it('should decrypt empty ciphertext as empty string', () => {
      // Arrange & Act
      const result = decrypt('');

      // Assert
      expect(result).toBe('');
    });

    it('should handle multiline strings (private keys)', () => {
      // Arrange
      const privateKey = `-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEA0Z3VS5JJcds3xfn/ygW...
more lines here...
-----END RSA PRIVATE KEY-----`;

      // Act
      const ciphertext = encrypt(privateKey);
      const result = decrypt(ciphertext);

      // Assert
      expect(result).toBe(privateKey);
    });
  });
});
