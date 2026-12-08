import { cloneElement, isValidElement, useLayoutEffect, useRef, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import type { Dashboard } from "../../server/src/types";
import { api } from "./api";
import { Icon } from "./Icon";
import type { Actions } from "./dashboard/Dashboard";

/**
 * "Ta bort saker" under the cog on every page (Emil 2026-11-14: "på spasidan vill jag ta bort knappen Blower"):
 * the page shows a × on every card and button; what is taken away is gone on all screens (saved in the settings),
 * and while editing it stays visible but faded, with a button to bring it back.
 */
let editing = false;
const listeners = new Set<() => void>();
export function setEditing(on: boolean) {
  editing = on;
  listeners.forEach((l) => l());
}
export function useEditing() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => editing,
  );
}

/** Hides `children` when `k` (an entity_id, or entity_id#choice) has been taken away; shows a × or an undo while editing. */
const INTERACTIVE = 'button, a[href], input, select, textarea, [tabindex], [contenteditable="true"], [role="button"], [role="link"], [role="switch"], [role="radio"], [role="checkbox"], [role="slider"]';

export function Hide({ k, label, data, actions, children, block = false, card = false }: { k: string; label: string; data: Dashboard; actions: Actions; children: ReactNode; block?: boolean; card?: boolean }) {
  const on = useEditing();
  const gone = (data.hidden ?? []).includes(k);
  const root = useRef<HTMLElement | null>(null);
  // While editing, only the × buttons may be used. The CSS already takes pointer events
  // away from the content, but its buttons stayed keyboard-focusable and in the
  // accessibility tree (a taken-away card could still be tabbed into and operated, and
  // aria-hidden on focusable content is worse than useless). So: content that is gone is
  // inert as a whole, and content that is still there has its interactive elements made
  // inert. The × buttons are exempt – including a nested Hide's ×, which must stay usable
  // inside a card that is itself hideable, so a blanket inert on the wrapper would break it.
  useLayoutEffect(() => {
    const el = root.current;
    if (!on || !el) return;
    const targets = (
      gone
        ? [...el.children].filter((c) => !c.classList.contains("hide-x"))
        : [...el.querySelectorAll(INTERACTIVE)].filter((c) => !c.classList.contains("hide-x"))
    ) as HTMLElement[];
    // Only claim elements that are not already inert (a nested Hide may own some of
    // them), and only ever hand those back – restoring a captured value could leave
    // an element inert for good when parent/child cleanups run in the other order.
    const claimed = targets.filter((t) => !t.inert);
    claimed.forEach((t) => (t.inert = true));
    // Focus must not be left inside something that just became inert.
    if (document.activeElement instanceof HTMLElement && targets.some((t) => t.contains(document.activeElement)))
      el.querySelector<HTMLElement>(":scope > .hide-x")?.focus();
    return () => claimed.forEach((t) => (t.inert = false));
  });
  if (!on) return gone ? null : <>{children}</>;
  const set = (hidden: boolean) =>
    actions.run(hidden ? `Ta bort ${label}` : `Visa ${label}`, () => api.setHidden(k, hidden), {
      done: hidden ? `${label} borttagen` : `${label} visas igen`,
      check: (d) => (d.hidden ?? []).includes(k) === hidden,
    });
  const x = (
    <button key="hide-x" className="hide-x" aria-label={gone ? `Visa ${label} igen` : `Ta bort ${label}`} title={gone ? `Visa ${label} igen` : `Ta bort ${label}`} onClick={() => void set(!gone)}>
      <Icon name={gone ? "refresh" : "x"} size={16} />
    </button>
  );
  // A whole card: the × goes inside it, so the page's own grid is not disturbed by an extra box around the card.
  if (card && isValidElement(children)) {
    const el = children as ReactElement<{ className?: string; children?: ReactNode }>;
    return cloneElement(el, { className: `${el.props.className ?? ""} hideable-card ${gone ? "gone" : ""}`, ref: root } as Partial<typeof el.props>, <>{el.props.children}</>, x);
  }
  return (
    <div ref={root as React.RefObject<HTMLDivElement>} className={`hideable ${block ? "block" : ""} ${gone ? "gone" : ""}`}>
      <div className="hideable-inner">
        {children}
      </div>
      <button className="hide-x" aria-label={gone ? `Visa ${label} igen` : `Ta bort ${label}`} title={gone ? `Visa ${label} igen` : `Ta bort ${label}`} onClick={() => void set(!gone)}>
        <Icon name={gone ? "refresh" : "x"} size={16} />
      </button>
    </div>
  );
}

/** The bar on top of a page while editing. */
export function EditBar() {
  const on = useEditing();
  if (!on) return null;
  return (
    <div className="hide-bar" role="status">
      <span className="grow">Tryck på × för att ta bort en knapp eller ett kort. Borttaget syns bleknat medan du ändrar och kan tas tillbaka. Gäller alla skärmar.</span>
      <button className="btn primary" onClick={() => setEditing(false)}>
        Klar
      </button>
    </div>
  );
}
