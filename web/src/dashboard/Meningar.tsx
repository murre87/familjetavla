import { Fragment, useState } from "react";
import { createPortal } from "react-dom";
import type { Dashboard } from "../../../server/src/types";
import { useDialog } from "../dialog";
import { Icon } from "../Icon";
import { restOfWeek } from "../restweek";
import type { BoxProps } from "../boxprefs";
import { passesShow, type BoxPref } from "../../../server/src/boxprefs";
import type { Actions } from "./Dashboard";
import { Fit } from "./Fit";
import { TravelBadge, eventLabel } from "./bits";
import { Attachments } from "./Attachments";
import { navigate } from "../route";
import { schoolEnd, weekColumns } from "./weekcols";

type Day = Dashboard["days"][number];
type Evt = Day["events"][number];
type Col = ReturnType<typeof weekColumns>[number];
type Task = NonNullable<Dashboard["school"]>[number]["tasks"][number];

const KIND = { läxa: "Läxa", prov: "Prov", inlämning: "Inlämning", uppgift: "Uppgift" } as const;
const LONGDAY: Record<string, string> = { mån: "Måndag", tis: "Tisdag", ons: "Onsdag", tor: "Torsdag", fre: "Fredag", lör: "Lördag", sön: "Söndag" };
const dayTitle = (d: Day) => (d.isToday ? `Idag, ${(LONGDAY[d.date.split(" ")[0]!] ?? d.name).toLowerCase()}` : LONGDAY[d.name.toLowerCase()] ?? d.name);

type Sheet =
  | { kind: "school"; col: Col; day: Day }
  | { kind: "task"; col: Col; day: Day; task: Task }
  | { kind: "day"; day: Day }
  | { kind: "col"; col: Col };

/**
 * A Meningar (Emil 2026-12-21): idag stort som meningar med en ruta per sak,
 * resten av veckan till söndag kompakt under. Fyra kalendrar alltid:
 * barnen och Gemensamt. Varje ruta tryckbar till mer info.
 */
