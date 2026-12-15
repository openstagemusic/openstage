import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Le grafiche Instagram di OpenStage.
 *
 * Perché così: le immagini sono tipografia su una griglia, con date, orari e
 * prezzi che devono essere identici alle schede pubblicate. Un modello che
 * "disegna" le lettere sbaglia i numeri, quindi qui l'HTML impagina e Chrome
 * fotografa. Stesso template per tutti i post e le storie: cambia solo il
 * contenuto.
 *
 * Uso:
 *   node scripts/instagram.mjs              tutte
 *   node scripts/instagram.mjs agenda       solo le grafiche col nome che contiene
 *
 * I dati (orari, prezzi, generi) vengono dalle schede pubblicate: se una serata
 * cambia, si aggiorna qui e si rigenera. Niente testo inventato.
 */

const POST_DIR = "public/brand/instagram";
const STORY_DIR = "public/brand/storie";

const COLORS = {
  bg: "#07070D",
  violet: "#8B5CF6",
  cyan: "#22D3EE",
  pink: "#F472B6",
  text: "#FFFFFF",
  muted: "#8A8A99",
  soft: "#C9C9D4",
  line: "rgba(255,255,255,.09)",
};

/* ------------------------------------------------------------------ font --- */

const FAMILIES = [
  "Space+Grotesk:wght@500;600;700",
  "Inter:wght@400;500;600",
  "Space+Mono:wght@400;700",
];

// Chrome non legge le woff2 da un file locale con la stessa disinvoltura con cui
// le legge da un sito: le incastriamo nell'HTML come data URI, così il carattere
// c'è già quando la pagina viene fotografata.
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36";

let cachedFontCss = null;

async function fontCss() {
  if (cachedFontCss) return cachedFontCss;

  let css = "";
  for (const family of FAMILIES) {
    const url = `https://fonts.googleapis.com/css2?family=${family}&display=block`;
    const response = await fetch(url, { headers: { "user-agent": BROWSER_UA } });
    if (!response.ok) throw new Error(`Google Fonts ${family}: HTTP ${response.status}`);
    const sheet = await response.text();

    // Il foglio contiene un blocco per alfabeto: ci serve solo il latino.
    for (const chunk of sheet.split("/*").slice(1)) {
      if (!/^\s*latin\s*\*\//.test(chunk)) continue;
      const file = chunk.match(/url\((https:[^)]+\.woff2)\)/)?.[1];
      if (!file) continue;
      const face = chunk.slice(chunk.indexOf("@font-face"));
      const bytes = Buffer.from(await (await fetch(file)).arrayBuffer());
      css += face.replace(file, `data:font/woff2;base64,${bytes.toString("base64")}`);
    }
  }

  cachedFontCss = css;
  return css;
}

/* --------------------------------------------------------------- impianto --- */

