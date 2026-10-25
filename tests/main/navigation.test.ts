import { expect, test } from 'vitest';
import { isAppUrl } from '../../src/main/navigation';

test('only pages of the app itself count as the app', () => {
  const base = 'file:///C:/Users/me/bonework/out/renderer/';
  expect(isAppUrl('file:///C:/Users/me/bonework/out/renderer/index.html', base)).toBe(true);
  expect(isAppUrl('file:///C:/Users/me/bonework/out/renderer/render-test.html', base)).toBe(true);
  expect(isAppUrl('file:///C:/Users/me/Desktop/evil.html', base)).toBe(false);
  expect(isAppUrl('https://example.com/', base)).toBe(false);
  expect(isAppUrl('http://localhost:5173/index.html', 'http://localhost:5173/')).toBe(true);
  expect(isAppUrl('http://localhost:51730/x', 'http://localhost:5173/')).toBe(false);
});

test('file URLs compare by decoded path, so folders with spaces or Vietnamese names still count', () => {
  const base = 'file:///C:/Users/me/D%E1%BB%B1%20%C3%A1n/out/renderer/';
  expect(isAppUrl('file:///c:/Users/me/D%E1%BB%B1%20%C3%A1n/out/renderer/index.html', base)).toBe(true);
  expect(isAppUrl('file:///C:/Users/me/D%E1%BB%B1%20%C3%A1n/out/renderer/../../evil.html', base)).toBe(false);
  expect(isAppUrl('not a url', base)).toBe(false);
});
