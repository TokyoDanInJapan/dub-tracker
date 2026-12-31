// Limits on the undo history.

/** At most this many undo steps. */
export const UNDO_MAX_STEPS = 300;
/**
 * At most this many characters of song JSON in the undo history (about 256 MB as UTF-16), so a
 * dense 64-channel song cannot fill memory. The newest UNDO_MIN_STEPS steps are always kept.
 */
export const UNDO_MAX_CHARS = 128 * 1024 * 1024;
export const UNDO_MIN_STEPS = 10;

/** Drop the oldest undo steps beyond the step and size limits. */
export function trimUndo(stack: { song: string }[]): void {
  let chars = 0;
  for (const s of stack) chars += s.song.length;
  while (stack.length > UNDO_MAX_STEPS || (chars > UNDO_MAX_CHARS && stack.length > UNDO_MIN_STEPS)) {
    chars -= stack.shift()!.song.length;
  }
}
