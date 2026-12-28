// Prüfungsplan auslesen: Foto/Screenshot (Texterkennung mit tesseract.js, läuft komplett auf dem Bot) oder eingefügter Text.
// Ergebnis: [{ date: "05.01.2027", time: "08:30", end: "09:30", course: "BWP", room: "C331-C332" }]
"use strict";
const path = require("path");

const DAYS = /\b(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag|mo|di|mi|do|fr|sa|so)\b\.?/gi;

/** Tabellenzeilen aus Text holen. Eine Zeile zählt, wenn sie ein Datum enthält. */
function parseRows(text) {
  const rows = [];
  for (const raw of String(text).split(/\r?\n/)) {
    let s = raw.replace(/[|\[\]{}‚„“”]/g, " ").replace(/[–—_]/g, "-");
    const d = /(\d{1,2})\s?[.,]\s?(\d{1,2})\s?[.,]\s?(\d{4}|\d{2})(?!\d)/.exec(s);
    if (!d || d[1] < 1 || d[1] > 31 || d[2] < 1 || d[2] > 12) continue;
    s = s.replace(d[0], " ");
    const two = n => String(n).padStart(2, "0"), row = { date: `${two(d[1])}.${two(d[2])}.${d[3].length === 2 ? "20" + d[3] : d[3]}`, time: null, end: null, course: null, room: null };
    const clock = "([01]?\\d|2[0-3])\\s?[:.]\\s?([0-5]\\d)";
    const t = new RegExp(`(?<!\\d)${clock}(?!\\d)(?:\\s*(?:uhr)?\\s*(?:-|bis)\\s*${clock}(?!\\d))?(?:\\s*uhr)?`, "i").exec(s);
    if (t) {
      row.time = `${two(t[1])}:${t[2]}`;
      if (t[3]) row.end = `${two(t[3])}:${t[4]}`;
      s = s.replace(t[0], " ");
    }
    s = s.replace(DAYS, " ");
    // Raum: Buchstabe(n) + Zahl, auch mehrere („C331-C332“, „A 101 / A 102“)
    const r = /\b[A-Z]{1,2}\s?\d{2,4}[a-z]?(?:\s*[-\/,+]\s*(?:[A-Z]{1,2}\s?)?\d{2,4}[a-z]?)*(?!\w)/.exec(s) || /\b(Audimax|Aula|Online|ILIAS|H(?:ör)?saal\s?\w+)\b/i.exec(s);
    if (r) { row.room = r[0].replace(/\s*([-\/,+])\s*/g, "$1").trim(); s = s.replace(r[0], " "); }
    const c = /\b[A-ZÄÖÜ][A-ZÄÖÜa-z]{1,6}\b/.exec(s.replace(/[^\wÄÖÜäöüß ]/g, " "));
    if (c && c[0].slice(1) !== c[0].slice(1).toLowerCase()) row.course = c[0].toUpperCase();
    rows.push(row);
  }
  return rows;
}

/** Bild vorbereiten: Schwarz-Weiß (auch bei schiefem Licht) und Tabellenlinien entfernen – sie stören die Erkennung */
async function clean(buffer) {
  const { createCanvas, loadImage } = require("@napi-rs/canvas");
  const img = await loadImage(buffer);
  const W = Math.min(2000, Math.max(1400, img.width)), H = Math.round(img.height * W / img.width);
  if (H > 6000) throw new Error("Bild ist zu lang – bitte zuschneiden");
  const cv = createCanvas(W, H), g = cv.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.drawImage(img, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H), n = W * H, gray = new Uint8Array(n);
  let mean = 0;
  for (let k = 0; k < n; k++) mean += gray[k] = (px.data[k * 4] * 77 + px.data[k * 4 + 1] * 150 + px.data[k * 4 + 2] * 29) >> 8;
  if (mean / n < 110) for (let k = 0; k < n; k++) gray[k] = 255 - gray[k]; // Dark Mode umdrehen
  // Schwelle je Umgebung (Integralbild)
  const sum = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) for (let x = 0, line = 0; x < W; x++) { line += gray[y * W + x]; sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + line; }
  const R = Math.round(W / 60), dark = new Uint8Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1);
    const avg = (sum[y1 * (W + 1) + x1] - sum[y0 * (W + 1) + x1] - sum[y1 * (W + 1) + x0] + sum[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    dark[y * W + x] = gray[y * W + x] < avg * 0.8 ? 1 : 0;
  }
  // Zusammenhängende Flächen: sehr breite/hohe sind Tabellenlinien, winzige sind Bildrauschen
  const stack = new Int32Array(n), keep = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (dark[s] !== 1) continue;
    let top = 0, end = 0, minX = W, maxX = 0, minY = H, maxY = 0;
    stack[end++] = s; dark[s] = 2;
    while (top < end) {
      const k = stack[top++], x = k % W, y = (k - x) / W;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const m = ny * W + nx;
        if (dark[m] === 1) { dark[m] = 2; stack[end++] = m; }
      }
    }
    const w = maxX - minX + 1, h = maxY - minY + 1;
    const line = w > W / 8 || h > W / 14 || (w > 40 && w > h * 12) || (h > 40 && h > w * 8);
    if (!line && end >= 6) for (let k = 0; k < end; k++) keep[stack[k]] = 1;
  }
  for (let k = 0; k < n; k++) { const v = keep[k] ? 0 : 255; px.data[k * 4] = px.data[k * 4 + 1] = px.data[k * 4 + 2] = v; px.data[k * 4 + 3] = 255; }
  g.putImageData(px, 0, 0);
  return cv.toBuffer("image/png");
}

let busy = Promise.resolve();
/** Bild → Zeilen. Immer nur ein Bild gleichzeitig (Speicher), die Erkennung wird danach wieder beendet. */
function scan(buffer) {
  const job = busy.then(async () => {
    const { createWorker } = require("tesseract.js");
    const langPath = path.join(path.dirname(require.resolve("@tesseract.js-data/deu/package.json")), "4.0.0_best_int");
    const image = await clean(buffer);
    const worker = await createWorker("deu", 1, { langPath, cacheMethod: "none" });
    try {
      await worker.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" });
      const { data } = await worker.recognize(image);
      return { rows: parseRows(data.text), text: data.text };
    } finally { await worker.terminate(); }
  });
  busy = job.catch(() => {});
  return job;
}

module.exports = { parseRows, scan, clean };
