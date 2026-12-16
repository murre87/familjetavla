import { Fragment } from "react";
import type { Dashboard } from "../../../server/src/types";
import { Fit } from "./Fit";
import { Icon } from "../Icon";
import { Avatar, EventIcon, TravelBadge, eventLabel } from "./bits";
import type { Actions } from "./Dashboard";
import type { BoxProps } from "../boxprefs";
import { passesShow, type BoxPref } from "../../../server/src/boxprefs";
import { widget } from "../widgets";
import { navigate } from "../route";

/**
 * One home card in full (on the "Alla kort" page, lists in full instead of the summary).
 * A card with its own page or tab (Hos oss, Inköpslista …) opens it on a tap anywhere on
 * the card but its own buttons, boxes and fields – the same way the classic cards did,
 * with the same stretched, pointer-transparent button as the keyboard path.
 */
export function renderWidget(id: Dashboard["home"][number]["id"], data: Dashboard, actions: Actions, full = false): React.ReactNode {
  const w = widget(id);
  if (!w) return null;
  const card = w.render({ data, actions, full });
  if (!card || !w.opens) return <Fragment key={id}>{card}</Fragment>;
  const to = w.opens;
  const open = () => ("page" in to ? actions.openPage(to.page) : actions.openTab(to.tab));
  return (
    <div
      key={id}
      className="opens"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, input, select, textarea, a, label, .no-open")) return;
        open();
      }}
    >
      <button type="button" className="card-open" aria-label={`Öppna ${w.label}`} onClick={open} />
      {card}
    </div>
  );
}

type WeekEvent = Dashboard["days"][number]["events"][number];
interface WeekCol {
  key: string;
  name: string;
  initial: string;
  color: string;
  family?: boolean;
}

/** Whom an event is about: the people it names, none = the whole family. */
const eventPeople = (e: WeekEvent, known: Set<string>) => (e.whoAll?.length ? e.whoAll : e.who ? [e.who] : []).filter((n) => known.has(n));

/** One column per person who has something this week (or a school day), and "Familjen" first for what is for everyone. */
export function weekColumns(data: Dashboard): WeekCol[] {
  const known = new Set(data.people.map((p) => p.name));
  const used = new Set<string>();
  let family = false;
  for (const d of data.days)
    for (const e of d.events) {
      const who = eventPeople(e, known);
      if (who.length === 1) used.add(who[0]!);
      else family = true; // nobody named, or several: one shared entry instead of the same thing under each person
    }
  for (const k of data.school ?? []) if (k.days.some((d) => d.lessons.length)) used.add(k.name);
  // A child with only school that week still gets a column: when school ends is shown every day.
  for (const d of data.days) for (const s of d.schoolEnds ?? []) used.add(s.name);
  const people = data.people.filter((p) => used.has(p.name)).map((p) => ({ key: p.id, name: p.name, initial: p.initial, color: p.color }));
  return [...(family ? [{ key: "family", name: "Gemensamt", initial: "G", color: "var(--muted)", family: true }] : []), ...people];
}

/** When the child's school day ends (and whether there is gym), for the week's columns. */
/**
 * When the child's school day ends that day: from the day itself (every day, also further on and at the other
 * home), else from this week's school days (an older server). `mode` is the box setting "När skolan slutar".
 */
function schoolEnd(data: Dashboard, name: string, day: Dashboard["days"][number], mode?: BoxPref["schoolEnd"]): { end: string; gym: boolean; home: boolean } | undefined {
  if (mode === "off") return undefined;
  const fromDay = day.schoolEnds?.find((s) => s.name === name);
  if (fromDay) return mode === "home" && !fromDay.home ? undefined : fromDay;
  const lessons = data.school?.find((k) => k.name === name)?.days.find((d) => d.dayKey === day.key)?.lessons;
  if (!lessons?.length) return undefined;
  return { end: lessons[lessons.length - 1]!.end, gym: lessons.some((l) => l.gym), home: true };
}

/**
 * The week: one column per person, every day visible, nothing hidden behind
 * "+N" – the area scrolls at readable size instead of shrinking.
 */
