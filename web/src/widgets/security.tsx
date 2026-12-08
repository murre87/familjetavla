import { Hide } from "../hide";
import { useEffect, useState } from "react";
import type { AlarmMode, Dashboard, Robot, Security } from "../../../server/src/types";
import { api } from "../api";
import { Icon } from "../Icon";
import type { Actions } from "../dashboard/Dashboard";
import { QuickButtons, quickCount } from "../dashboard/QuickButtons";

// ---------- Säkerhet: cameras, locks, alarm, garage doors and doors/windows ----------

const LOCK_LABEL: Record<string, string> = {
  locked: "Låst",
  unlocked: "Olåst",
  locking: "Låser …",
  unlocking: "Låser upp …",
  jammed: "Har fastnat",
  open: "Öppen",
  opening: "Öppnas …",
  unknown: "Okänt",
};
const MODE_LABEL: Record<AlarmMode, string> = { home: "Hemma", away: "Borta", night: "Natt", vacation: "Semester" };

/** A camera's still image, refreshed every 10 seconds while the tab is open. Tap for a bigger one. */
function Camera({ cam, big, onTap }: { cam: Security["cameras"][number]; big: boolean; onTap: () => void }) {
  const [tick, setTick] = useState(() => Date.now());
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), big ? 3000 : 10_000);
    return () => clearInterval(t);
  }, [big]);
  // Retry on every refresh tick: one failed image must not stick as "no picture" forever.
  useEffect(() => {
    setBroken(false);
  }, [tick]);
  return (
    <button className={`camera ${big ? "big" : ""}`} onClick={onTap} aria-label={big ? `Mindre bild från ${cam.name}` : `Större bild från ${cam.name}`}>
      <span className="camera-img">
        {cam.offline || broken ? (
          <span className="muted">{cam.offline ? "Kameran svarar inte" : "Ingen bild just nu"}</span>
        ) : (
          <img src={api.cameraUrl(cam.entityId, tick)} alt="" onError={() => setBroken(true)} onLoad={() => setBroken(false)} />
        )}
      </span>
      <span className="camera-name">{cam.name}</span>
    </button>
  );
}

