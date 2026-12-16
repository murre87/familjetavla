import type { Dashboard } from "../../../server/src/types";
import { AnimatedNumber } from "../dashboard/bits";
import { pricePlot } from "./priceBars";
import type { WidgetModule } from "./types";

export function PriceCard({ prices }: { prices: NonNullable<Dashboard["prices"]> }) {
  // Negative prices hang below a zero line instead of vanishing (see priceBars).
  const plot = pricePlot(prices.bars.map((b) => b.price));
  const fmt = (n: number) => n.toFixed(2).replace(".", ",");
  const quarter = prices.resolution === "quarter";
  // One label per whole hour, a few hours apart (four times as many bars when they are quarters).
  // Quarters: a label under every sixth whole hour, placed where its bar is (the bars are four times as many, so "evenly spread" would be wrong).
  const ticks = quarter
    ? prices.bars.flatMap((b, i) => (b.minute === "00" && Number(b.hour) % 6 === 0 ? [{ label: b.hour, at: i / prices.bars.length }] : []))
    : prices.bars.filter((_, i) => i % 6 === 0 || i === prices.bars.length - 1).map((b) => ({ label: b.hour, at: -1 }));
  return (
    <section className="card strong">
      <div className="card-head">
        <h2>Elpris</h2>
        <span className={`chip ${prices.level === "dyrt" ? "danger" : prices.level === "billigt" ? "good" : ""}`}>{prices.level}</span>
      </div>
      <div className="row gap" style={{ alignItems: "baseline" }}>
        <span className="muted">Nu</span>
        <span className="big-num">
          <AnimatedNumber value={prices.now} decimals={2} />
          <small>kr/kWh{prices.kind === "spot" ? " spot" : ""}</small>
        </span>
      </div>
      <div
        className={`bars ${quarter ? "quarter" : ""}`}
        role="img"
        aria-label={`Elpris kommande ${quarter ? "24 timmar per kvart" : `${prices.bars.length} timmar`}${plot.hasNegative ? ", negativa priser under nollinjen" : ""}`}
      >
        {prices.bars.map((b, i) => (
          <div key={i} className="bar-col" title={`${b.hour}:${b.minute ?? "00"} ${fmt(b.price)} kr`}>
            <i
              className={`${b.current ? "current" : b.cheap ? "cheap" : ""} ${plot.bars[i]!.negative ? "neg" : ""}`}
              style={{ height: `${plot.bars[i]!.height}%`, bottom: `${plot.bars[i]!.bottom}%` }}
            />
          </div>
        ))}
        {plot.hasNegative && <span className="zero-line" style={{ bottom: `min(${plot.zeroAt}%, calc(100% - 1px))` }} aria-hidden="true" />}
      </div>
      <div className={`axis ${quarter ? "axis-at" : ""}`}>
        {ticks.map((t, i) => (
          <span key={i} style={quarter ? { left: `${t.at * 100}%` } : undefined}>
            {t.label}
          </span>
        ))}
      </div>
      {prices.cheapest && (
        <b style={{ color: "var(--accent)", fontSize: "var(--t-body)" }}>
          Billigast {prices.cheapest.from}–{prices.cheapest.to} · {fmt(prices.cheapest.avg)} kr
        </b>
      )}
    </section>
  );
}

const widget: WidgetModule = {
  id: "prices",
  label: "Elpris",
  size: (data) => (data.prices ? 3 : 0),
  render: ({ data }) => (data.prices ? <PriceCard prices={data.prices} /> : null),
  opens: { tab: "energy" },
};
export default widget;
