// SHA-1 (FIPS 180-1), UTF-8 and base64, all by hand: src/io may not use node:crypto, Buffer,
// btoa or TextEncoder (tsconfig.lib.json compiles it with lib ES2022 and no ambient types).

/**
 * UTF-8 bytes of a string. A surrogate without a partner becomes U+FFFD, like TextEncoder does.
 * A byte order mark is ordinary data here, it is not stripped.
 */
export function utf8Encode(s: string): Uint8Array {
  const out = new Uint8Array(s.length * 3); // worst case is 3 bytes per UTF-16 code unit
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
      const low = s.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (low - 0xdc00);
        i++;
      }
    }
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd; // a surrogate that found no partner
    if (cp < 0x80) {
      out[n++] = cp;
    } else if (cp < 0x800) {
      out[n++] = 0xc0 | (cp >> 6);
      out[n++] = 0x80 | (cp & 0x3f);
    } else if (cp < 0x10000) {
      out[n++] = 0xe0 | (cp >> 12);
      out[n++] = 0x80 | ((cp >> 6) & 0x3f);
      out[n++] = 0x80 | (cp & 0x3f);
    } else {
      out[n++] = 0xf0 | (cp >> 18);
      out[n++] = 0x80 | ((cp >> 12) & 0x3f);
      out[n++] = 0x80 | ((cp >> 6) & 0x3f);
      out[n++] = 0x80 | (cp & 0x3f);
    }
  }
  return out.slice(0, n);
}

const BLOCK_BYTES = 64;

/** Folds one 64-byte block of `bytes`, starting at `offset`, into the running state `h`. */
function compress(h: Int32Array, w: Int32Array, bytes: Uint8Array, offset: number): void {
  for (let t = 0; t < 16; t++) {
    const at = offset + 4 * t;
    w[t] = (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
  }
  for (let t = 16; t < 80; t++) {
    const x = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
    w[t] = (x << 1) | (x >>> 31);
  }
  let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
  for (let t = 0; t < 80; t++) {
    let f: number, k: number;
    if (t < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
    else if (t < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
    else if (t < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
    else { f = b ^ c ^ d; k = 0xca62c1d6; }
    const next = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) | 0; // the sum stays exact below 2^53
    e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = next;
  }
  h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0;
}

/** The 20-byte SHA-1 digest of `data`. */
export function sha1(data: Uint8Array): Uint8Array {
  const h = Int32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0);
  const w = new Int32Array(80);
  const length = data.length;
  const fullBytes = length - (length % BLOCK_BYTES);
  for (let offset = 0; offset < fullBytes; offset += BLOCK_BYTES) compress(h, w, data, offset);

  // Padding (FIPS 180-1 section 4): a 1 bit, zeros, then the length in bits as a 64-bit big-endian number.
  // Only the last one or two blocks are built, so the input is never copied as a whole.
  const rest = length - fullBytes;
  const tail = new Uint8Array(rest < 56 ? 64 : 128);
  tail.set(data.subarray(fullBytes));
  tail[rest] = 0x80;
  const bitsHigh = Math.floor(length / 0x20000000); // length * 8 / 2^32
  const bitsLow = (length * 8) >>> 0; // length * 8 mod 2^32
  for (let i = 0; i < 4; i++) {
    tail[tail.length - 8 + i] = (bitsHigh >>> (24 - 8 * i)) & 0xff;
    tail[tail.length - 4 + i] = (bitsLow >>> (24 - 8 * i)) & 0xff;
  }
  for (let offset = 0; offset < tail.length; offset += BLOCK_BYTES) compress(h, w, tail, offset);

  const digest = new Uint8Array(20);
  for (let i = 0; i < 20; i++) digest[i] = (h[i >> 2] >>> (24 - 8 * (i & 3))) & 0xff;
  return digest;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Standard base64 alphabet, padded with '='. */
export function base64(data: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < data.length; i += 3) {
    const v = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    out += BASE64_ALPHABET[v >> 18] + BASE64_ALPHABET[(v >> 12) & 63] + BASE64_ALPHABET[(v >> 6) & 63] + BASE64_ALPHABET[v & 63];
  }
  const left = data.length - i;
  if (left === 1) {
    const v = data[i] << 16;
    out += BASE64_ALPHABET[v >> 18] + BASE64_ALPHABET[(v >> 12) & 63] + '==';
  } else if (left === 2) {
    const v = (data[i] << 16) | (data[i + 1] << 8);
    out += BASE64_ALPHABET[v >> 18] + BASE64_ALPHABET[(v >> 12) & 63] + BASE64_ALPHABET[(v >> 6) & 63] + '=';
  }
  return out;
}

/** base64(sha1(utf8Encode(text))) without the trailing '='; always 27 characters. */
export function sha1Base64(text: string): string {
  return base64(sha1(utf8Encode(text))).replace(/=+$/, '');
}
