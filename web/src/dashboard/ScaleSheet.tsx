import { useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../Icon";
import { BOX_TITLE, BoxSheet, HIDEABLE } from "./BoxSheet";
import type { BoxId } from "../../../server/src/boxprefs";
import { useBoxPrefs } from "../boxprefs";
import { BOX_IDS } from "../../../server/src/boxprefs";
import { useDialog } from "../dialog";
import { startArranging } from "../layout";
import { SCALE_MAX, SCALE_MIN, readScale, saveScale, screensaverOff, setScreensaverOff } from "../uiscale";
import { readLook, saveLook, type Look } from "../look";

const PRESETS = [0.7, 0.8, 0.9, 1, 1.15];

/** "Skärmstorlek": gör allt mindre eller större på just den här skärmen. Syns direkt medan man drar. */
/**
 * `onInstall`: the board can be installed as an app on this screen (it is not yet).
 * The start page boxes and "Ordna startsidan" are always here: one design in every theme.
 */
export function ScaleSheet({ onClose, names = [], all = names, onInstall }: { onClose: () => void; names?: string[]; all?: string[]; onInstall?: () => void }) {
  const [z, setZ] = useState(readScale);
  const [saverOff, setSaverOff] = useState(screensaverOff);
  const [look, setLook] = useState<Look>(readLook);
  const set = (v: number) => setZ(saveScale(v));
  const pct = Math.round(z * 100);
  const { prefs, setPref, resetAll } = useBoxPrefs();
  const [box, setBox] = useState<BoxId | null>(null);
  const dialogRef = useDialog(onClose);
  const boxIds = BOX_IDS;
  const hiddenBoxes = HIDEABLE.filter((id) => prefs[id]?.hidden);
  const anyBoxPrefs = boxIds.some((id) => prefs[id]);
  return createPortal(
    <div className="overlay" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} className="sheet sheet-md scale-sheet" role="dialog" aria-modal="true" aria-label="Skärm" onClick={(e) => e.stopPropagation()} >
        <div className="row gap">
          <h2 className="grow" style={{ fontSize: "var(--t-3xl)" }}>
            Skärm
          </h2>
          <button className="btn icon" aria-label="Stäng" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Storlek: mindre ger plats åt fler kort utan att behöva bläddra. Gäller bara den här skärmen.
        </p>
        <div className="scale-row">
          <button className="btn icon" aria-label="Mindre" onClick={() => set(z - 0.05)} disabled={z <= SCALE_MIN}>
            <Icon name="minus" />
          </button>
          <input type="range" min={SCALE_MIN * 100} max={SCALE_MAX * 100} step={5} value={pct} aria-label="Skärmstorlek i procent" onChange={(e) => set(Number(e.target.value) / 100)} />
          <button className="btn icon" aria-label="Större" onClick={() => set(z + 0.05)} disabled={z >= SCALE_MAX}>
            <Icon name="plus" />
          </button>
          <b className="scale-pct">{pct} %</b>
        </div>
        <div className="row gap wrap">
          {PRESETS.map((p) => (
            <button key={p} className={`btn small ${Math.abs(z - p) < 0.01 ? "primary" : ""}`} onClick={() => set(p)}>
              {Math.round(p * 100)} %{p === 1 ? " (standard)" : ""}
            </button>
          ))}
        </div>
        <div className="boxes-row">
          <b>Utseende</b>
          <small className="muted">A Meningar är standard. D Kalenderblad ger hela tavlan papperskänsla med handskrift. Gäller bara den här skärmen och sparas.</small>
          <div className="seg-btns" role="group" aria-label="Utseende">
            <button className={`btn small ${look === "a" ? "primary" : ""}`} aria-pressed={look === "a"} onClick={() => setLook(saveLook("a"))}>A Meningar</button>
            <button className={`btn small ${look === "d" ? "primary" : ""}`} aria-pressed={look === "d"} onClick={() => setLook(saveLook("d"))}>D Kalenderblad</button>
          </div>
        </div>
        <div className="boxes-row">
          <b>Rutor</b>
          <small className="muted">
            Tryck på kugghjulet uppe till höger i en ruta, håll fingret på rutan, eller välj den här, för att ändra just den: textstorlek, täthet, antal dagar, vad som visas eller dölja den på den här
            skärmen. Vilka kort som visas för hela familjen väljs under Inställningar → Startskärm.
          </small>
            <div>
              <button
                className="btn small primary"
                onClick={() => {
                  onClose();
                  startArranging();
                }}
              >
                <Icon name="move" size={16} /> Ordna startsidan
              </button>
            </div>
          <div className="seg-btns">
            {boxIds.map((id) => (
              <button key={id} className="btn small" onClick={() => setBox(id)}>
                {BOX_TITLE[id]}
              </button>
            ))}
          </div>
          {hiddenBoxes.length > 0 && (
            <div className="seg-btns">
              {hiddenBoxes.map((id) => (
                <button key={id} className="btn small" onClick={() => setPref(id, { hidden: undefined })}>
                  Visa {BOX_TITLE[id].toLowerCase()}
                </button>
              ))}
            </div>
          )}
          {anyBoxPrefs && (
            <div>
              <button className="btn small" onClick={() => resetAll()}>
                Återställ alla rutor
              </button>
            </div>
          )}
        </div>
        {box && boxIds.includes(box) && <BoxSheet id={box} names={names} all={all} onClose={() => setBox(null)} />}
        {/* Reload and install used to sit in the board's header all the time; they are this screen's business, so they live here. */}
        <div className="row gap wrap">
          <button className="btn" onClick={() => window.location.reload()}>
            <Icon name="refresh" size={18} /> Ladda om tavlan
          </button>
          {onInstall && (
            <button
              className="btn"
              onClick={() => {
                onClose();
                onInstall();
              }}
            >
              <Icon name="install" size={18} /> Installera som app
            </button>
          )}
        </div>
        <label className="saver-row">
          <input
            type="checkbox"
            checked={!saverOff}
            onChange={(e) => {
              setScreensaverOff(!e.target.checked);
              setSaverOff(!e.target.checked);
            }}
          />
          <span>
            <b>Skärmsläckare på den här skärmen</b>
            <small className="muted"> Svart skärm med klocka på natten (tiderna ställs i Inställningar, standard 22–06) och fotoramen om den är på. Avstängd här även om det är på i inställningarna.</small>
          </span>
        </label>
      </div>
    </div>,
    document.body,
  );
}
