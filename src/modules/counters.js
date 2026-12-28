// Live-Anzeige in Kanalnamen: 👥 Mitglieder · 📅 nächste Klausur. /setup legt die gesperrten Sprachkanäle an.
// Discord erlaubt nur 2 Umbenennungen pro 10 Minuten und Kanal – deshalb wird alle 10 Minuten aktualisiert.
"use strict";

module.exports = ctx => {
  const { client, config } = ctx;
  const names = {
    members: g => `👥 Mitglieder: ${g.memberCount}`,
    exam: () => {
      const e = ctx.modules.uni.next();
      return e ? `📅 ${e.days === 0 ? "Heute" : e.days === 1 ? "Morgen" : `In ${e.days} Tagen`}: ${e.name.slice(0, 60)}` : "📅 Keine Klausur geplant"; // Tage zuerst, lange Namen schneidet Discord ab
    }
  };

  async function update() {
    const ids = config.channels.counters || {};
    if (!Object.keys(ids).length) return;
    const guild = await client.guilds.fetch(config.guildId).catch(() => null);
    if (!guild) return;
    for (const [k, id] of Object.entries(ids)) {
      const ch = await guild.channels.fetch(id).catch(() => null);
      const name = names[k]?.(guild);
      if (ch && name && ch.name !== name) await ch.setName(name, "Live-Anzeige").catch(() => {});
    }
  }

  return { names, update, ready() { update(); setInterval(update, 10 * 60_000); } };
};
