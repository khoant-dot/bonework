/** Thrown when a Spine JSON file is malformed or uses something Bonework cannot read. */
export class SpineFormatError extends Error {
  override name = 'SpineFormatError';
}
