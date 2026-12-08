import { useEffect, useRef, useState } from "react";
import type { ActivityIcon, DashEvent, DashTravel } from "../../../server/src/types";
import { Icon, type IconName } from "../Icon";
import { personTextStyle, readableOn } from "../color";

const ICONS: Record<ActivityIcon, IconName> = {
  ball: "ball",
  swim: "swim",
  gym: "gym",
  music: "music",
  school: "school",
  trash: "trash",
  food: "food",
  cake: "cake",
  health: "health",
  car: "car",
  kids: "kids",
  work: "work",
  travel: "travel",
  event: "event",
};

/** Activity icon on a tile tinted with the person's colour. */
export function EventIcon({ icon, color, size = 18 }: { icon: ActivityIcon; color: string; size?: number }) {
  return (
    // The glyph is the person's colour made readable (target above AA text: it sits on a
    // tile tinted with the same colour, which eats some of the contrast).
    <span className="evt-ico person-text" style={{ background: `color-mix(in srgb, ${color} 26%, transparent)`, ...personTextStyle(color, 5.5) }} aria-hidden="true">
      <Icon name={ICONS[icon] ?? "event"} size={size} />
    </span>
  );
}

export function Avatar({ initial, color, name, away, size }: { initial: string; color: string; name: string; away?: boolean; size?: "lg" }) {
  return (
    <span className={`avatar ${size ?? ""} ${away ? "away" : ""}`} style={{ background: color, color: readableOn(color) }} title={away ? `${name} – i andra hemmet` : name} role="img" aria-label={away ? `${name}, borta` : name}>
      {initial}
    </span>
  );
}

/** A number that rolls smoothly to its new value (prices, battery, temperatures). */
export function AnimatedNumber({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || a === value) {
      setShown(value);
      from.current = value;
      return;
    }
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(a + (value - a) * e);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <>
      {shown.toFixed(decimals).replace(".", ",")}
      {suffix}
    </>
  );
}

/** Tap opens details; a long press does the same on touch screens without triggering scroll. */
export function eventLabel(e: DashEvent) {
  return [e.time, e.title, e.who, travelText(e.travel)].filter(Boolean).join(" · ");
}

const travelIcon = (mode: string): IconName => (mode === "bus" ? "bus" : mode === "self" ? "bike" : "car");

/** Small "→ 🚗 ← 🚌" on an event pill; a faint question mark when nobody has chosen yet. */
export function TravelBadge({ t }: { t?: DashTravel }) {
  if (!t) return null;
  if (!t.to && !t.home)
    return (
      <span className="travel-badge unset" title={t.kind === "care" ? "Vem lämnar och hämtar?" : "Välj skjuts"}>
        <Icon name="car" size={14} />?
      </span>
    );
  // Who drives, so everyone sees the week's plan: "Elin ⇄", "Elin → · ← Buss".
  const short = (l: NonNullable<DashTravel["to"]>) => l.label.replace(/ skjutsar$/, "");
  const same = t.to && t.home && t.to.label === t.home.label;
  return (
    <span className="travel-badge" title={travelText(t)} role="img" aria-label={travelText(t)}>
      {t.to && (
        <>
          <Icon name={travelIcon(t.to.mode)} size={14} />
          <b>{short(t.to)}</b>
        </>
      )}
      <i aria-hidden="true">{same ? "⇄" : t.to && t.home ? "→ ←" : t.to ? "→" : "←"}</i>
      {t.home && !same && (
        <>
          <Icon name={travelIcon(t.home.mode)} size={14} />
          <b>{short(t.home)}</b>
        </>
      )}
    </span>
  );
}

/** "Emil skjutsar dit · buss hem" */
export function travelText(t?: DashTravel): string {
  if (!t || (!t.to && !t.home)) return "";
  if (t.kind === "care") return [t.to && `${t.to.label} lämnar`, t.home && `${t.home.label} hämtar`].filter(Boolean).join(" · ");
  if (t.to && t.home && t.to.label === t.home.label) return `${t.to.label} dit och hem`;
  const low = (s: string) => (/ skjutsar$/.test(s) ? s : s[0].toLowerCase() + s.slice(1));
  return [t.to && `${t.to.label} dit`, t.home && `${low(t.home.label)} hem`]
    .filter(Boolean)
    .join(" · ")
    .replace(/^./, (c) => c.toUpperCase());
}

export function Ring({ progress, size = 92, stroke = 9, children }: { progress: number; size?: number; stroke?: number; children: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--chip)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${Math.max(0.001, Math.min(1, progress)) * c} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="label">{children}</div>
    </div>
  );
}
