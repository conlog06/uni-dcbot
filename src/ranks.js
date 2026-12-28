// Team-Stufen (Moderator+, Admin+) aus config.roles.ranks – die Rollen-IDs trägt /setup ein.
"use strict";
const fs = require("fs");
const path = require("path");
const { PermissionFlagsBits: P } = require("discord.js");

const CONFIG = path.join(__dirname, "..", "config.json");
const ORDER = ["owner", "admin", "moderator"]; // höchster zuerst
const isId = v => /^\d{15,}$/.test(String(v || ""));

module.exports = config => {
  /** { t: { mod, admin } } – jeweils die Rollen-IDs ab dieser Stufe */
  async function tiers(guild) {
    const map = config.roles.ranks || {};
    const upTo = name => ORDER.slice(0, ORDER.indexOf(name) + 1).map(r => map[r]).filter(id => isId(id) && guild.roles.cache.has(id));
    return { t: { mod: upTo("moderator"), admin: upTo("admin") } };
  }

  /** Hat das Mitglied mindestens diese Stufe? (Administratoren immer) */
  async function atLeast(member, tier) {
    if (!member) return false;
    if (member.permissions?.has(P.Administrator)) return true;
    const { t } = await tiers(member.guild);
    return (t[tier] || []).some(id => member.roles.cache.has(id));
  }

  /** Werte in config.json (und im laufenden Bot) setzen: [["channels.ticketCategory", "123"], …] */
  function save(changes) {
    const apply = obj => {
      for (const [key, value] of changes) {
        const parts = key.split(".");
        let o = obj;
        for (const p of parts.slice(0, -1)) o = o[p] = o[p] || {};
        o[parts.at(-1)] = value;
      }
    };
    apply(config);
    try {
      const file = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
      apply(file);
      fs.writeFileSync(CONFIG, JSON.stringify(file, null, 2));
      return true;
    } catch (e) {
      console.warn("config.json konnte nicht gespeichert werden:", e.message);
      return false;
    }
  }

  return { tiers, atLeast, save, isId };
};