export function Meningar({ data, actions, box, pref }: { data: Dashboard; actions: Actions; box: BoxProps; pref?: BoxPref }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const known = new Set(data.people.map((p) => p.name));
  const childNames = new Set(data.people.filter((p) => p.kind === "child").map((p) => p.name));
  let cols = [...weekColumns(data).filter((c) => !c.family), ...weekColumns(data).filter((c) => c.family)];
  if (pref?.people) cols = cols.filter((c) => c.family || pref.people!.includes(c.name));
  let days = restOfWeek(data.days);
  if (pref?.days) days = days.slice(0, pref.days);

  const taskOf = (d: Day, c: Col, e: Evt) =>
    c.family ? undefined : data.school?.find((k) => k.name === c.name)?.tasks.find((t) => t.dayKey === d.key && t.title === e.title);
  const eventsOf = (d: Day, c: Col) => {
    const evs = d.events.filter((e) => {
      const who = (e.whoAll?.length ? e.whoAll : e.who ? [e.who] : []).filter((n) => known.has(n));
      // Ett barns egna saker under barnet; allt annat (gemensamt, vuxna, flera) under Gemensamt.
      return c.family ? !(who.length === 1 && childNames.has(who[0]!)) : who.length === 1 && who[0] === c.name;
    });
    const shown = pref?.show ? evs.filter((e) => passesShow(pref.show, e, Boolean(taskOf(d, c, e)))) : evs;
    // Viktigast först: träning, läxa, resten – inom varje grupp tidsordning.
    const rank = (e: Evt) => (e.category === "sport" ? 0 : taskOf(d, c, e) ? 1 : 2);
    return [...shown].sort((a, b) => rank(a) - rank(b));
  };
  /** Läxor som inte redan är en händelse den dagen. */
  const extraTasks = (d: Day, c: Col) => {
    if (c.family || pref?.show === "activities") return [];
    const evTitles = new Set(eventsOf(d, c).map((e) => e.title));
    return (data.school?.find((k) => k.name === c.name)?.tasks ?? []).filter((t) => t.dayKey === d.key && !evTitles.has(t.title));
  };

  const boxFor = (d: Day, c: Col, big: boolean) => {
    const sch = c.family || pref?.show ? undefined : schoolEnd(data, c.name, d, pref?.schoolEnd);
    const evs = eventsOf(d, c);
    const tasks = extraTasks(d, c);
    const items: React.ReactNode[] = [];
    if (sch)
      items.push(
        <button
          key="school"
          type="button"
          className={`men-box men-school ${sch.home ? "" : "away"}`}
          aria-label={`${c.name} slutar ${sch.end} ${dayTitle(d).toLowerCase()}, visa dagens schema`}
          onClick={() => setSheet({ kind: "school", col: c, day: d })}
        >
          <Icon name="school" size={big ? 18 : 15} />
          {big ? (
            <span>
              slutar <b className="num">{sch.end}</b>
              {sch.gym ? " · idrott" : ""}
            </span>
          ) : (
            <b className="num">{sch.end}</b>
          )}
        </button>,
      );
    for (const [i, e] of evs.entries()) {
      const task = taskOf(d, c, e);
      items.push(
        <button
          key={`e${i}`}
          type="button"
          className={`men-box ${task ? `men-task kind-${task.kind}` : ""} ${e.category === "sport" ? "men-sport" : ""}`}
          style={task ? undefined : { borderLeftColor: e.color }}
          aria-label={`${c.name}: ${eventLabel(e)}, ${dayTitle(d).toLowerCase()}, visa mer`}
          onClick={() => (task ? setSheet({ kind: "task", col: c, day: d, task }) : actions.openEvent({ ...e, dayLabel: dayTitle(d).toLowerCase() }))}
        >
          {task && <span className="men-kind">{KIND[task.kind]}</span>}
          {e.time && <b className="num">{e.time}</b>}
          <span className="men-ti">{e.title}</span>
          {big && e.location && e.category === "sport" && <span className="men-where">{e.location}</span>}
          <TravelBadge t={e.travel} />
        </button>,
      );
    }
    for (const [i, t] of tasks.entries())
      items.push(
        <button
          key={`t${i}`}
          type="button"
          className={`men-box men-task kind-${t.kind}`}
          aria-label={`${c.name}: ${KIND[t.kind]} ${t.title}, ${dayTitle(d).toLowerCase()}, visa mer`}
          onClick={() => setSheet({ kind: "task", col: c, day: d, task: t })}
        >
          <span className="men-kind">{KIND[t.kind]}</span>
          {t.time && <b className="num">{t.time}</b>}
          <span className="men-ti">{t.title}</span>
        </button>,
      );
    return items;
  };

  const today = days[0];
  const rest = days.slice(1);
  return (
    <section className={`card area-week men ${box.className} ${rest.length < 6 ? "men-few" : ""}`} style={box.style} aria-label="Idag och resten av veckan" {...box.handlers}>
      {box.open}
      {box.gear}
      <div className="men-head">
        <h2>Idag</h2>
        <span className="men-help">Fyra kalendrar · tryck på en ruta för mer info</span>
        <button type="button" className="btn small plan-btn" aria-label="Kalender – fler veckor framåt" onClick={() => actions.openPage("veckan")}>
          <Icon name="calendar" size={18} />
        </button>
        <button type="button" className="btn small plan-btn" aria-label="Lägg till i kalendern" onClick={() => navigate("/lagg-till")}>
          <Icon name="plus" size={18} />
        </button>
        <button
          type="button"
          className={`btn small plan-btn ${data.plan.missing ? "warn" : ""}`}
          aria-label={data.plan.missing ? `Planera veckan, ${data.plan.missing} att lösa` : "Planera veckan"}
          onClick={() => actions.openPlan()}
        >
          <Icon name="kids" size={18} />
          <span>{data.plan.missing ? `Planera · ${data.plan.missing}` : "Planera"}</span>
        </button>
      </div>
      <Fit className="men-body" deps={[data, pref]} base={box.base} floor={0.7}>
        {today && <div className="men-today-wrap">{cols.map((c) => {
            const items = boxFor(today, c, true);
            return (
              <div className="men-row men-today" key={c.key}>
                <button
                  type="button"
                  className="men-name"
                  style={{ color: c.color, borderColor: c.color }}
                  aria-label={c.family ? "Visa gemensamma kalenderns vecka" : `Visa ${c.name}s vecka`}
                  onClick={() => setSheet({ kind: "col", col: c })}
                >
                  {c.name}
                </button>
                <div className="men-boxes">{items.length ? items : <span className="men-none">inget</span>}</div>
              </div>
            );
          })}</div>}
        {rest.length > 0 && (
          <>
            <div className="men-divider">
              <span>Resten av veckan</span>
            </div>
            <div className="men-rest-wrap">{rest.map((d) => (
              <div className="men-row men-rest" key={d.key}>
                <button type="button" className="men-day" aria-label={`Visa hela ${dayTitle(d).toLowerCase()}`} onClick={() => setSheet({ kind: "day", day: d })}>
                  {dayTitle(d)}
                  <small>{d.date}</small>
                </button>
                <div className="men-rest-cols">
                  {cols.map((c) => {
                    const items = boxFor(d, c, false);
                    return (
                      <span className="men-rest-col" key={c.key}>
                        <b style={{ color: c.color }}>{c.name}</b>
                        {items.length ? items : <span className="men-none">inget</span>}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}</div>
          </>
        )}
      </Fit>
      {sheet && (
        <MenSheet
          sheet={sheet}
          data={data}
          days={days}
          cols={cols}
          boxFor={boxFor}
          onClose={() => setSheet(null)}
          onPerson={(c) => (c.family ? actions.openPage("veckan") : navigate(`/person/${c.key}`))}
        />
      )}
    </section>
  );
}

function MenSheet({
  sheet,
  data,
  days,
  cols,
  boxFor,
  onClose,
  onPerson,
}: {
  sheet: Sheet;
  data: Dashboard;
  days: Day[];
  cols: Col[];
  boxFor: (d: Day, c: Col, big: boolean) => React.ReactNode[];
  onClose: () => void;
  onPerson: (c: Col) => void;
}) {
  const dialogRef = useDialog(onClose);
  const title =
    sheet.kind === "school"
      ? `${sheet.col.name} · ${dayTitle(sheet.day)}`
      : sheet.kind === "task"
        ? `${sheet.col.name} · ${KIND[sheet.task.kind]} ${sheet.task.title}`
        : sheet.kind === "day"
          ? dayTitle(sheet.day)
          : sheet.col.family
            ? "Gemensamt · veckan"
            : `${sheet.col.name}s vecka`;
  const lessons =
    sheet.kind === "school" ? (data.school?.find((k) => k.name === sheet.col.name)?.days.find((d) => d.dayKey === sheet.day.key)?.lessons ?? []) : [];
  return createPortal(
    <div className="overlay" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} className="sheet sheet-lg men-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row gap">
          <h2 className="grow" style={{ fontSize: "var(--t-3xl)" }}>
            {title}
          </h2>
          <button className="btn icon" aria-label="Stäng" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {sheet.kind === "school" && (
          <>
            <p className="muted">Hela dagens schema</p>
            {lessons.length ? (
              <div className="men-lessons">
                {lessons.map((l, i) => (
                  <div className="men-lesson" key={i}>
                    <b className="num">
                      {l.start}–{l.end}
                    </b>
                    <span className="grow">
                      {l.title}
                      {l.gym ? " · idrott" : ""}
                    </span>
                    {l.location && <span className="muted">{l.location}</span>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">Inget schema att visa den dagen – bara sluttiden är känd.</p>
            )}
            <button type="button" className="btn" style={{ alignSelf: "flex-start" }} onClick={() => onPerson(sheet.col)}>
              Visa {sheet.col.name}s vecka
            </button>
          </>
        )}
        {sheet.kind === "task" && (
          <>
            <p className="muted">
              {dayTitle(sheet.day)}
              {sheet.task.time ? ` ${sheet.task.time}` : ""}
            </p>
            {sheet.task.detail ? <div className="men-detail">{sheet.task.detail}</div> : !sheet.task.files?.length && <p className="muted">Ingen beskrivning från skolan.</p>}
            <Attachments files={sheet.task.files} />
            {sheet.task.url && (
              <a className="btn" href={sheet.task.url} target="_blank" rel="noreferrer" style={{ alignSelf: "flex-start" }}>
                Öppna i skolplattformen <Icon name="chevronRight" size={18} />
              </a>
            )}
          </>
        )}
        {sheet.kind === "day" && (
          <>
            <p className="muted">Alla fyra kalendrarna · tryck på en ruta för mer</p>
            {cols.map((c) => (
              <Fragment key={c.key}>
                <h3 style={{ color: c.color }}>{c.name}</h3>
                <div className="men-boxes">{boxFor(sheet.day, c, true).length ? boxFor(sheet.day, c, true) : <span className="men-none">inget</span>}</div>
              </Fragment>
            ))}
          </>
        )}
        {sheet.kind === "col" && (
          <>
            <p className="muted">Idag till söndag · tryck på en ruta för mer</p>
            {days.map((d) => (
              <Fragment key={d.key}>
                <h3>{dayTitle(d)}</h3>
                <div className="men-boxes">{boxFor(d, sheet.col, true).length ? boxFor(d, sheet.col, true) : <span className="men-none">inget</span>}</div>
              </Fragment>
            ))}
            {!sheet.col.family && (
              <button type="button" className="btn" style={{ alignSelf: "flex-start" }} onClick={() => onPerson(sheet.col)}>
                Öppna {sheet.col.name}s sida
              </button>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
