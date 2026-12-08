import { useState } from "react";

/**
 * A text field whose value also lives in the parent (a word list, a decimal
 * number): the field keeps exactly what is typed ("12,", "match, ") while
 * typing, but adopts the parent's value when it changes from somewhere else
 * (a checkbox adding a word, a select resetting the list, a save normalising
 * the number) instead of showing – and later overwriting with – stale text.
 *
 * Values are compared by a canonical key string the caller provides, so the
 * echo of the user's own typing (which the parent stores and passes back)
 * is recognised and never reformats the field mid-keystroke. An external
 * change that lands while the field is focused is adopted on blur, so it
 * cannot yank the text away under the user's fingers.
 */
export function shouldAdoptExternal(valueKey: string, emittedKey: string, focused: boolean): boolean {
  return valueKey !== emittedKey && !focused;
}

export function useSyncedText(valueKey: string, format: (key: string) => string, parseKey: (text: string) => string | null) {
  const [text, setText] = useState(() => format(valueKey));
  const [seen, setSeen] = useState(valueKey);
  const [emitted, setEmitted] = useState(valueKey);
  const [focused, setFocused] = useState(false);
  if (valueKey !== seen) {
    setSeen(valueKey);
    if (shouldAdoptExternal(valueKey, emitted, focused)) {
      setText(format(valueKey));
      setEmitted(valueKey);
    }
  }
  return {
    text,
    /** The user typed: show it as-is, and remember the value it produced (null = nothing emitted, e.g. not a number yet). */
    change: (t: string, emittedKey: string | null) => {
      setText(t);
      if (emittedKey !== null) setEmitted(emittedKey);
    },
    onFocus: () => setFocused(true),
    onBlur: () => {
      setFocused(false);
      // Leaving the field settles it: adopt an external change that arrived
      // while typing, and drop text that never became a value.
      const k = parseKey(text);
      if (k === null || k !== valueKey) {
        setText(format(valueKey));
        setEmitted(valueKey);
      }
    },
  };
}

/** "match, cup" ↔ ["match", "cup"] (the Words field). */
export const parseWords = (text: string): string[] =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
export const wordsKey = (value: string[] | undefined): string => JSON.stringify(value ?? []);
export const formatWordsKey = (key: string): string => (JSON.parse(key) as string[]).join(", ");

/** "12,5" from a Swedish keyboard ↔ 12.5 (the DecimalField). Null = not a usable number. */
export function parseDecimal(text: string): number | null {
  if (text.trim() === "") return 0;
  const n = Number(text.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
export const decimalKey = (value: number): string => String(value);
export const formatDecimalKey = (key: string): string => key.replace(".", ",");
