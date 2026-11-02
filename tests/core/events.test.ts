import { expect, test } from 'vitest';
import { createAnimation, createDoc } from '../../src/core/model';
import { addEvent, changeEvent, eventKeys, removeEvent, removeEventKey, setEventKey } from '../../src/core/events';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('event definitions and animation keys round trip through Spine 3.8 JSON', () => {
  const added = addEvent(createDoc());
  const named = changeEvent(added.doc, added.name, { int: 4, float: 0.5, string: 'impact', audio: 'hit.wav', volume: 0.7 });
  const anim = createAnimation('attack');
  named.animations.push(anim);
  const keyed = setEventKey(named, anim.id, added.name, 0.25, { int: 9 });
  expect(eventKeys(keyed.animations[0])).toMatchObject([{ name: 'event', time: 0.25, int: 9 }]);
  const json = JSON.parse(writeSpineJson(keyed));
  expect(json.events.event).toMatchObject({ int: 4, string: 'impact', audio: 'hit.wav' });
  expect(json.animations.attack.events[0]).toMatchObject({ name: 'event', time: 0.25, int: 9 });
  const reopened = readSpineJson(JSON.stringify(json)).doc;
  expect(eventKeys(reopened.animations[0])).toHaveLength(1);
  expect(eventKeys(removeEventKey(keyed, anim.id, 'event', 0.25).animations[0])).toHaveLength(0);
  expect(removeEvent(keyed, 'event').extras.events).toEqual({});
});
