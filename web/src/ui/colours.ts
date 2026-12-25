// Channel and pattern colours (PLAN.md §36.3). Eight theme colours, --ch-0 to --ch-7 in style.css,
// by channel index, so a part has the same colour in the grid, the mixer and the song view.
export const CHANNEL_COLOURS = 8;

/** A channel's colour as a CSS value. */
export const channelColour = (ch: number) => `var(--ch-${((ch % CHANNEL_COLOURS) + CHANNEL_COLOURS) % CHANNEL_COLOURS})`;

/**
 * A pattern's colour as a CSS value, from the first word of its name, so "groove" and "groove b"
 * share one. An unnamed pattern takes its index.
 */
export const patternColour = (name: string, index: number) => `var(--ch-${patternColourIndex(name, index)})`;

/** The palette index behind patternColour. */
export function patternColourIndex(name: string, index: number): number {
  const word = name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  let h = index;
  if (word) { h = 0; for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0; }
  return h % CHANNEL_COLOURS;
}

/** The eight resolved colours, for canvas drawing. Read again after a theme change. */
export function resolvedChannelColours(el: Element = document.documentElement): string[] {
  const cs = getComputedStyle(el);
  return Array.from({ length: CHANNEL_COLOURS }, (_, i) => cs.getPropertyValue(`--ch-${i}`).trim() || "#888");
}
