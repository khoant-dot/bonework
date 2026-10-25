export type Id = string;

let counter = 0;

function randomBase36(length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += Math.floor(Math.random() * 36).toString(36);
  return out;
}

/**
 * prefix + base36 counter + 6 random base36 characters.
 * The counter keeps ids unique within a session. The random suffix has a fixed width, so
 * `counter + suffix` stays unambiguous, and it keeps ids from different sessions apart.
 */
export function newId(prefix: string): Id {
  return prefix + (counter++).toString(36) + randomBase36(6);
}
