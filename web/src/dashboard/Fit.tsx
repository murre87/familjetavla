import { useLayoutEffect, useRef } from "react";

/**
 * Smallest scale we accept – below this text gets too small to read across the
 * room, so the area scrolls instead (designsystem A, #118: the old 20 % floor
 * could shrink a box to unreadable). 60 % of 15 px body text is 9 px at the
 * very worst, and only in the bottom row / quick-add form; the top boxes and
 * the week stop at 85 % / 100 % (floor/noShrink below).
 */
const MIN = 0.6;

/**
 * An area that fits its content on a tablet. When CSS puts it in fit mode (fixed height, see `.fit`
 * in styles.css) and the content is taller, the content is scaled down until it fits, but never
 * below the readable floor: then the area scrolls as a last resort.
 * On phones the area is a normal block and the page scrolls as usual.
 */
export function Fit({
  className = "",
  children,
  deps = [],
  min = MIN,
  base = 1,
  noShrink = false,
  floor,
}: {
  className?: string;
  children: React.ReactNode;
  deps?: unknown[];
  /** Smallest scale for this area (never below the readable floor). */
  min?: number;
  /** Wanted text size (0.7–1.6): starts here and shrinks only if the box is too small, so it never overflows. */
  base?: number;
  /** Never below `base`: the area scrolls instead (the schedules, where readable text matters more than seeing every day at once). */
  noShrink?: boolean;
  /** Never below this share of `base` (0.85 = 85 %): text stays readable, the area scrolls the rest. */
  floor?: number;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const fit = () => {
      const lo = noShrink ? base : floor !== undefined ? floor * base : Math.max(MIN, min);
      i.style.transform = "";
      i.style.width = "";
      o.classList.remove("fit-overflow");
      if (getComputedStyle(o).overflowY === "auto") {
        const avail = o.clientHeight;
        // Shrinking is done with transform + a wider box (not CSS zoom): Safari and Chrome measure a zoomed box differently,
        // while offsetHeight (the layout height, in the page's own pixels) is the same everywhere. The visible height is that times the scale.
        let scale = 1;
        const apply = (s: number) => {
          scale = s;
          i.style.transform = s === 1 ? "" : `scale(${s})`;
          i.style.transformOrigin = "0 0";
          i.style.width = s === 1 ? "" : `${100 / s}%`;
        };
        const height = () => i.offsetHeight * scale;
        if (avail) {
          if (base !== 1) apply(base);
          let h = height();
          // Scaling changes line breaks, so measure again and adjust once more.
          // (A few more passes and a hair of margin: text re-wraps as it shrinks, so one step rarely lands exactly.)
          for (let pass = 0; pass < 6 && h > avail + 1 && scale > lo; pass++) {
            apply(Math.max(lo, scale * (avail / h) * 0.99));
            h = height();
          }
          // Text re-wraps as it shrinks, so the first fit is often smaller than needed: find the largest scale that still fits.
          if (h <= avail + 1 && scale < base) {
            let good = scale;
            let bad = base;
            for (let k = 0; k < 6; k++) {
              const mid = (good + bad) / 2;
              apply(mid);
              if (height() <= avail + 1) good = mid;
              else bad = mid;
            }
            apply(good);
            h = height();
          }
          if (h > avail + 1) o.classList.add("fit-overflow");
        }
      }
    };
    fit();
    const ro = new ResizeObserver(() => fit());
    ro.observe(o);
    window.addEventListener("resize", fit);
    // Text measured before the web font has loaded is the wrong size: measure again once it has.
    let alive = true;
    document.fonts?.ready.then(() => alive && fit());
    return () => {
      alive = false;
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, base, noShrink, floor]);
  return (
    <div ref={outer} className={`fit ${className}`}>
      <div ref={inner} className="fit-inner">
        {children}
      </div>
    </div>
  );
}
