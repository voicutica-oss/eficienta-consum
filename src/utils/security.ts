import { AppStorageState, SecuritySettings } from '../types/fleet';
import { sanitizeMonthlyFinancials, sanitizeMonthlyFuelPrices } from './fuelPrices';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(length = 16): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += BASE32_ALPHABET[bytes[i] % 32];
  }
  return out;
}

export function decodeBase32(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

// Pure JS SHA-1 for 100% offline TOTP support on all devices (Phone & PC, HTTP or HTTPS)
function sha1(bytes: Uint8Array): Uint8Array {
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    words[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
  }
  const bitLen = bytes.length * 8;
  words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
  words[((bitLen + 64) >> 9 << 4) + 15] = bitLen;

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Array<number>(80);
  for (let i = 0; i < words.length; i += 16) {
    for (let t = 0; t < 16; t++) {
      w[t] = words[i + t] | 0;
    }
    for (let t = 16; t < 80; t++) {
      const n = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
      w[t] = (n << 1) | (n >>> 31);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let t = 0; t < 80; t++) {
      let f = 0;
      let k = 0;
      if (t < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (t < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (t < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) | 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  const digest = new Uint8Array(20);
  const hs = [h0, h1, h2, h3, h4];
  for (let i = 0; i < 5; i++) {
    digest[i * 4] = (hs[i] >>> 24) & 0xff;
    digest[i * 4 + 1] = (hs[i] >>> 16) & 0xff;
    digest[i * 4 + 2] = (hs[i] >>> 8) & 0xff;
    digest[i * 4 + 3] = hs[i] & 0xff;
  }
  return digest;
}

function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  let k = key;
  if (k.length > blockSize) {
    k = sha1(k);
  }
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(k);

  const oKeyPad = new Uint8Array(blockSize + 20);
  const iKeyPad = new Uint8Array(blockSize + message.length);

  for (let i = 0; i < blockSize; i++) {
    oKeyPad[i] = paddedKey[i] ^ 0x5c;
    iKeyPad[i] = paddedKey[i] ^ 0x36;
  }
  iKeyPad.set(message, blockSize);
  const innerHash = sha1(iKeyPad);
  oKeyPad.set(innerHash, blockSize);
  return sha1(oKeyPad);
}

export function generateTotpCode(secretBase32: string, timeMs = Date.now(), stepOffset = 0): string {
  const key = decodeBase32(secretBase32);
  if (key.length === 0) return '';
  const counter = Math.floor(timeMs / 1000 / 30) + stepOffset;
  const msg = new Uint8Array(8);
  let tmp = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = tmp & 0xff;
    tmp = Math.floor(tmp / 256);
  }
  const hash = hmacSha1(key, msg);
  const offset = hash[hash.length - 1] & 0x0f;
  const binary =
    ((hash[offset] & 0x7f) << 24) |
    ((hash[offset + 1] & 0xff) << 16) |
    ((hash[offset + 2] & 0xff) << 8) |
    (hash[offset + 3] & 0xff);
  return String(binary % 1000000).padStart(6, '0');
}

export function getTotpSecondsRemaining(timeMs = Date.now()): number {
  return 30 - (Math.floor(timeMs / 1000) % 30);
}

export function buildOtpAuthUri(secretBase32: string, account = 'ConsumFlota'): string {
  const issuer = encodeURIComponent('ConsumFlota');
  const label = encodeURIComponent(`ConsumFlota:${account}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function verifyTwoStepCode(
  inputCode: string,
  security: SecuritySettings
): { valid: boolean; method: 'totp' | 'backup' | null } {
  const clean = inputCode.replace(/\s+/g, '').trim();
  if (!clean) return { valid: false, method: null };

  const backup = (security.twoFactorCode || '998877').trim();
  if (clean === backup) {
    return { valid: true, method: 'backup' };
  }

  if (security.totpEnabled && security.totpSecret) {
    const now = Date.now();
    for (const offset of [-1, 0, 1]) {
      if (generateTotpCode(security.totpSecret, now, offset) === clean) {
        return { valid: true, method: 'totp' };
      }
    }
  }

  return { valid: false, method: null };
}

// Encode / decode offline encrypted backup JSON for safe transfer between PC and Phone
export async function exportEncryptedBackup(
  state: AppStorageState,
  pin: string
): Promise<string> {
  const payload = JSON.stringify({
    v: 1,
    exportedAt: new Date().toISOString(),
    data: state,
  });

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(pin || '1234'),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      enc.encode(payload)
    );

    const toB64 = (buf: Uint8Array) => {
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      return btoa(bin);
    };

    return JSON.stringify({
      format: 'CONSUMFLOTA_ENCRYPTED_V1',
      alg: 'AES-256-GCM',
      salt: toB64(salt),
      iv: toB64(iv),
      ciphertext: toB64(new Uint8Array(encrypted)),
    }, null, 2);
  }

  throw new Error('Criptarea AES necesită un context HTTPS / localhost.');
}

export async function importEncryptedBackup(
  rawText: string,
  pin: string
): Promise<AppStorageState> {
  const parsed = JSON.parse(rawText);
  if (parsed?.format !== 'CONSUMFLOTA_ENCRYPTED_V1') {
    throw new Error('Fișierul nu este un backup criptat ConsumFlotă valid.');
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Decriptarea AES necesită un context HTTPS / localhost.');
  }

  const fromB64 = (b64: string) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  };

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const salt = fromB64(parsed.salt);
  const iv = fromB64(parsed.iv);
  const ciphertext = fromB64(parsed.ciphertext);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(pin || '1234'),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );
  const inner = JSON.parse(dec.decode(decrypted));
  if (!inner?.data || !Array.isArray(inner.data.gits)) {
    throw new Error('Structură de backup invalidă.');
  }
  const data = inner.data as AppStorageState;
  return {
    ...data,
    monthlyFuelPrices: sanitizeMonthlyFuelPrices(data.monthlyFuelPrices),
    monthlyFinancials: sanitizeMonthlyFinancials(data.monthlyFinancials),
  };
}