export function Week({ data, actions, full = false, box, pref }: { data: Dashboard; actions: Actions; full?: boolean; box?: BoxProps; pref?: BoxPref }) {
  // Settings for just this box: how many days, whose, and what (homework / activities only).
  const allCols = weekColumns(data);
  const known = new Set(data.people.map((p) => p.name));
  // Further ahead than seven days: the calendar page, week by week (#37).
  const calButton = (
    <button className="btn small plan-btn cal-btn" aria-label="Kalender – fler veckor framåt" title="Kalender" onClick={() => actions.openPage("veckan")}>
      <Icon name="calendar" size={18} />
      <span className="plan-word">Kalender</span>
    </button>
  );
  // Put something in the calendar by hand, for one or several of the family (the form "Lägg till på tavlan").
  const addButton = (
    <button className="btn small plan-btn add-btn" aria-label="Lägg till i kalendern" title="Lägg till i kalendern" onClick={() => navigate("/lagg-till")}>
      <Icon name="plus" size={18} />
    </button>
  );
  type Day = Dashboard["days"][number];
  type Col = ReturnType<typeof weekColumns>[number];
  // Homework, tests and hand-ins from the school are marked in their own colour.
  const taskOf = (d: Day, c: Col, e: WeekEvent) => (c.family ? undefined : data.school?.find((k) => k.name === c.name)?.tasks.find((t) => t.dayKey === d.key && t.title === e.title));
  /** What one cell shows: the column's events that day, after the box's "show only …". */
  const cellEvents = (d: Day, c: Col) => {
    const evs = d.events.filter((e) => {
      const who = eventPeople(e, known);
      return c.family ? who.length !== 1 : who[0] === c.name;
    });
    return pref?.show ? evs.filter((e) => passesShow(pref.show, e, Boolean(taskOf(d, c, e)))) : evs;
  };
  const chosenDays = pref?.days ? data.days.slice(0, pref.days) : data.days;
  let cols = pref?.people ? allCols.filter((c) => c.family || pref.people!.includes(c.name)) : allCols;
  let shownDays = chosenDays;
  // "Show only …": columns and days with nothing to show give their room to the rest (today always stays).
  if (pref?.show) {
    const hit = cols.filter((c) => chosenDays.some((d) => cellEvents(d, c).length));
    if (hit.length) cols = hit;
    shownDays = chosenDays.filter((d) => d.isToday || cols.some((c) => cellEvents(d, c).length));
  }
  return (
    <section className={`card area-week week-swipe ${box?.className ?? ""}`} style={box?.style} {...box?.handlers}>
      {box?.open}
      {box?.gear}
      {/* Top right corner, next to the cog (the top left already holds Planera, by the column names). */}
      {!full && calButton}
      {!full && addButton}
      <div className="card-head" style={{ flexWrap: "wrap" }}>
        {/* On its own page the page title already says it – the room goes to the days. */}
        <h2 className="sr-only">Kommande 7 dagar</h2>
        {full && <span className="grow" />}
        {/* Always there: it is also where the week's dinners are planned, even with nothing to drive to. */}
        <button
          className={`btn small plan-btn ${data.plan.missing ? "warn" : ""}`}
          aria-label={data.plan.missing ? `Planera veckan, ${data.plan.missing} att lösa` : "Planera veckan"}
          onClick={() => actions.openPlan()}
        >
          <Icon name="kids" size={18} />
          <span className="plan-long">
            {data.plan.missing ? `Planera veckan · ${data.plan.missing} att lösa` : data.plan.items.length ? "Planera veckan" : "Planera veckans mat"}
          </span>
          <span className="plan-short">
            <span className="plan-word">Planera</span>
            {data.plan.missing ? <span className="plan-count">{data.plan.missing}</span> : null}
          </span>
        </button>
        <div className="legend">
          {data.legend
            .filter((l) => !data.people.some((p) => p.name === l.name))
            .map((l) => (
              <span key={l.name}>
                <span className="dot" style={{ background: l.color }} />
                {l.name}
              </span>
            ))}
        </div>
      </div>
      {cols.length > 1 && (
        <div className={`wk-head ${full ? "" : "compact"}`} style={{ ["--cols" as string]: cols.length }}>
          {/* A name opens that person's own week: schedule, homework and the rest. */}
          {cols.map((c) =>
            c.family ? (
              <span className="wk-who" key={c.key} title={c.name}>
                <i className="wk-dot" style={{ background: c.color }} />
                <b>{c.name}</b>
              </span>
            ) : (
              <button type="button" className="wk-who wk-who-btn" key={c.key} title={`${c.name}s vecka`} aria-label={`Visa ${c.name}s vecka`} onClick={() => navigate(`/person/${c.key}`)}>
                <i className="wk-dot" style={{ background: c.color }} />
                <b>{c.name}</b>
              </button>
            ),
          )}
        </div>
      )}
      <Fit className={`${full ? "week-full" : "week-body"} ${cols.length > 1 ? "wk-matrix" : ""}`} deps={[data, pref]} base={box?.base} noShrink>
        {cols.length > 1
          ? shownDays.map((d, di) => (
              <div key={d.key} className={`day wk-row ${d.isToday ? "today" : ""} ${di < 2 ? "big" : ""}`}>
                <div className="day-name">
                  <b>{d.name}</b>
                  <small>{d.date}</small>
                </div>
                <div className="wk-cells" style={{ ["--cols" as string]: cols.length }}>
                  {cols.map((c) => {
                    // With "show only …" the school day's end is left out: it is not what was asked for and takes room.
                    const sch = c.family || pref?.show ? undefined : schoolEnd(data, c.name, d, pref?.schoolEnd);
                    // Everything is shown: a cell never hides things behind "+N".
                    const shown = cellEvents(d, c);
                    return (
                      <div className="wk-cell" key={c.key} data-who={c.name}>
                        {sch && (
                          <span className={`wk-school ${sch.home ? "" : "away"}`} title={sch.home ? "När skoldagen slutar" : "När skoldagen slutar (hos den andra föräldern)"}>
                            <Icon name="school" size={14} /> slutar {sch.end}
                            {sch.gym ? " · idrott" : ""}
                          </span>
                        )}
                        {shown.map((e, i) => (
                          <button className={`wk-evt ${taskOf(d, c, e) ? `wk-task kind-${taskOf(d, c, e)!.kind}` : ""}`} key={i} style={taskOf(d, c, e) ? undefined : { borderLeftColor: e.color }} onClick={() => actions.openEvent({ ...e, dayLabel: d.name.toLowerCase() })} aria-label={eventLabel(e)}>
                            {e.time && <span className="t">{e.time}</span>}
                            {taskOf(d, c, e) && <span className="wk-kind">{{ läxa: "Läxa", prov: "Prov", inlämning: "Inlämning", uppgift: "Uppgift" }[taskOf(d, c, e)!.kind]}</span>}
                            <span className="ti">{e.title}</span>
                            <TravelBadge t={e.travel} />
                            {c.family && eventPeople(e, known).length > 1 && (
                              <span className="wk-with" aria-hidden="true">
                                {eventPeople(e, known).map((n) => (
                                  <i key={n} style={{ background: data.people.find((p) => p.name === n)?.color }} title={n} />
                                ))}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          : shownDays.map((d, di) => {
          // "Show only homework / activities" applies here too (a homework is a school task with the same title that day).
          const isTask = (e: WeekEvent) => Boolean(data.school?.some((k) => k.tasks.some((t) => t.dayKey === d.key && t.title === e.title)));
          const dayEvents = pref?.show ? d.events.filter((e) => passesShow(pref.show, e, isTask(e))) : d.events;
          return (
          <div key={d.key} className={`day ${d.isToday ? "today" : ""} ${di < 2 ? "big" : ""}`}>
            <div className="day-name">
              <b>{d.name}</b>
              <small>{d.date}</small>
            </div>
            <div className="events">
              {dayEvents.length === 0 && <span className="empty-day">Inget inplanerat</span>}
              {dayEvents.slice(0, full ? undefined : 3).map((e, i) => (
                <button className="event" key={i} onClick={() => actions.openEvent({ ...e, dayLabel: d.name.toLowerCase() })} aria-label={eventLabel(e)}>
                  <EventIcon icon={e.icon} color={e.color} size={di < 2 ? 17 : 15} />
                  {e.time && <span className="t">{e.time}</span>}
                  <span className="title">{e.title}</span>
                  <TravelBadge t={e.travel} />
                  {e.who && e.initial && <Avatar initial={e.initial} color={e.color} name={e.who} />}
                </button>
              ))}
              {!full && dayEvents.length > 3 && (
                <button className="more-chip" aria-label={`${dayEvents.length - 3} till – visa hela veckan`} onClick={() => actions.openPage("veckan")}>
                  +{dayEvents.length - 3}
                </button>
              )}
            </div>
          </div>
          );
        })}
      </Fit>
    </section>
  );
}

