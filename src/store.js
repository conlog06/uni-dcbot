// Datenablage des Bots: Tickets, Level, Verwarnungen, Votes, verknüpfte Accounts usw.
// Mit "mysql" in config.json → Tabelle bot_store in deiner MySQL-Datenbank (sicher, überlebt alles).
// Ohne MySQL → data.json. Zusätzlich wird data.json alle 5 Minuten als Sicherung geschrieben.
"use strict";
const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "..", "data.json");
let data = {};
try { data = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { data = {}; }

let pool = null;
const dirty = new Set();
let timer = null, fileTimer = null, lastError = null;

function writeFile() {
  fs.writeFile(FILE + ".tmp", JSON.stringify(data, null, 1), err => {
    if (!err) fs.rename(FILE + ".tmp", FILE, () => {});
  });
}

async function flush() {
  timer = null;
  if (!pool) return writeFile();
  const keys = [...dirty];
  dirty.clear();
  for (const k of keys) {
    try {
      await pool.query("insert into bot_store (k, v, updated) values (?, ?, ?) on duplicate key update v = values(v), updated = values(updated)",
        [k, JSON.stringify(data[k] ?? null), Date.now()]);
      lastError = null;
    } catch (e) {
      dirty.add(k); // beim nächsten Mal erneut
      lastError = e.message;
    }
  }
  if (dirty.size && !timer) timer = setTimeout(flush, 30_000);
}

function save(key) {
  if (key) dirty.add(key);
  else Object.keys(data).forEach(k => dirty.add(k));
  if (!timer) timer = setTimeout(flush, pool ? 2000 : 1000);
}

module.exports = {
  /** Vor dem Start aufrufen: verbindet MySQL (falls eingetragen) und lädt alles */
  async init(config) {
    const m = config.mysql;
    if (m?.host && m?.database) {
      try {
        const mysql = require("mysql2/promise");
        pool = mysql.createPool({ host: m.host, port: m.port || 3306, user: m.user, password: m.password, database: m.database,
          connectionLimit: 3, charset: "utf8mb4", connectTimeout: 10_000 });
        await pool.query("create table if not exists bot_store (k varchar(100) not null primary key, v longtext, updated bigint not null default 0) default charset = utf8mb4");
        const [rows] = await pool.query("select k, v from bot_store");
        if (rows.length) {
          data = {};
          for (const r of rows) { try { data[r.k] = JSON.parse(r.v); } catch { /* kaputter Eintrag */ } }
          console.log(`Speicher: MySQL (${rows.length} Einträge).`);
        } else {
          console.log(`Speicher: MySQL – übernehme ${Object.keys(data).length} Einträge aus data.json.`);
          save();
          await flush();
        }
      } catch (e) {
        pool = null;
        lastError = e.message;
        console.warn("MySQL nicht erreichbar – nutze data.json:", e.message);
      }
    } else console.log("Speicher: data.json (für mehr Sicherheit \"mysql\" in config.json eintragen).");
    fileTimer = setInterval(writeFile, 5 * 60_000); // Sicherungskopie
  },
  get(key, def) {
    if (data[key] === undefined) { data[key] = def; }
    return data[key];
  },
  set(key, value) { data[key] = value; save(key); },
  save: () => save(),
  backend: () => pool ? `MySQL ✅${lastError ? ` (letzter Fehler: ${lastError.slice(0, 60)})` : ""}` : `data.json${lastError ? ` (MySQL-Fehler: ${lastError.slice(0, 60)})` : ""}`,
  async close() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (pool && dirty.size) await flush();
    if (fileTimer) clearInterval(fileTimer);
    try { fs.writeFileSync(FILE, JSON.stringify(data, null, 1)); } catch { /* egal */ }
    await pool?.end().catch(() => {});
  }
};
