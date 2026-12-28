// Willkommens-Bild: Banner mit Avatar, Name und Mitgliedsnummer (PNG, 1100 × 360).
// Braucht das Paket @napi-rs/canvas – fehlt es, gibt render() null zurück und der Bot schickt die Textnachricht.
"use strict";
const path = require("path");

let canvas = null;
try {
  canvas = require("@napi-rs/canvas");
  const dir = path.join(__dirname, "..", "assets", "fonts");
  canvas.GlobalFonts.registerFromPath(path.join(dir, "Inter-Bold.otf"), "CTBold");
  canvas.GlobalFonts.registerFromPath(path.join(dir, "Inter-Medium.otf"), "CTMedium");
} catch { canvas = null; }

const W = 1100, H = 360;

function fit(ctx, text, font, size, max) {
  let s = size;
  do { ctx.font = `${s}px ${font}`; s -= 2; } while (ctx.measureText(text).width > max && s > 20);
  return text;
}

/** @returns {Promise<Buffer|null>} */
async function render({ name, avatarUrl, number, server, color = "#3B82F6" }) {
  if (!canvas) return null;
  if (!/^#[0-9a-f]{6}$/i.test(color)) color = "#3B82F6";
  const { createCanvas, loadImage } = canvas;
  const c = createCanvas(W, H), ctx = c.getContext("2d");

  // Hintergrund: dunkel mit Farbverlauf in der Markenfarbe
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0d1117");
  bg.addColorStop(1, "#151b26");
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, 28); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, 28); ctx.clip();
  const glow = ctx.createRadialGradient(250, 180, 20, 250, 180, 420);
  glow.addColorStop(0, color + "66"); glow.addColorStop(1, color + "00");
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.06; ctx.fillStyle = color;
  ctx.save(); ctx.translate(W - 300, 0); ctx.rotate(0.35);
  for (let i = 0; i < 8; i++) ctx.fillRect(i * 52, -120, 22, H + 240); // dezente Schrägstreifen rechts
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color; ctx.fillRect(0, H - 8, W, 8);
  ctx.restore();

  // Avatar im Ring
  const cx = 190, cy = 180, r = 112;
  ctx.beginPath(); ctx.arc(cx, cy, r + 10, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI * 2); ctx.fillStyle = "#0d1117"; ctx.fill();
  try {
    const res = await fetch(avatarUrl);
    const img = await loadImage(Buffer.from(await res.arrayBuffer()));
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2); ctx.restore();
  } catch {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = "#2b3442"; ctx.fill();
  }

  // Texte
  const x = 350, max = W - x - 50;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color; ctx.font = "30px CTBold";
  ctx.fillText("WILLKOMMEN", x, 112);
  ctx.fillStyle = "#ffffff";
  fit(ctx, server, "CTBold", 40, max); ctx.fillText(server, x, 158);
  fit(ctx, name, "CTBold", 68, max); ctx.fillText(name, x, 236);
  ctx.fillStyle = "#9aa4b2"; ctx.font = "28px CTMedium";
  ctx.fillText(`Mitglied #${number}`, x, 288);

  return c.encode("png");
}

module.exports = { render, available: () => !!canvas };
