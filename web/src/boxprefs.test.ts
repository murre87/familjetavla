import { describe, expect, it } from "vitest";
import { boxesOffByHomeChoice, teknikParts } from "./boxprefs";

const home = (off: string[]) =>
  ["now", "meals", "schoolday", "reminders", "week", "temps", "lights", "buttons", "music", "todo"].map((id) => ({ id, on: !off.includes(id) }));

describe("boxesOffByHomeChoice", () => {
  it("keeps every box when every card is on", () => {
    expect(boxesOffByHomeChoice(home([]))).toEqual([]);
  });

  it("Nu, Maten and Veckan follow their cards (the choice survives from the classic design)", () => {
    expect(boxesOffByHomeChoice(home(["now", "meals", "week"]))).toEqual(["nu", "mat", "vecka"]);
  });

  it("Idag goes away only when both reminders and school day are off", () => {
    expect(boxesOffByHomeChoice(home(["reminders"]))).toEqual([]);
    expect(boxesOffByHomeChoice(home(["reminders", "schoolday"]))).toEqual(["idag"]);
  });

  it("the bottom row goes away when all of temperatures, lights, buttons and music are off", () => {
    expect(boxesOffByHomeChoice(home(["temps", "lights", "buttons"]))).toEqual([]);
    expect(boxesOffByHomeChoice(home(["temps", "lights", "buttons", "music"]))).toEqual(["teknik"]);
  });

  it("Att göra is governed by the chosen list, not the card choice", () => {
    expect(boxesOffByHomeChoice(home(["todo"]))).toEqual([]);
  });

  it("a card missing from an old config counts as on", () => {
    expect(boxesOffByHomeChoice([])).toEqual([]);
  });
});

describe("teknikParts", () => {
  it("reports each part of the bottom row", () => {
    expect(teknikParts(home(["temps", "music"]))).toEqual({ temps: false, lights: true, buttons: true, music: false });
  });
});
