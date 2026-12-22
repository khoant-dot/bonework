import { describe, expect, it } from 'vitest';
import { blockSpan, changedTracks, rowsToFollow, scrollToShow, type RowRef } from '../../src/ui/dopesheet-follow';

// A slot with one track, bone a with two, bone b with one, and the draw order track, which has no heading.
const rows: RowRef[] = [
  { block: 'slot:s1' }, { block: 'slot:s1', track: 's1-color' },
  { block: 'bone:a' }, { block: 'bone:a', track: 'a-rotate' }, { block: 'bone:a', track: 'a-translate' },
  { block: 'bone:b' }, { block: 'bone:b', track: 'b-rotate' },
  { block: 'drawOrder', track: 'drawOrder' },
];

describe('blockSpan', () => {
  it('covers the heading of a bone and the tracks under it', () => {
    expect(blockSpan(rows, 'bone:a')).toEqual({ first: 2, last: 4 });
  });
  it('finds nothing for a bone that has no row', () => {
    expect(blockSpan(rows, 'bone:missing')).toBeNull();
  });
});

describe('rowsToFollow', () => {
  it('goes to the bone whose track changed', () => {
    expect(rowsToFollow(rows, new Set(['b-rotate']), [])).toEqual({ first: 5, last: 6 });
  });
  it('goes to a changed track that has no heading', () => {
    expect(rowsToFollow(rows, new Set(['drawOrder']), [])).toEqual({ first: 7, last: 7 });
  });
  it('goes to the selected bone when several bones changed at once', () => {
    expect(rowsToFollow(rows, new Set(['a-rotate', 'b-rotate', 's1-color']), ['bone:b', 'slot:s1'])).toEqual({ first: 5, last: 6 });
  });
  it('stays when several bones changed and none of them is selected', () => {
    expect(rowsToFollow(rows, new Set(['a-rotate', 'b-rotate']), ['slot:s1'])).toBeNull();
  });
  it('stays when nothing changed', () => {
    expect(rowsToFollow(rows, new Set(), ['bone:a'])).toBeNull();
  });
});

describe('changedTracks', () => {
  it('names the tracks whose timeline was replaced and the tracks that are new', () => {
    const rotate = [{ time: 0 }], translate = [{ time: 0 }];
    const before = new Map<string, unknown>([['a-rotate', rotate], ['a-translate', translate]]);
    const now = [{ id: 'a-rotate', source: rotate }, { id: 'a-translate', source: [{ time: 0 }] }, { id: 'b-rotate', source: [] }];
    expect([...changedTracks(before, now)]).toEqual(['a-translate', 'b-rotate']);
  });
});

describe('scrollToShow', () => {
  // A view 200 high whose first 24 are covered by the fixed frame ruler.
  const view = (scrollTop: number) => ({ scrollTop, height: 200, fixedTop: 24 });
  it('stays when the rows already show', () => {
    expect(scrollToShow(view(100), 130, 250)).toBe(100);
  });
  it('puts rows that are above the view right under the ruler', () => {
    expect(scrollToShow(view(300), 120, 192)).toBe(96);
  });
  it('brings rows that are below the view up just far enough', () => {
    expect(scrollToShow(view(0), 240, 312)).toBe(112);
  });
  it('starts at the first row when the rows are taller than the view', () => {
    expect(scrollToShow(view(0), 240, 600)).toBe(216);
  });
  it('never scrolls above the start', () => {
    expect(scrollToShow(view(50), 10, 58)).toBe(0);
  });
});
