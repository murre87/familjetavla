/**
 * Keyboard movement for a tab list (the WAI-ARIA tabs pattern): Left/Right
 * move between tabs and wrap around, Home/End jump to the ends. Returns the
 * index to activate and focus, or null for keys the tab list does not handle.
 */
export function tabKeyTarget(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