function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input className="code-field" type="password" inputMode="numeric" autoComplete="off" maxLength={20} placeholder="Kod" aria-label="Kod" value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function SecurityPage({ data, actions }: { data: Dashboard; actions: Actions }) {
  const s = data.security;
  const [big, setBig] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  // If the enlarged camera leaves the data (removed in HA/settings), fall back to the
  // full page instead of locking it on an empty camera view.
  const bigGone = big !== null && !!s && !s.cameras.some((c) => c.entityId === big);
  useEffect(() => {
    if (bigGone) setBig(null);
  }, [bigGone]);
  if (!s)
    return quickCount(data, "security") ? (
      <main className="page-grid security">
        <QuickButtons data={data} actions={actions} place="security" />
      </main>
    ) : (
      <p className="muted">Välj kameror, lås och larm under Inställningar → Huset → Säkerhet.</p>
    );
  const code = (id: string) => codes[id] || undefined;
  const setCode = (id: string) => (v: string) => setCodes((c) => ({ ...c, [id]: v }));
  // What was taken away under the cog does not count as open either.
  const openNow = s.openings.filter((o) => o.open && !(data.hidden ?? []).includes(`opening:${o.name}`));
  const shownBig = bigGone ? null : big;
  const cams = shownBig ? s.cameras.filter((c) => c.entityId === shownBig) : s.cameras;

  return (
    <main className="page-grid security">
      {s.cameras.length > 0 && (
        <section className="card cameras-card">
          <h2>{shownBig ? "Kamera" : "Kameror"}</h2>
          {shownBig && <p className="muted" style={{ margin: "-4px 0 8px" }}>Tryck på bilden för att se alla.</p>}
          <div className={`camera-grid ${shownBig ? "one" : ""}`}>
            {cams.map((c) => (
              <Hide key={c.entityId} k={c.entityId} label={c.name} data={data} actions={actions} block>
              <Camera cam={c} big={shownBig === c.entityId} onTap={() => {
                  setBig(shownBig ? null : c.entityId);
                  // The page gets shorter: start from the top so nothing hides behind the tab bar on phones.
                  window.scrollTo(0, 0);
                }} />
              </Hide>
            ))}
          </div>
        </section>
      )}

      {!shownBig && s.alarms.map((a) => (
        <Hide key={a.entityId} k={a.entityId} label={a.name} data={data} actions={actions} card>
        <section className={`card alarm ${a.triggered ? "triggered" : a.armed ? "armed" : ""}`}>
          <h2>
            <Icon name="shield" size={22} /> {a.name}
            <span className={`chip ${a.triggered ? "warn" : a.armed ? "good" : ""}`}>{a.label}</span>
          </h2>
          {a.needsCode && <CodeField value={codes[a.entityId] ?? ""} onChange={setCode(a.entityId)} />}
          <div className="big-buttons">
            {a.armed || a.triggered ? (
              s.allowDisarm ? (
                <button className="big-btn" disabled={a.offline} onClick={() => actions.confirm(`Stänga av ${a.name}?`, `${a.name} av`, () => api.alarm(a.entityId, "off", code(a.entityId)))}>
                  Stäng av
                </button>
              ) : (
                <p className="muted">Att stänga av larmet från tavlan är avstängt (Inställningar → Säkerhet).</p>
              )
            ) : (
              a.modes.map((m) => (
                <button key={m} className="big-btn amber" disabled={a.offline} onClick={() => actions.run(`${a.name}: ${MODE_LABEL[m]}`, () => api.alarm(a.entityId, m, code(a.entityId)))}>
                  Slå på – {MODE_LABEL[m]}
                </button>
              ))
            )}
          </div>
        </section>
        </Hide>
      ))}

      {!shownBig && s.locks.length > 0 && (
        <section className="card">
          <h2>Lås</h2>
          <div className="stack" style={{ gap: 10 }}>
            {s.locks.map((l) => (
              <Hide key={l.entityId} k={l.entityId} label={l.name} data={data} actions={actions} block>
              <div className="sec-row">
                <Icon name="lock" size={22} />
                <span className="sec-name">
                  {l.name} <b className={l.state === "locked" ? "ok-text" : "warn-text"}>{l.offline ? "Svarar inte" : LOCK_LABEL[l.state]}</b>
                </span>
                {l.needsCode && <CodeField value={codes[l.entityId] ?? ""} onChange={setCode(l.entityId)} />}
                {l.state !== "locked" ? (
                  <button className="btn primary" disabled={l.offline} onClick={() => actions.run(`${l.name} låses`, () => api.lock(l.entityId, "lock", code(l.entityId)), { done: `${l.name} är låst`, check: (d) => d.security?.locks.find((x) => x.entityId === l.entityId)?.state === "locked" })}>
                    Lås
                  </button>
                ) : s.allowUnlock ? (
                  <button className="btn" disabled={l.offline} onClick={() => actions.confirm(`Låsa upp ${l.name}?`, `${l.name} låses upp`, () => api.lock(l.entityId, "unlock", code(l.entityId)))}>
                    Lås upp
                  </button>
                ) : null}
              </div>
              </Hide>
            ))}
          </div>
        </section>
      )}

      {!shownBig && s.covers.length > 0 && (
        <section className="card">
          <h2>Portar</h2>
          <div className="stack" style={{ gap: 10 }}>
            {s.covers.map((c) => (
              <Hide key={c.entityId} k={c.entityId} label={c.name} data={data} actions={actions} block>
              <div className="sec-row">
                <Icon name="home" size={22} />
                <span className="sec-name">
                  {c.name} <b className={c.open ? "warn-text" : "ok-text"}>{c.label}</b>
                </span>
                {c.open || s.allowCoverOpen ? (
                  <button className="btn" disabled={c.offline} onClick={() => actions.confirm(c.open ? `Stänga ${c.name}?` : `Öppna ${c.name}?`, c.name, () => api.cover(c.entityId, c.open ? "close" : "open"))}>
                    {c.open ? "Stäng" : "Öppna"}
                  </button>
                ) : null}
              </div>
              </Hide>
            ))}
          </div>
        </section>
      )}

      {!shownBig && s.openings.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Dörrar och fönster</h2>
            <span className={`chip ${openNow.length === 0 ? "good" : "warn"}`}>{openNow.length === 0 ? "Allt stängt" : `${openNow.length} öppet`}</span>
          </div>
          <div className="open-chips">
            {s.openings.map((o) => (
              <Hide key={o.name} k={`opening:${o.name}`} label={o.name} data={data} actions={actions}>
                <span className={`open-chip ${o.open ? "open" : ""}`}>
                  <Icon name={o.open ? "unlock" : "lock"} size={16} /> {o.name}
                </span>
              </Hide>
            ))}
          </div>
        </section>
      )}
      <QuickButtons data={data} actions={actions} place="security" />
    </main>
  );
}