const BASE_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { background: ${COLORS.bg}; overflow: hidden; }
  .frame {
    position: relative;
    width: 1080px;
    background: ${COLORS.bg};
    overflow: hidden;
    display: flex;
    flex-direction: column;
    font-family: "Inter", "Segoe UI", sans-serif;
    color: ${COLORS.text};
    -webkit-font-smoothing: antialiased;
  }
  .post { height: 1350px; padding: 64px 72px 54px; }
  .story { height: 1920px; padding: 100px 96px 84px; }

  /* Griglia e bagliori: identici alle grafiche già pubblicate. */
  .grid {
    position: absolute; inset: 0;
    background-image:
      linear-gradient(to right, rgba(255,255,255,.045) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(255,255,255,.045) 1px, transparent 1px);
    background-size: 60px 60px;
  }
  .glow { position: absolute; border-radius: 50%; }
  .glow-violet {
    width: 980px; height: 980px; top: -430px; right: -340px;
    background: radial-gradient(circle, rgba(139,92,246,.55), rgba(139,92,246,0) 66%);
  }
  .glow-cyan {
    width: 900px; height: 900px; bottom: -420px; left: -280px;
    background: radial-gradient(circle, rgba(34,211,238,.30), rgba(34,211,238,0) 66%);
  }
  .content { position: relative; z-index: 2; display: flex; flex-direction: column; flex: 1; }

  .top { display: flex; justify-content: space-between; align-items: center; }
  .mark {
    font-family: "Space Grotesk", sans-serif; font-weight: 700;
    font-size: 30px; letter-spacing: -.01em;
  }
  .mark .slash { color: ${COLORS.violet}; }
  .post .mark { font-size: 28px; }
  .range, .place {
    font-family: "Space Mono", monospace; font-size: 15px;
    letter-spacing: .30em; color: #6E6E80; text-transform: uppercase;
  }

  .eyebrow {
    font-family: "Space Mono", monospace; font-size: 14px;
    letter-spacing: .36em; color: ${COLORS.cyan}; text-transform: uppercase;
  }
  h1 {
    font-family: "Space Grotesk", sans-serif; font-weight: 700;
    letter-spacing: -.025em; line-height: 1.04; text-wrap: balance;
  }
  .post h1 { font-size: 80px; margin-top: 22px; }
  .story h1 { font-size: 94px; margin-top: 26px; }
  .grad {
    background: linear-gradient(94deg, ${COLORS.violet}, ${COLORS.cyan} 58%, ${COLORS.pink});
    -webkit-background-clip: text; background-clip: text; color: transparent;
  }
  .dot {
    display: inline-block; width: 16px; height: 16px; border-radius: 50%;
    background: ${COLORS.cyan}; margin-left: 10px; vertical-align: 4px;
  }

  .lead {
    font-size: 26px; line-height: 1.38; color: #B9B9C6;
    margin-top: 26px; max-width: 840px;
  }

  /* Righe dell'agenda */
  .rows { margin-top: 50px; }
  .row {
    display: flex; gap: 30px;
    padding: 28px 0; border-top: 1px solid ${COLORS.line};
  }
  .row:last-child { border-bottom: 1px solid ${COLORS.line}; }
  .day {
    font-family: "Space Mono", monospace; font-size: 15px;
    letter-spacing: .10em; color: ${COLORS.cyan};
    width: 96px; flex: none; padding-top: 7px; text-transform: uppercase;
  }
  .title {
    font-family: "Space Grotesk", sans-serif; font-weight: 600;
    font-size: 32px; letter-spacing: -.012em; line-height: 1.16;
  }
  .venue { color: #9A9AAA; font-weight: 500; }
  .meta { font-size: 18px; color: ${COLORS.muted}; margin-top: 7px; }

  /* Blocchi (manifesto, spotlight) */
  .blocks { margin-top: 46px; display: flex; flex-direction: column; gap: 30px; }
  .block-label {
    font-family: "Space Mono", monospace; font-size: 13px;
    letter-spacing: .32em; color: ${COLORS.cyan}; text-transform: uppercase;
  }
  .block-text { font-size: 23px; line-height: 1.4; color: ${COLORS.soft}; margin-top: 10px; }
  .names {
    display: flex; gap: 16px; margin-top: 40px;
  }
  .name {
    flex: 1; border: 1px solid rgba(255,255,255,.16); border-radius: 18px;
    padding: 26px 24px; background: rgba(255,255,255,.03);
  }
  .name strong {
    display: block; font-family: "Space Grotesk", sans-serif;
    font-size: 34px; font-weight: 600; letter-spacing: -.015em;
  }
  .name span {
    display: block; font-family: "Space Mono", monospace; font-size: 13px;
    letter-spacing: .16em; color: ${COLORS.cyan}; margin-top: 12px; text-transform: uppercase;
  }

  .next { margin-top: 44px; }
  .next-label {
    font-family: "Space Mono", monospace; font-size: 12px;
    letter-spacing: .36em; color: #6E6E80; text-transform: uppercase;
  }
  .next-row { font-size: 19px; color: ${COLORS.soft}; margin-top: 13px; }
  .next-day {
    font-family: "Space Grotesk", sans-serif; font-weight: 600;
    color: ${COLORS.text}; margin-right: 16px;
  }

  /* Pillole delle storie */
  .chips { display: flex; gap: 14px; margin-top: 46px; flex-wrap: wrap; }
  .chip {
    font-family: "Space Mono", monospace; font-size: 17px; letter-spacing: .08em;
    font-variant-numeric: tabular-nums;
    text-transform: uppercase; padding: 17px 28px; border-radius: 999px;
    border: 1px solid rgba(255,255,255,.22); color: #EDEDF2;
  }
  .chip-accent {
    border-color: rgba(34,211,238,.55); color: ${COLORS.cyan};
    background: rgba(34,211,238,.08);
  }

  .cta {
    align-self: flex-start; margin-top: auto; margin-bottom: 34px;
    font-family: "Space Mono", monospace; font-size: 16px; letter-spacing: .16em;
    text-transform: uppercase; padding: 20px 34px; border-radius: 999px;
    border: 1px solid rgba(34,211,238,.5); color: ${COLORS.cyan};
    background: rgba(34,211,238,.07);
  }

  .foot {
    position: relative; z-index: 2; margin-top: auto;
    display: flex; justify-content: space-between; align-items: flex-end;
    border-top: 1px solid rgba(255,255,255,.12); padding-top: 24px;
  }
  .url { font-family: "Space Grotesk", sans-serif; font-weight: 600; font-size: 22px; }
  .handle { font-family: "Space Mono", monospace; font-size: 15px; color: ${COLORS.muted}; }
  .story .url { font-size: 26px; }
  .story .handle { font-size: 17px; }
`;

function page(body) {
  return `<!doctype html><html lang="it"><head><meta charset="utf-8">
<style>${cachedFontCss}</style><style>${BASE_CSS}</style></head><body>${body}</body></html>`;
}

function esc(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const mark = `<div class="mark">OPEN<span class="slash">/</span>STAGE</div>`;

/* -------------------------------------------------------------- templates --- */

/**
 * Post 4:5. `rows` sono le serate in primo piano, `next` quelle in coda.
 * Il titolo si spezza a mano con `<br>`: nessun testo va a capo da solo.
 */
function postHtml({
  label,
  eyebrow,
  headline,
  rows = [],
  next = [],
  blocks = [],
  names = [],
  lead,
  leadAfter = false,
  cta,
}) {
  const rowHtml = rows
    .map(
      (row) => `<div class="row">
        <div class="day">${esc(row.day)}</div>
        <div>
          <div class="title">${row.title}${row.venue ? ` <span class="venue">· ${esc(row.venue)}</span>` : ""}</div>
          ${row.meta ? `<div class="meta">${esc(row.meta)}</div>` : ""}
        </div>
      </div>`
    )
    .join("");

  const nextHtml = next.length
    ? `<div class="next">
        <div class="next-label">Prossimamente</div>
        ${next
          .map(
            (item) =>
              `<div class="next-row"><span class="next-day">${esc(item.day)}</span>${esc(item.text)}</div>`
          )
          .join("")}
      </div>`
    : "";

  const namesHtml = names.length
    ? `<div class="names">${names
        .map(
          (item) =>
            `<div class="name"><strong>${esc(item.name)}</strong><span>${esc(item.note)}</span></div>`
        )
        .join("")}</div>`
    : "";

  const blocksHtml = blocks.length
    ? `<div class="blocks">${blocks
        .map(
          (block) =>
            `<div><div class="block-label">${esc(block.label)}</div><div class="block-text">${block.text}</div></div>`
        )
        .join("")}</div>`
    : "";

  return page(`
    <div class="frame post">
      <div class="glow glow-violet"></div>
      <div class="glow glow-cyan"></div>
      <div class="grid"></div>
      <div class="content">
        <div class="top">${mark}<div class="range">${esc(label)}</div></div>
        <div style="margin-top:64px">
          <div class="eyebrow">${esc(eyebrow)}</div>
          <h1>${headline}</h1>
          ${lead && !leadAfter ? `<div class="lead">${lead}</div>` : ""}
        </div>
        ${namesHtml}
        ${rowHtml ? `<div class="rows">${rowHtml}</div>` : ""}
        ${lead && leadAfter ? `<div class="lead">${lead}</div>` : ""}
        ${blocksHtml}
        ${nextHtml}
        ${cta ? `<div class="cta">${esc(cta)} ↗</div>` : ""}
      </div>
      <div class="foot">
        <div class="url">getopenstage.it</div>
        <div class="handle">@getopenstage</div>
      </div>
    </div>`);
}

/** Storia 9:16. In basso resta vuoto: lì vanno sondaggio e sticker. */
function storyHtml({ eyebrow, headline, lead, chips = [], place = "Bergamo" }) {
  return page(`
    <div class="frame story">
      <div class="glow glow-violet"></div>
      <div class="glow glow-cyan"></div>
      <div class="grid"></div>
      <div class="content">
        <div class="top">${mark}<div class="place">${esc(place)}</div></div>
        <div style="margin-top:300px">
          <div class="eyebrow">${esc(eyebrow)}</div>
          <h1>${headline}</h1>
          ${lead ? `<div class="lead">${lead}</div>` : ""}
          <div class="chips">${chips
            .map(
              (chip, index) =>
                `<div class="chip${index === 0 ? " chip-accent" : ""}">${esc(chip)}</div>`
            )
            .join("")}</div>
        </div>
      </div>
      <div class="foot">
        <div class="url">getopenstage.it</div>
        <div class="handle">@getopenstage</div>
      </div>
    </div>`);
}

/* ------------------------------------------------------------- rendering --- */

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);

  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error("Chrome/Edge non trovato: imposta CHROME_PATH.");
  return found;
}

const chrome = findChrome();
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "openstage-ig-"));

function render(html, outFile, width, height) {
  const htmlFile = path.join(profileDir, `${path.basename(outFile, ".png")}.html`);
  fs.writeFileSync(htmlFile, html, "utf8");
  fs.mkdirSync(path.dirname(outFile), { recursive: true });

  execFileSync(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--default-background-color=00000000",
      `--window-size=${width},${height}`,
      "--virtual-time-budget=6000",
      `--user-data-dir=${path.join(profileDir, "profile")}`,
      `--screenshot=${path.resolve(outFile)}`,
      `file:///${htmlFile.replace(/\\/g, "/")}`,
    ],
    { stdio: ["ignore", "ignore", "pipe"] }
  );

  const size = fs.statSync(outFile).size;
  console.log(`✓ ${outFile} (${width}×${height}, ${Math.round(size / 1024)} KB)`);
}

