import { Fit } from "./dashboard/Fit";
import { useEffect, useRef, useState } from "react";
import type { Person } from "../../server/src/types";
import { api } from "./api";
import { Icon } from "./Icon";
import { navigate } from "./route";
import { eventError, leaveError, shopError, sickError } from "./quickaddValidation";
import { tabKeyTarget } from "./tabs";

/**
 * "Lägg till från mobilen" (#/lagg-till): a small page for the phone. Type an event or something
 * to buy, and it is on the board at once. Save it to the home screen for a one-tap shortcut.
 */
type TabId = "event" | "shop" | "sick" | "leave";

export function QuickAdd({ people }: { people: Person[] }) {
  const [tab, setTab] = useState<TabId>("event");
  const kids = people.filter((p) => p.kind === "child");
  // A real tab list: one tab stop (roving tabindex), arrow keys/Home/End move
  // and select, and the form below is the selected tab's panel.
  const tabs: { id: TabId; label: string; icon: string }[] = [
    { id: "event", label: "Händelse", icon: "calendar" },
    { id: "shop", label: "Handla", icon: "cart" },
    ...(kids.length > 0
      ? [
          { id: "sick" as TabId, label: "Sjuk", icon: "health" },
          { id: "leave" as TabId, label: "Lov", icon: "calendar" },
        ]
      : []),
  ];
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // If the selected tab goes away (the last child was removed), fall back to the first.
  useEffect(() => {
    if (!tabs.some((t) => t.id === tab)) setTab("event");
  }, [tabs, tab]);
  // The phone's own light/dark, unless the board's theme button was used on this device.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("familjetavla.theme");
    } catch {
      /* private mode */
    }
    const dark = saved ? saved === "dark" : window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dataset.phase = dark ? "night" : "day";
  }, []);
  const [done, setDone] = useState<string[]>([]);
  const added = (text: string) => setDone((d) => [text, ...d].slice(0, 6));
  return (
    <main className="quick-add">
      <Fit className="qa-fit" deps={[tab, done.length]}>
      <header className="row gap" style={{ alignItems: "center" }}>
        <h1 className="grow">Lägg till på tavlan</h1>
        <button className="btn small ghost" onClick={() => navigate("/")}>
          Till tavlan
        </button>
      </header>
      <div className="seg" role="tablist" aria-label="Vad vill du lägga till?">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            className={`seg-btn ${tab === t.id ? "on" : ""}`}
            role="tab"
            id={`qa-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`qa-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              const target = tabKeyTarget(e.key, i, tabs.length);
              if (target === null) return;
              e.preventDefault();
              setTab(tabs[target]!.id);
              tabRefs.current[target]?.focus();
            }}
          >
            <Icon name={t.icon} size={20} /> {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`qa-panel-${tab}`} aria-labelledby={`qa-tab-${tab}`} tabIndex={0}>
        {tab === "event" ? <EventForm people={people} onAdded={added} /> : tab === "shop" ? <ShopForm onAdded={added} /> : tab === "leave" ? <LeaveForm kids={kids} onAdded={added} /> : <SickForm kids={kids} onAdded={added} />}
      </div>
      {done.length > 0 && (
        <section className="card qa-done" aria-live="polite">
          {done.map((t, i) => (
            <p key={i}>
              <Icon name="check" size={18} /> {t}
            </p>
          ))}
        </section>
      )}
      </Fit>
    </main>
  );
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayLabel = (s: string) => {
  const d = new Date(`${s}T12:00`);
  const t = new Date();
  if (s === iso(t)) return "idag";
  if (s === iso(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1))) return "imorgon";
  return d.toLocaleDateString("sv-SE", { weekday: "short", day: "numeric", month: "short" });
};

