import crypto from "node:crypto";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;

const TEMP_PASS_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const TEMP_PASS_LOWER = "abcdefghijkmnopqrstuvwxyz";
const TEMP_PASS_DIGITS = "23456789";
const TEMP_PASS_SYMBOLS = "!@#$%*-_=+?";
const TEMP_PASS_ALL =
  TEMP_PASS_UPPER + TEMP_PASS_LOWER + TEMP_PASS_DIGITS + TEMP_PASS_SYMBOLS;

export function generateTemporaryPassword(length = 16): string {
  const normalized = Number.isFinite(length) ? Math.floor(length) : 16;
  const safeLength = Math.max(16, Math.min(64, normalized));
  const chars: string[] = [
    TEMP_PASS_UPPER[crypto.randomInt(TEMP_PASS_UPPER.length)]!,
    TEMP_PASS_LOWER[crypto.randomInt(TEMP_PASS_LOWER.length)]!,
    TEMP_PASS_DIGITS[crypto.randomInt(TEMP_PASS_DIGITS.length)]!,
    TEMP_PASS_SYMBOLS[crypto.randomInt(TEMP_PASS_SYMBOLS.length)]!,
  ];

  for (let i = chars.length; i < safeLength; i += 1) {
    chars.push(TEMP_PASS_ALL[crypto.randomInt(TEMP_PASS_ALL.length)]!);
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join("");
}

export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto
    .scryptSync(plainPassword, salt, KEY_LENGTH, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    })
    .toString("hex");

  return `scrypt$${salt}$${derivedKey}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  if (!plainPassword || !storedHash) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;

  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex)) {
    return false;
  }

  try {
    const derived = crypto.scryptSync(plainPassword, salt, KEY_LENGTH, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    });
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (derived.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}
