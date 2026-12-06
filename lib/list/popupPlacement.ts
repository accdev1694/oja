/** Where a small panel goes beside the link that opened it. */

interface Anchor {
  top: number;
  height: number;
}

export interface Placement {
  top: number;
  height: number;
}

const GAP = 8;
const WANTED = 460;
/** Less than this and Google's page cannot be read */
const LEAST = 300;

export function popupPlacement(link: Anchor, screen: number, insets: { top: number; bottom: number }): Placement {
  const first = insets.top + GAP;
  const last = screen - insets.bottom - GAP;
  const below = last - (link.top + link.height + GAP);
  const above = link.top - GAP - first;
  const room = Math.max(below, above);

  if (room < LEAST) {
    // Neither side fits, so it lies over the link
    const height = Math.max(0, Math.min(WANTED, last - first));
    return { top: first + (last - first - height) / 2, height };
  }
  const height = Math.min(WANTED, room);
  return { top: below >= above ? link.top + link.height + GAP : link.top - GAP - height, height };
}
