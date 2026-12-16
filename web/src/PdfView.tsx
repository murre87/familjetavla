import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { useDialog } from "./dialog";

type PdfLib = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type PdfDoc = Awaited<ReturnType<PdfLib["getDocument"]>["promise"]>;

let lib: Promise<PdfLib> | undefined;
/** pdf.js is large: it is loaded only when someone opens a PDF. The "legacy" build also runs on older iPads. */
function loadPdf(): Promise<PdfLib> {
  lib ??= (async () => {
    const [pdf, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]);
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    return pdf;
  })();
  return lib;
}

const docs = new Map<string, Promise<PdfDoc>>();
function openDoc(url: string): Promise<PdfDoc> {
  let p = docs.get(url);
  if (!p) {
    p = loadPdf().then((pdf) => pdf.getDocument({ url }).promise);
    docs.set(url, p);
    p.catch(() => docs.delete(url));
    // A board can run for weeks: keep only the latest few documents in memory.
    if (docs.size > 6) {
      const oldest = docs.keys().next().value;
      if (oldest) {
        void docs.get(oldest)?.then((d) => (d as unknown as { destroy?: () => void }).destroy?.()).catch(() => {});
        docs.delete(oldest);
      }
    }
  }
  return p;
}

/** The page zoom of the whole board ("Storlek"): a canvas is drawn in screen pixels, the layout is measured in zoomed CSS pixels. */
const pageZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;

