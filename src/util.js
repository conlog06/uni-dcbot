"use strict";
const { EmbedBuilder, PermissionFlagsBits } = require("discord.js");

module.exports = config => {
  const color = parseInt(String(config.brand.color || "#3B82F6").replace("#", ""), 16);

  function embed(title, description) {
    const e = new EmbedBuilder().setColor(color).setTimestamp();
    if (title) e.setTitle(title);
    if (description) e.setDescription(description);
    e.setFooter({ text: config.brand.name, iconURL: config.brand.logo || undefined });
    return e;
  }

  function hasRole(member, ids) {
    if (!member) return false;
    if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
    return (ids || []).some(id => id && member.roles?.cache?.has(id));
  }

  /** Kanal sicher holen (falsche/fehlende ID → null) */
  async function channel(client, id) {
    if (!id || !/^\d+$/.test(id)) return null;
    try { return await client.channels.fetch(id); } catch { return null; }
  }

  /** Discord sofort Bescheid geben (sonst nach 3 Sekunden „Unknown interaction“). Gibt die Funktion für die eigentliche, private Antwort zurück. */
  async function later(i) {
    await i.deferReply({ flags: 64 });
    return content => i.editReply({ content, allowedMentions: { parse: [] } });
  }

  /** Markdown entschärfen */
  function clean(s) {
    return String(s ?? "").replace(/([*_`~|>])/g, "\\$1");
  }

  function duration(until) {
    if (until < 0) return "permanent";
    const ms = until - Date.now();
    if (ms <= 0) return "abgelaufen";
    const d = Math.floor(ms / 86400e3), h = Math.floor(ms % 86400e3 / 3600e3), m = Math.floor(ms % 3600e3 / 60e3);
    return d > 0 ? `${d} T ${h} Std` : h > 0 ? `${h} Std ${m} Min` : `${m} Min`;
  }

  // Alle Mitglieder – nur einmal komplett laden (Discord erlaubt das nur selten), danach Cache.
  // Der Cache bleibt durch den „Server Members Intent“ aktuell.
  const loaded = new Map(); // guildId → Promise
  async function members(guild) {
    if (!loaded.has(guild.id)) {
      const p = (async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try { await guild.members.fetch(); return true; } catch (e) {
            const wait = /rate limit/i.test(e.message) ? (parseFloat((e.message.match(/([\d.]+) seconds/) || [])[1]) || 30) * 1000 + 1000 : 5000;
            await new Promise(r => setTimeout(r, wait));
          }
        }
        loaded.delete(guild.id);
        return false;
      })();
      loaded.set(guild.id, p);
    }
    await loaded.get(guild.id);
    return guild.members.cache;
  }

  return {
    quiet: new Set(), // Nachrichten-IDs, deren Löschen nicht ins Mod-Log soll
    color, later, embed, channel, clean, duration, members,
    isStaff: member => hasRole(member, config.roles.staff)
  };
};