/* ---------------------------------------------------------------- contenuti --- */

/**
 * Il calendario al 15 dicembre 2026. Ogni riga è copiata dalla scheda
 * pubblicata: se cambia un orario o un prezzo sulla mappa, cambia qui.
 */
const GRAPHICS = [
  {
    file: "agenda-16-dicembre.png",
    dir: POST_DIR,
    width: 1080,
    height: 1350,
    html: () =>
      postHtml({
        label: "17 — 19 dicembre",
        eyebrow: "La settimana",
        headline: `Questa settimana<br><span class="grad">a Bergamo si suona.</span><span class="dot"></span>`,
        rows: [
          {
            day: "Gio 17",
            title: "Billy Cobham | The Italian Trio",
            venue: "Druso",
            meta: "21:30 · 40 €",
          },
          { day: "Ven 18", title: "BardoMagno", venue: "Druso", meta: "21:00 · 29,90 €" },
          {
            day: "Sab 19",
            title: "Indie Power DJ set",
            venue: "Druso",
            meta: "23:00 · 8 € (15 € in cassa)",
          },
        ],
        next: [
          { day: "Ven 25", text: "Natale al Druso — jam session · gratis" },
          { day: "Sab 26", text: "Natale in Balera · gratis" },
          { day: "Gio 31", text: "3SOME di Capodanno · Daste, Bergamo" },
        ],
      }),
  },
  {
    file: "agenda-21-dicembre.png",
    dir: POST_DIR,
    width: 1080,
    height: 1350,
    html: () =>
      postHtml({
        label: "25 — 31 dicembre",
        eyebrow: "Natale e Capodanno",
        headline: `A Natale si suona.<br><span class="grad">E due serate sono gratis.</span><span class="dot"></span>`,
        rows: [
          {
            day: "Ven 25",
            title: "Natale al Druso — jam session",
            meta: "21:30 · gratis",
          },
          { day: "Sab 26", title: "Natale in Balera", venue: "Druso", meta: "17:30 · gratis" },
          {
            day: "Gio 31",
            title: "3SOME di Capodanno Vol. 3",
            venue: "Daste, Bergamo",
            meta: "23:00 · 16,50 €",
          },
        ],
      }),
  },
  {
    file: "spotlight-23-dicembre.png",
    dir: POST_DIR,
    width: 1080,
    height: 1350,
    html: () =>
      postHtml({
        label: "Artisti",
        eyebrow: "Da scoprire",
        headline: `Tre progetti<br><span class="grad">della scena bergamasca.</span><span class="dot"></span>`,
        lead: "Semifinalisti di Nuovi Suoni Live, già sulla mappa di OpenStage.",
        names: [
          { name: "Safiye", note: "Bergamo" },
          { name: "ODE", note: "Bergamo" },
          { name: "Matteo Due", note: "Bergamo" },
        ],
        blocks: [
          {
            label: "Perché loro",
            text: "Tre progetti originali che suonano dal vivo in città. Su OpenStage hanno una scheda vera, non un profilo a pagamento.",
          },
        ],
        cta: "Le schede su getopenstage.it",
      }),
  },
  {
    file: "balera-26-dicembre.png",
    dir: POST_DIR,
    width: 1080,
    height: 1350,
    html: () =>
      postHtml({
        label: "26 dicembre",
        eyebrow: "Oggi",
        headline: `Oggi a Bergamo<br><span class="grad">si suona gratis.</span><span class="dot"></span>`,
        rows: [
          {
            day: "Sab 26",
            title: "Natale in Balera",
            venue: "Druso, Ranica",
            meta: "17:30 · ingresso gratuito",
          },
        ],
        lead: "Si comincia nel pomeriggio: musica dal vivo a dieci minuti da Bergamo.",
        leadAfter: true,
        cta: "Orari e mappa",
      }),
  },
  {
    file: "agenda-28-dicembre.png",
    dir: POST_DIR,
    width: 1080,
    height: 1350,
    html: () =>
      postHtml({
        label: "31 dic — 9 gen",
        eyebrow: "Capodanno",
        headline: `Capodanno a Bergamo:<br><span class="grad">dove si suona.</span><span class="dot"></span>`,
        rows: [
          {
            day: "Gio 31",
            title: "3SOME di Capodanno Vol. 3",
            venue: "Daste, Bergamo",
            meta: "23:00 · 16,50 €",
          },
        ],
        next: [
          { day: "Sab 2", text: "So Pure, Alanis Morissette tribute · Druso" },
          { day: "Ven 8", text: "Anarchy in BG · Druso" },
          { day: "Sab 9", text: "Bepi & The Prismas · Druso" },
        ],
      }),
  },
  {
    file: "agenda-30-dicembre.png",
    dir: POST_DIR,
    width: 1080,
    height: 1350,
    html: () =>
      postHtml({
        label: "2 — 17 gennaio",
        eyebrow: "Gennaio",
        headline: `Gennaio a Bergamo<br><span class="grad">si suona.</span><span class="dot"></span>`,
        rows: [
          {
            day: "Sab 2",
            title: "So Pure — Alanis Morissette Tribute",
            venue: "Druso",
            meta: "21:30 · 10 €",
          },
          { day: "Ven 8", title: "Anarchy in BG", venue: "Druso", meta: "22:00 · 15 €" },
          {
            day: "Sab 9",
            title: "Bepi & The Prismas",
            venue: "Druso",
            meta: "21:30 · 15 €",
          },
          {
            day: "Dom 17",
            title: "The Sticky Fingers — Rolling Stones Tribute",
            venue: "Druso",
            meta: "18:00 · 10 €",
          },
        ],
      }),
  },
  {
    file: "manifesto.png",
    dir: POST_DIR,
    width: 1080,
    height: 1350,
    html: () =>
      postHtml({
        label: "Manifesto",
        eyebrow: "OpenStage",
        headline: `La mappa gratuita<br><span class="grad">del live indipendente.</span><span class="dot"></span>`,
        blocks: [
          {
            label: "Per i fan",
            text: "Tutte le serate vicino a te, con orari, prezzi e mappa. Anche quelle dei circoli da cinquanta posti.",
          },
          {
            label: "Per artisti e locali",
            text: "Scheda gratuita, niente pay-to-play, niente commissioni sui biglietti. La pubblichi e la gestisci tu.",
          },
          {
            label: "Dove siamo",
            text: "Partiamo da Bergamo e dalla Bergamasca. Serate vere, locali di zona, artisti che suonano dal vivo.",
          },
        ],
        cta: "Apri la mappa",
      }),
  },

  /* ------------------------------- storie ------------------------------- */
  {
    file: "storia-17-dicembre.png",
    dir: STORY_DIR,
    width: 1080,
    height: 1920,
    html: () =>
      storyHtml({
        eyebrow: "Stasera · gio 17 dicembre",
        headline: `Billy Cobham<br><span class="grad">The Italian Trio</span><span class="dot"></span>`,
        lead: "Jazz fusion al Druso, Ranica.",
        chips: ["21:30", "40 €"],
        place: "Ranica",
      }),
  },
  {
    file: "storia-18-dicembre.png",
    dir: STORY_DIR,
    width: 1080,
    height: 1920,
    html: () =>
      storyHtml({
        eyebrow: "Stasera · ven 18 dicembre",
        headline: `BardoMagno<span class="dot"></span>`,
        lead: "Bardfolk al Druso, Ranica.",
        chips: ["21:00", "29,90 €"],
        place: "Ranica",
      }),
  },
  {
    file: "storia-19-dicembre.png",
    dir: STORY_DIR,
    width: 1080,
    height: 1920,
    html: () =>
      storyHtml({
        eyebrow: "Stasera · sab 19 dicembre",
        headline: `Indie Power<span class="dot"></span>`,
        lead: "DJ set indie al Druso, Ranica.",
        chips: ["23:00", "8 € · 15 € in cassa"],
        place: "Ranica",
      }),
  },
  {
    file: "storia-25-dicembre.png",
    dir: STORY_DIR,
    width: 1080,
    height: 1920,
    html: () =>
      storyHtml({
        eyebrow: "Stasera · ven 25 dicembre",
        headline: `Natale<br><span class="grad">al Druso.</span><span class="dot"></span>`,
        lead: "Jam session e open mic: si ascolta, e si suona.",
        chips: ["21:30", "gratis"],
        place: "Ranica",
      }),
  },
  {
    file: "storia-26-dicembre.png",
    dir: STORY_DIR,
    width: 1080,
    height: 1920,
    html: () =>
      storyHtml({
        eyebrow: "Oggi · sab 26 dicembre",
        headline: `Natale<br><span class="grad">in Balera.</span><span class="dot"></span>`,
        lead: "Musica dal vivo nel pomeriggio, al Druso di Ranica.",
        chips: ["17:30", "gratis"],
        place: "Ranica",
      }),
  },
  {
    file: "storia-31-dicembre.png",
    dir: STORY_DIR,
    width: 1080,
    height: 1920,
    html: () =>
      storyHtml({
        eyebrow: "Stasera · gio 31 dicembre",
        headline: `3SOME<br><span class="grad">di Capodanno.</span><span class="dot"></span>`,
        lead: "Elettronica al Daste, Bergamo. Vol. 3.",
        chips: ["23:00", "16,50 €"],
        place: "Bergamo",
      }),
  },
];

/* -------------------------------------------------------------------- main --- */

const filter = process.argv[2];
const selected = GRAPHICS.filter((graphic) => !filter || graphic.file.includes(filter));

if (selected.length === 0) {
  console.error(`Nessuna grafica corrisponde a "${filter}".`);
  process.exit(1);
}

await fontCss();
for (const graphic of selected) {
  render(graphic.html(), path.join(graphic.dir, graphic.file), graphic.width, graphic.height);
}

fs.rmSync(profileDir, { recursive: true, force: true });
console.log(`\n${selected.length} grafiche pronte.`);