function EventForm({ people, onAdded }: { people: Person[]; onAdded: (t: string) => void }) {
  const today = new Date();
  const days = Array.from({ length: 5 }, (_, i) => iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)));
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(days[0]);
  const [time, setTime] = useState("");
  const [end, setEnd] = useState("");
  // Who it concerns: nobody picked = the whole family; one or several people (Emil and Alicia).
  const [who, setWho] = useState<string[]>([]);
  const toggle = (id: string) => setWho((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const invalid = eventError(title, time, end);
        if (invalid) return setError(invalid);
        setBusy(true);
        setError("");
        try {
          await api.addOwnEvent({ title: title.trim(), date, time: time || undefined, end: time && end ? end : undefined, ...(who.length ? { personIds: who } : {}) });
          const names = people.filter((p) => who.includes(p.id)).map((p) => p.name);
          const namesText = names.length > 1 ? `${names.slice(0, -1).join(", ")} och ${names[names.length - 1]}` : names[0];
          onAdded(`${title.trim()} · ${dayLabel(date)}${time ? ` ${time}` : ""} · ${namesText ?? "alla"}`);
          setTitle("");
          setWho([]);
          setTime("");
          setEnd("");
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="field">
        <span>Vad?</span>
        <input value={title} onChange={(e) => (setTitle(e.target.value), setError(""))} placeholder="Tandläkare, kalas hos Elsa…" maxLength={80} enterKeyHint="next" aria-invalid={Boolean(error && !title.trim())} aria-describedby={error ? "qa-event-error" : undefined} />
      </label>
      <div className="field">
        <span>Dag</span>
        <div className="seg" role="group" aria-label="Dag">
          {days.map((d) => (
            <button type="button" key={d} className={`seg-btn ${date === d ? "on" : ""}`} aria-pressed={date === d} onClick={() => setDate(d)}>
              {dayLabel(d)}
            </button>
          ))}
          <label className={`seg-btn qa-date ${days.includes(date) ? "" : "on"}`}>
            {days.includes(date) ? "Annan dag…" : dayLabel(date)}
            <input type="date" aria-label="Annan dag" value={date} min={days[0]} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
        </div>
      </div>
      <div className="row gap">
        <label className="field grow">
          <span>Från (valfritt)</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label className="field grow">
          <span>Till</span>
          <input type="time" value={end} disabled={!time} onChange={(e) => setEnd(e.target.value)} aria-invalid={Boolean(time && end && end <= time)} aria-describedby={error ? "qa-event-error" : undefined} />
        </label>
      </div>
      {people.length > 0 && (
        <div className="field">
          <span>Vem gäller det? Välj en eller flera</span>
          <div className="seg" role="group" aria-label="Vem gäller det?">
            <button type="button" className={`seg-btn ${who.length === 0 ? "on" : ""}`} aria-pressed={who.length === 0} onClick={() => setWho([])}>
              Alla
            </button>
            {people.map((p) => (
              <button type="button" key={p.id} className={`seg-btn qa-person ${who.includes(p.id) ? "on" : ""}`} aria-pressed={who.includes(p.id)} onClick={() => toggle(p.id)}>
                <span className="qa-dot" style={{ background: p.color }} aria-hidden="true" />
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && (
        <p className="error-text" role="alert" id="qa-event-error">
          {error}
        </p>
      )}
      <button className="btn primary big" disabled={busy}>
        {busy ? "Lägger till…" : "Lägg på tavlan"}
      </button>
    </form>
  );
}

function ShopForm({ onAdded }: { onAdded: (t: string) => void }) {
  const [name, setName] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const [error, setError] = useState("");
  const load = () =>
    api
      .dashboard()
      .then((d) => setItems(d.shopping.items.filter((i) => !i.done).map((i) => i.name)))
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const n = name.trim();
        const invalid = shopError(name);
        if (invalid) return setError(invalid);
        setError("");
        try {
          await api.addItem(n);
          onAdded(`${n} · på inköpslistan`);
          setName("");
          void load();
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <label className="field">
        <span>Vad behöver ni?</span>
        <div className="row gap">
          <input className="grow" value={name} onChange={(e) => (setName(e.target.value), setError(""))} placeholder="Mjölk, blöjor…" maxLength={80} enterKeyHint="send" autoFocus aria-invalid={Boolean(error && !name.trim())} aria-describedby={error ? "qa-shop-error" : undefined} />
          <button className="btn primary">Lägg till</button>
        </div>
      </label>
      {error && (
        <p className="error-text" role="alert" id="qa-shop-error">
          {error}
        </p>
      )}
      {items.length > 0 && (
        <p className="muted qa-list">
          På listan: {items.slice(0, 12).join(", ")}
          {items.length > 12 ? ` och ${items.length - 12} till` : ""}
        </p>
      )}
    </form>
  );
}

/** Sjuk/VAB: strikes the child's förskola, school and activities that day and tells the grown-ups. */
function SickForm({ kids, onAdded }: { kids: Person[]; onAdded: (t: string) => void }) {
  const t = new Date();
  const days = [iso(t), iso(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1))];
  const [who, setWho] = useState(kids[0]?.id ?? "");
  const [date, setDate] = useState(days[0]);
  const [sick, setSickList] = useState<{ personId: string; name: string; date: string }[]>([]);
  const [error, setError] = useState("");
  const load = () =>
    api
      .dashboard()
      .then((d) => setSickList(d.sick ?? []))
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  const mark = async (personId: string, day: string, on: boolean) => {
    const invalid = sickError(personId);
    if (invalid) return setError(invalid);
    setError("");
    try {
      await api.setSick(personId, day, on);
      const name = kids.find((k) => k.id === personId)?.name ?? "";
      onAdded(on ? `${name} är sjuk ${dayLabel(day)} – allt är struket` : `${name} är frisk igen ${dayLabel(day)}`);
      void load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="card stack">
      <div className="field">
        <span>Vem är sjuk?</span>
        <div className="seg" role="group" aria-label="Vem är sjuk?">
          {kids.map((k) => (
            <button type="button" key={k.id} className={`seg-btn ${who === k.id ? "on" : ""}`} aria-pressed={who === k.id} onClick={() => setWho(k.id)}>
              {k.name}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>När?</span>
        <div className="seg" role="group" aria-label="När?">
          {days.map((d) => (
            <button type="button" key={d} className={`seg-btn ${date === d ? "on" : ""}`} aria-pressed={date === d} onClick={() => setDate(d)}>
              {dayLabel(d)}
            </button>
          ))}
        </div>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Förskola, skola och aktiviteter stryks den dagen, ingen behöver lämna eller hämta, och de vuxna får en notis.
      </p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary big" onClick={() => void mark(who, date, true)}>
        Sjuk {dayLabel(date)}
      </button>
      {sick.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          {sick.map((x) => (
            <div key={`${x.personId}${x.date}`} className="row gap" style={{ alignItems: "center" }}>
              <span className="grow">
                {x.name} sjuk {dayLabel(x.date)}
              </span>
              <button className="btn small" onClick={() => void mark(x.personId, x.date, false)}>
                Frisk igen
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Lov: the children are off school for some days or weeks – school and pick-up/drop-off go, the training stays. */
function LeaveForm({ kids, onAdded }: { kids: Person[]; onAdded: (t: string) => void }) {
  const today = iso(new Date());
  const [who, setWho] = useState<string[]>(kids.map((k) => k.id));
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (id: string) => setWho((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));
  const apply = async (on: boolean) => {
    const invalid = leaveError(who, from, to);
    if (invalid) return setError(invalid);
    setError("");
    setBusy(true);
    try {
      for (const id of who) await api.setLeave(id, from, to, on);
      const names = kids.filter((k) => who.includes(k.id)).map((k) => k.name).join(" och ");
      const range = to > from ? `${dayLabel(from)} till ${dayLabel(to)}` : dayLabel(from);
      onAdded(on ? `${names} har lov ${range}` : `Lov borttaget för ${names} ${range}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card stack">
      <div className="field">
        <span>Vem har lov?</span>
        <div className="seg" role="group" aria-label="Vem har lov?">
          {kids.map((k) => (
            <button type="button" key={k.id} className={`seg-btn ${who.includes(k.id) ? "on" : ""}`} aria-pressed={who.includes(k.id)} onClick={() => toggle(k.id)}>
              {k.name}
            </button>
          ))}
        </div>
      </div>
      <div className="grid-2">
        <label className="field">
          <span>Från</span>
          <input type="date" value={from} onChange={(e) => (setFrom(e.target.value), e.target.value > to && setTo(e.target.value))} aria-invalid={Boolean(error && !from)} aria-describedby={error ? "qa-leave-error" : undefined} />
        </label>
        <label className="field">
          <span>Till och med</span>
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-invalid={Boolean(error && (!to || to < from))} aria-describedby={error ? "qa-leave-error" : undefined} />
        </label>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Skola, förskola och fritids utgår de dagarna, så ingen behöver lämna eller hämta. Träningar och matcher finns kvar.
      </p>
      {error && (
        <p className="error-text" role="alert" id="qa-leave-error">
          {error}
        </p>
      )}
      <button className="btn primary big" disabled={busy} onClick={() => void apply(true)}>
        Lägg till lov
      </button>
      <button className="btn" disabled={busy} onClick={() => void apply(false)}>
        Ta bort lov de här dagarna
      </button>
    </div>
  );
}