// ---------- Hushåll: washing machine, dishwasher … and robot vacuums and mowers ----------

const KIND_NAME: Record<string, string> = { washer: "Tvättmaskin", dryer: "Torktumlare", dishwasher: "Diskmaskin", oven: "Ugn", other: "Maskin" };

export function HouseholdPage({ data, actions }: { data: Dashboard; actions: Actions }) {
  const robots = data.robots ?? [];
  const machines = data.appliances ?? [];
  const quick = <QuickButtons data={data} actions={actions} place="household" />;
  if (!robots.length && !machines.length)
    return quickCount(data, "household") ? <main className="page-grid household">{quick}</main> : <p className="muted">Välj maskiner och robotar under Inställningar → Huset → Hushåll.</p>;
  const run = (r: Robot, op: "start" | "pause" | "dock", label: string) => actions.run(`${r.name}: ${label}`, () => api.robot(r.entityId, op));
  return (
    <main className="page-grid household">
      {machines.length > 0 && (
        <section className="card">
          <h2>Husgeråd</h2>
          <div className="stack" style={{ gap: 12 }}>
            {machines.map((m) => (
              <Hide key={m.name} k={`machine:${m.name}`} label={m.name} data={data} actions={actions} block>
              <div className={`machine m-${m.phase}`}>
                <div className="sec-row machine-row">
                  <span className="machine-ico" aria-hidden="true">
                    <Icon name={(({ washer: "washer", dryer: "dryer", dishwasher: "dishwasher", oven: "oven" }) as Record<string, "washer" | "dryer" | "dishwasher" | "oven">)[m.kind] ?? "washer"} size={26} />
                  </span>
                  <span className="sec-name">
                    <b>{m.name}</b>
                    <span className={`machine-label ph-${m.phase}`}>{m.label}</span>
                  </span>
                  {m.endsAt && (
                    <span className="machine-end">
                      <small>klar</small>
                      <b>{m.endsAt}</b>
                    </span>
                  )}
                </div>
                {m.phase === "running" && m.progress !== undefined && (
                  <div className="machine-bar" role="progressbar" aria-valuenow={m.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${KIND_NAME[m.kind]} ${m.progress} %`}>
                    <span style={{ width: `${Math.max(2, Math.min(100, m.progress))}%` }} />
                  </div>
                )}
              </div>
              </Hide>
            ))}
          </div>
        </section>
      )}
      {robots.map((r) => (
        <Hide key={r.entityId} k={r.entityId} label={r.name} data={data} actions={actions} card>
        <section className={`card robot ${r.error ? "error" : ""}`}>
          <h2>{r.name}</h2>
          <p className={r.error ? "warn-text" : "muted"} style={{ margin: "0 0 10px" }}>
            {r.label}
            {r.battery !== undefined ? ` · batteri ${r.battery} %` : ""}
          </p>
          <div className="big-buttons">
            {r.canStart && !r.busy && (
              <button className="big-btn accent" disabled={r.offline} onClick={() => run(r, "start", r.kind === "mower" ? "klipper" : "städar")}>
                {r.kind === "mower" ? "Klipp" : "Städa"}
              </button>
            )}
            {r.canPause && r.busy && (
              <button className="big-btn" disabled={r.offline} onClick={() => run(r, "pause", "pausad")}>
                Paus
              </button>
            )}
            {r.canDock && r.state !== "docked" && (
              <button className="big-btn" disabled={r.offline} onClick={() => run(r, "dock", "åker hem")}>
                Åk hem
              </button>
            )}
          </div>
        </section>
        </Hide>
      ))}
      {quick}
    </main>
  );
}
