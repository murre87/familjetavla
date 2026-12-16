# Familjetavla – designsystem A

Ett enda, platt system för alla skärmar och teman (issue #118, valt av Emil 2026-12-16).
Det klassiska glasutseendet är borttaget; det finns ingen designväxel. Koden:
`web/src/tokens.css` (alla färger, textstorlekar, hörn och luftmått), `web/src/styles.css`
(bas + komponenter) och `web/src/layout.css` (startsidans och sidornas layout).

## Principer

Tavlan läses på 2–3 meters avstånd, i förbifarten. Därför: en sak först, lugn yta,
ikoner och färg per person, och text som alltid klarar WCAG AA (4,5:1).

* **Platt och tätt.** En tunn linje i stället för skuggor och oskärpa. Ett kort-hörn
  (14 px), en luft (12 px mellan korten, 16 px inuti), knappar som aldrig bryter rad.
* **Ett typsnitt** (Manrope) i fem storlekar i grunden: 13/15/17/22/44 px, plus
  tokens för stora siffror och klockor. Inga andra storlekar används – allt kommer
  ur skalorna i `tokens.css`.
* **En färg betyder en person.** Personfärger som text räknas fram till AA mot
  temats ytor (`server/src/color.ts`).
* **Inget försvinner tyst.** En vy eller ruta utan data säger det rakt ut
  (tomläge) i stället för att stå tom eller försvinna.
* **Läsbart före komplett.** Innehåll krymper aldrig under 60 % (topprutorna
  85 %, veckan och sidorna inte alls) – i stället rullar ytan.

## Teman

Samma layout i alla fyra teman; bara färgerna byts, med `data-theme` på `<html>`.
Regler som bara gäller ett tema skopas alltid med `[data-theme="…"]` – det finns
ingen `data-design` längre, så inget kan läcka mellan teman.

| Tema | Bakgrund | Kort | Linje | Text | Dämpad | Accent |
|---|---|---|---|---|---|---|
| Mörkt | `#0e1622` | `#152131` | `#26364b` | `#eaf0f7` | `#9fb0c4` | `#3cc4a0` |
| Ljust | `#eaf0f5` | `#ffffff` | `#dde5ed` | `#0f1b2d` | `#5d6d80` | `#0b7a5f` |
| E-ink | vitt | vitt | svart | svart | `#222` | svart |
| Spegel | svart | genomskinligt | vit 14 % | vitt | `#c8c8c8` | vitt |

Mörka värden är låsta. Avdelare inuti kort (`--divider #3d5470`, 2,1:1 mot kortet)
och staplar (`--bar #4a617d`, 2,6:1) är ljusare än kortlinjen så att de syns.
E-ink: linjer i stället för fyllningar, gråskala, inga animationer. Spegel: vitt
på rent svart, inga lådor. Tema "auto" följer dygnet (ljust dag, mörkt kväll).

## Startsidan

Rutnät av rutor som familjen själv ordnar (håll inne en ruta, eller Aa →
Ordna startsidan): Nu, Idag, Maten, Veckan per person, Att göra och teknikraden
längst ner (temperaturer, ljus, snabbknappar, musik).

**Vilka kort som visas är familjens val** (Inställningar → Startskärm) och
bevaras från det klassiska utseendet: Nu/Maten/Veckan följer sina kort, Idag
och teknikraden sina delar. Övriga kort samlas under Alla kort. Varje ruta kan
dessutom döljas eller justeras per skärm (kugghjulet i rutan).

Skolan har en egen vy med flikar per barn: idag/nästa skoldag, läxor och veckan.

## Kontroller och dialoger

En knappbas (`.btn`) för allt tryckbart; `.seg-btn`/`.chip-btn` är val i en rad,
`.big-btn`/`.light-btn` stora tryckytor, `.hf-pill` raden längst ner på
startsidan. Alla delar kant, yta, hörn och tryckkänsla – varianterna ändrar
bara storlek och inriktning. `.chip` är en etikett, ingen knapp.

Dialogbredder kommer ur tokens: `--dialog-sm` 460, `--dialog-md` 560,
`--dialog-lg` 720 (klasserna `.sheet-sm/md/lg`). Alla dialoger stängs med
Escape, håller fokus inne och lämnar tillbaka fokus (dialog.ts).

## Bygga ett nytt kort

1. Lägg till id i `HOME_WIDGETS` (`server/src/types.ts`) och data i `buildDashboard`.
2. Rendera som `<section className="card">` med `<h2>`; använd tokens
   (`--text`, `--muted`, `--accent`, `--t-*`, `--r-*`), aldrig hårdkodade
   färger/storlekar. Nya färger/storlekar läggs i `tokens.css`.
3. Utan data: visa ett tomläge (`.empty-state`) som säger vad som saknas och
   var det ställs in – försvinn aldrig tyst.
4. Etikett i `WIDGET_LABELS` så kortet går att slå på/av under Startskärm.