function Pane({ url, name, onDownload, extra, onError, big, onZoom, onClose }: { url: string; name: string; onDownload?: () => Promise<boolean>; extra?: React.ReactNode; onError?: () => void; big?: boolean; onZoom?: () => void; onClose?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textLayer = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [error, setError] = useState(false);
  const [page, setPage] = useState(1);
  // Zoom in the full-screen view: 1 = the whole page, up to 4x (the box scrolls).
  const [zoom, setZoom] = useState(1);
  const [widthZoom, setWidthZoom] = useState(1);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // The canvas is shown only once the page is drawn (an empty white sheet looks like a broken file).
  const [ready, setReady] = useState(false);
  // A failed download says so and the button turns into "Försök igen" (same as SaveButton in Attachments).
  const [dlFailed, setDlFailed] = useState(false);
  const [dlBusy, setDlBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setDoc(null);
    setError(false);
    setPage(1);
    openDoc(url)
      .then((d) => alive && setDoc(d))
      .catch(() => {
        if (!alive) return;
        setError(true);
        onError?.();
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // The area the page may fill follows the box (it changes with the screen and the board's zoom).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const cv = canvas.current;
    if (!doc || !cv || !size.w || !size.h) return;
    let task: { cancel: () => void; promise: Promise<unknown> } | undefined;
    let layer: { cancel: () => void } | undefined;
    let alive = true;
    setReady(false);
    Promise.all([doc.getPage(page), loadPdf()])
      .then(async ([pg, pdf]) => {
        if (!alive) return;
        const base = pg.getViewport({ scale: 1 });
        // The whole page fits the box at zoom 1; zooming in scrolls the box.
        const fit = Math.min(size.w / base.width, size.h / base.height);
        setWidthZoom(Math.max(1, size.w / base.width / fit));
        const s = fit * (big ? zoom : 1);
        // Sharp on a retina screen, but a full-screen page at 2x is millions of pixels: cap it so a tablet draws it quickly (and iOS keeps the canvas).
        const cssW = base.width * s;
        const cssH = base.height * s;
        const out = Math.min((window.devicePixelRatio || 1) * pageZoom(), Math.sqrt(4_000_000 / (cssW * cssH)));
        const vp = pg.getViewport({ scale: s * out });
        cv.width = Math.floor(vp.width);
        cv.height = Math.floor(vp.height);
        cv.style.width = `${Math.floor(cssW)}px`;
        cv.style.height = `${Math.floor(cssH)}px`;
        if (wrap.current) {
          wrap.current.style.width = `${Math.floor(cssW)}px`;
          wrap.current.style.height = `${Math.floor(cssH)}px`;
        }
        const ctx = cv.getContext("2d");
        if (!ctx) return;
        task = pg.render({ canvasContext: ctx, viewport: vp, canvas: cv });
        // The text layer over the canvas: the words can be marked and copied,
        // and a screen reader gets the page as text, not a picture.
        const tl = textLayer.current;
        if (tl) {
          tl.replaceChildren();
          tl.style.setProperty("--total-scale-factor", String(s));
          tl.style.setProperty("--scale-round-x", "1px");
          tl.style.setProperty("--scale-round-y", "1px");
          const textContent = await pg.getTextContent().catch(() => null);
          if (!alive) return;
          if (textContent) {
            layer = new pdf.TextLayer({ textContentSource: textContent, container: tl, viewport: pg.getViewport({ scale: s }) });
            void (layer as unknown as { render: () => Promise<unknown> }).render().catch(() => {});
          }
        }
        task.promise.then(() => alive && setReady(true)).catch(() => {});
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
      task?.cancel();
      layer?.cancel();
    };
  }, [doc, page, size, zoom, big]);

  const pages = doc?.numPages ?? 0;
  return (
    <div className={`pdf-pane ${big ? "big" : ""}`}>
      <div className="pdf-bar">
        <span className="pdf-name">{name}</span>
        {pages > 1 && (
          <span className="pdf-pager">
            <button className="btn icon" aria-label="Föregående sida" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              <Icon name="chevronLeft" size={20} />
            </button>
            <b className="tabular">
              {page} / {pages}
            </b>
            <button className="btn icon" aria-label="Nästa sida" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>
              <Icon name="chevronRight" size={20} />
            </button>
          </span>
        )}
        {big && (
          <span className="pdf-pager" role="group" aria-label="Zoom">
            <button className="btn icon" aria-label="Zooma ut" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, Math.round((z / 1.25) * 100) / 100))}>
              <Icon name="minus" size={18} />
            </button>
            <b className="tabular">{Math.round(zoom * 100)} %</b>
            <button className="btn icon" aria-label="Zooma in" disabled={zoom >= 4} onClick={() => setZoom((z) => Math.min(4, Math.round(z * 1.25 * 100) / 100))}>
              <Icon name="plus" size={18} />
            </button>
            {zoom === 1 ? (
              <button className="btn small" onClick={() => setZoom(Math.min(4, Math.round(widthZoom * 100) / 100))} disabled={widthZoom <= 1}>
                Förstora
              </button>
            ) : (
              <button className="btn small" onClick={() => setZoom(1)}>
                Hela sidan
              </button>
            )}
          </span>
        )}
        {/* "Öppna" is the full-screen view inside the board (a link would leave it, and a home-screen app has no back button). */}
        {!big && (
          <button className="btn small" onClick={onZoom}>
            <Icon name="link" size={18} /> Öppna
          </button>
        )}
        {onDownload && (
          <>
            <button
              className="btn small"
              disabled={dlBusy}
              onClick={async () => {
                setDlBusy(true);
                setDlFailed(!(await onDownload().catch(() => false)));
                setDlBusy(false);
              }}
            >
              <Icon name="plus" size={18} /> {dlFailed ? "Försök igen" : "Ladda ner"}
            </button>
            {dlFailed && (
              <span className="error-text" role="alert">
                Kunde inte spara filen.
              </span>
            )}
          </>
        )}
        {extra}
        {big && (
          <button className="btn icon" aria-label="Stäng" onClick={onClose}>
            <Icon name="x" />
          </button>
        )}
      </div>
      <div ref={box} className={`pdf-box ${big && zoom > 1 ? "wide" : ""}`} onClick={!big ? onZoom : undefined} role={!big ? "button" : undefined} aria-label={!big ? `Visa ${name} större` : undefined}>
        {error ? <p className="error-text">Kunde inte visa PDF-filen. Tryck på Öppna.</p> : !doc ? <p className="muted">Hämtar…</p> : !ready ? <p className="muted">Ritar sidan…</p> : null}
        <div ref={wrap} className="pdf-page-wrap" hidden={!doc || error || !ready}>
          <canvas ref={canvas} />
          {/* In the small pane a tap opens the full view, so the text layer must not take the tap. */}
          <div ref={textLayer} className={`textLayer ${big ? "" : "pdf-text-off"}`} />
        </div>
      </div>
    </div>
  );
}

/** A PDF shown right in the sheet: the whole page, ‹ › between pages, and a full-screen view to read it. */
export function PdfView({ url, name, onDownload, extra, onError }: { url: string; name: string; onDownload?: () => Promise<boolean>; extra?: React.ReactNode; onError?: () => void }) {
  const [big, setBig] = useState(false);
  const dialogRef = useDialog(() => setBig(false), big);
  return (
    <>
      <Pane url={url} name={name} onDownload={onDownload} extra={extra} onError={onError} onZoom={() => setBig(true)} />
      {big &&
        createPortal(
          <div ref={dialogRef} tabIndex={-1} className="pdf-overlay" role="dialog" aria-modal="true" aria-label={name}>
            <Pane url={url} name={name} onDownload={onDownload} extra={extra} big onClose={() => setBig(false)} />
          </div>,
          document.body,
        )}
    </>
  );
}
