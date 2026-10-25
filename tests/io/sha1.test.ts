import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { base64, sha1, sha1Base64, utf8Encode } from '../../src/io/sha1';
test('sha1 vectors', () => {
  expect(sha1Base64('abc')).toBe('qZk+NkcGgWq6PiVxeFDCbJzQ2J0');
  expect(sha1Base64('')).toBe('2jmj7l5rSw0yVb/vlWAYkK/YBwk');
  expect(sha1Base64('a'.repeat(1000))).toBe('KR6abGaZSUm1e6XmUDYemPw2sbo');
  expect(sha1Base64('Xương sườn')).toBe('X/ol0+uQA7Rw+myyvmAgHUy3aaU');
});
test('base64 padding', () => expect(base64(new Uint8Array([1, 2, 3, 4]))).toBe('AQIDBA=='));

// Beyond the brief: raw digests, utf8Encode, the whole base64 alphabet, and node:crypto as an oracle
// (allowed here in tests; src/io must not import it).
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const bytesOf = (s: string) => new TextEncoder().encode(s);
const units = (...codeUnits: number[]) => String.fromCharCode(...codeUnits); // build lone surrogates and the BOM without escapes
const pseudoRandomBytes = (n: number) => {
  let seed = 0x2545f491;
  return Uint8Array.from({ length: n }, () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24);
};
const oracleSha1 = (data: Uint8Array) => createHash('sha1').update(data).digest('hex');

test('sha1 gives the FIPS 180-1 reference digests', () => {
  expect(hex(sha1(bytesOf('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
  expect(hex(sha1(bytesOf('')))).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
  expect(hex(sha1(bytesOf('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe('84983e441c3bd26ebaae4aa1f95129e5e54670f1');
  expect(hex(sha1(bytesOf('a'.repeat(1_000_000))))).toBe('34aa973cd4c4daa4f61eeb2bdbad27316534016f');
});
test('sha1 returns 20 bytes', () => expect(sha1(bytesOf('abc'))).toHaveLength(20));
test('sha1 agrees with node:crypto at every length through the padding boundaries', () => {
  const pool = pseudoRandomBytes(310);
  for (let n = 0; n <= 300; n++) {
    const data = pool.subarray(3, 3 + n); // non-zero byteOffset on purpose
    expect(hex(sha1(data))).toBe(oracleSha1(data));
  }
});
test('sha1 agrees with node:crypto on a large input', () => {
  const data = pseudoRandomBytes((1 << 20) + 17);
  expect(hex(sha1(data))).toBe(oracleSha1(data));
});
test('sha1 leaves its input untouched', () => {
  const data = pseudoRandomBytes(200), copy = data.slice();
  sha1(data);
  expect(data).toEqual(copy);
});

test('utf8Encode produces the standard UTF-8 bytes', () => {
  expect(Array.from(utf8Encode(''))).toEqual([]);
  expect(Array.from(utf8Encode('A'))).toEqual([0x41]);
  expect(Array.from(utf8Encode('é'))).toEqual([0xc3, 0xa9]);
  expect(Array.from(utf8Encode('€'))).toEqual([0xe2, 0x82, 0xac]);
  expect(Array.from(utf8Encode('😀'))).toEqual([0xf0, 0x9f, 0x98, 0x80]);
  expect(Array.from(utf8Encode(String.fromCodePoint(0x20000)))).toEqual([0xf0, 0xa0, 0x80, 0x80]); // plane 2
  expect(Array.from(utf8Encode(String.fromCodePoint(0x10ffff)))).toEqual([0xf4, 0x8f, 0xbf, 0xbf]); // last code point
  expect(Array.from(utf8Encode(units(0xfeff)))).toEqual([0xef, 0xbb, 0xbf]); // a BOM is data here, not stripped
});
test('utf8Encode agrees with TextEncoder, lone surrogates included', () => {
  const samples = [
    '', 'plain ascii {"a":1}', 'Xương sườn', 'xương'.normalize('NFD'), '日本語のテキスト', 'tab\tnul\0end', '😀 mixed 🎉 𝒳',
    units(0xd800), // lone high surrogate
    'a' + units(0xdc00) + 'b', // lone low surrogate between letters
    'tail' + units(0xd83d), // high surrogate at the very end
    units(0xd83d, 0xd83d, 0xde00), // lone high surrogate, then a valid pair
    units(0xde00, 0xd83d), // low then high: both lone
  ];
  for (const s of samples) expect(Array.from(utf8Encode(s))).toEqual(Array.from(bytesOf(s)));
});
// Big inputs: a failing toEqual on megabyte-sized arrays would spend minutes printing a diff, so report the first mismatch instead.
const firstDifference = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return `length ${a.length} vs ${b.length}`;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return `byte ${i}: ${a[i]} vs ${b[i]}`;
  return 'identical';
};
test('utf8Encode handles a long string', () => {
  const s = 'ư€😀a'.repeat(50_000);
  expect(firstDifference(utf8Encode(s), bytesOf(s))).toBe('identical');
});
test('utf8Encode matches TextEncoder for every Unicode scalar value', () => {
  const chars: string[] = [];
  for (let cp = 0; cp <= 0x10ffff; cp++) if (cp < 0xd800 || cp > 0xdfff) chars.push(String.fromCodePoint(cp));
  const all = chars.join('');
  expect(firstDifference(utf8Encode(all), bytesOf(all))).toBe('identical');
});

test('base64 matches the RFC 4648 vectors', () => {
  const vectors: Array<[string, string]> = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']];
  for (const [text, expected] of vectors) expect(base64(bytesOf(text))).toBe(expected);
});
test('base64 agrees with Buffer over the whole alphabet and all padding cases', () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let n = 0; n <= 256; n++) expect(base64(all.subarray(0, n))).toBe(Buffer.from(all.subarray(0, n)).toString('base64'));
});
test('sha1Base64 is 27 base64 characters without padding and agrees with node:crypto', () => {
  for (const s of ['', 'abc', 'Xương sườn', '😀', '{"skeleton":{"spine":"3.8.75"}}'.repeat(100)]) {
    const out = sha1Base64(s);
    expect(out).toMatch(/^[A-Za-z0-9+/]{27}$/);
    expect(out).toBe(createHash('sha1').update(s, 'utf8').digest('base64').replace(/=+$/, ''));
  }
});
