import { expect, test } from 'vitest';
import { isTextEntry, usesArrowKeys, watchPixelRatio, wheelZoomFactor } from '../../src/ui/input';

test('wheel zoom is smooth, follows the delta and ignores horizontal-only scrolls', () => {
  expect(wheelZoomFactor({ deltaY: 0, deltaMode: 0, ctrlKey: false })).toBe(1);
  expect(wheelZoomFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false })).toBeCloseTo(Math.exp(0.15), 12);
  expect(wheelZoomFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false })).toBeCloseTo(Math.exp(-0.15), 12);
  expect(wheelZoomFactor({ deltaY: -10, deltaMode: 0, ctrlKey: true })).toBeCloseTo(Math.exp(0.1), 12);    // trackpad pinch
  expect(wheelZoomFactor({ deltaY: -3, deltaMode: 1, ctrlKey: false })).toBeCloseTo(Math.exp(0.072), 12);  // lines × 16 px
  expect(wheelZoomFactor({ deltaY: -2000, deltaMode: 0, ctrlKey: false })).toBeCloseTo(2, 12);             // one event never more than ×2
});

test('only text-entry elements keep the Space key', () => {
  expect(isTextEntry({ tagName: 'INPUT', type: 'range' })).toBe(false);
  expect(isTextEntry({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
  expect(isTextEntry({ tagName: 'SELECT' })).toBe(false);
  expect(isTextEntry({ tagName: 'BUTTON' })).toBe(false);
  expect(isTextEntry({ tagName: 'INPUT', type: 'text' })).toBe(true);
  expect(isTextEntry({ tagName: 'INPUT', type: 'number' })).toBe(true);
  expect(isTextEntry({ tagName: 'TEXTAREA' })).toBe(true);
  expect(isTextEntry({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  expect(isTextEntry(null)).toBe(false);
});

test('fields, sliders, radios and lists keep the arrow keys; buttons and checkboxes do not', () => {
  expect(usesArrowKeys({ tagName: 'INPUT', type: 'number' })).toBe(true);
  expect(usesArrowKeys({ tagName: 'INPUT', type: 'range' })).toBe(true);
  expect(usesArrowKeys({ tagName: 'INPUT', type: 'radio' })).toBe(true);
  expect(usesArrowKeys({ tagName: 'SELECT' })).toBe(true);
  expect(usesArrowKeys({ tagName: 'TEXTAREA' })).toBe(true);
  expect(usesArrowKeys({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
  expect(usesArrowKeys({ tagName: 'BUTTON' })).toBe(false);
  expect(usesArrowKeys({ tagName: 'SECTION' })).toBe(false);
  expect(usesArrowKeys(null)).toBe(false);
});

test('watchPixelRatio reports a change of devicePixelRatio and re-arms for the new value', () => {
  const listeners = new Map<string, () => void>();
  const win = {
    devicePixelRatio: 1,
    matchMedia: (q: string) => ({
      addEventListener: (_: string, fn: () => void) => void listeners.set(q, fn),
      removeEventListener: (_: string, fn: () => void) => { if (listeners.get(q) === fn) listeners.delete(q); },
    }),
  };
  const seen: number[] = [];
  const stop = watchPixelRatio(win, dpr => seen.push(dpr));
  expect([...listeners.keys()]).toEqual(['(resolution: 1dppx)']);
  win.devicePixelRatio = 2; listeners.get('(resolution: 1dppx)')!();
  expect(seen).toEqual([2]);
  expect([...listeners.keys()]).toEqual(['(resolution: 2dppx)']);
  stop();
  expect(listeners.size).toBe(0);
});
