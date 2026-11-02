import { expect, test } from 'vitest';
import { dragGizmo, translationGizmo } from '../../src/render/gizmo';

test('pivot axis drags follow local, parent, and world directions without cross-axis drift', () => {
  const world = { a: 0, b: -2, c: 2, d: 0, worldX: 10, worldY: 20 };
  const parent = { ...world, a: 1, b: 0, c: 0, d: 1 };
  const camera = { x: 0, y: 0, zoom: 2 }, size = { width: 800, height: 600 };
  const local = translationGizmo(world, parent, 'local', camera, size);
  expect(local.screen).toEqual([420, 260]);
  expect(dragGizmo(local, 'x', 40, -60, 2)).toEqual([10, 50]);
  const global = translationGizmo(world, parent, 'world', camera, size);
  expect(dragGizmo(global, 'x', 40, -60, 2)).toEqual([30, 20]);
  expect(dragGizmo(global, 'free', 40, -60, 2)).toEqual([30, 50]);
  expect(translationGizmo(world, parent, 'parent', camera, size).x).toEqual([1, 0]);
});
