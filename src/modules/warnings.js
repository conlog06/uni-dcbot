// Discord-Verwarnungen mit Stufen + Mod-Notizen (ab Moderator).
// /dwarn @user grund · /dwarns @user · /dwarn-entfernen @user nummer · /notiz @user text · /notizen @user
// Stufen (Standard): 3 Verwarnungen → 1 h Timeout, 5 → Kick. Verwarnungen verfallen nach 90 Tagen.
// Einstellungen: "warnings": { "timeoutAt": 3, "timeoutHours": 1, "kickAt": 5, "expireDays": 90 }
"use strict";
const { SlashCommandBuilder } = require("discord.js");

module.exports = ({ client, config, store, util }) => {
  const ranks = require("../ranks")(config);
  const data = store.get("warnings", {}); // userId → { warns:[{reason,by,at}], notes:[{text,by,at}] }
  const cfg = () => ({ timeoutAt: 3, timeoutHours: 1, kickAt: 5, expireDays: 90, ...(config.warnings || {}) });
  const save = () => store.set("warnings", data);
  const entry = id => (data[id] = data[id] || { warns: [], notes: [] });
  const active = id => (data[id]?.warns || []).filter(w => Date.now() - w.at < cfg().expireDays * 86400e3);

  const user = (o, d = "Mitglied") => o.addUserOption(x => x.setName("mitglied").setDescription(d).setRequired(true));
  const commands = [
    user(new SlashCommandBuilder().setName("dwarn").setDescription("Discord-Verwarnung (ab Moderator)").setDMPermission(false))
      .addStringOption(o => o.setName("grund").setDescription("Grund").setRequired(true).setMaxLength(200)),
    user(new SlashCommandBuilder().setName("dwarns").setDescription("Verwarnungen & Notizen eines Mitglieds (ab Moderator)").setDMPermission(false)),
    user(new SlashCommandBuilder().setName("dwarn-entfernen").setDescription("Eine Verwarnung löschen (ab Moderator)").setDMPermission(false))
      .addIntegerOption(o => o.setName("nummer").setDescription("Nummer aus /dwarns").setRequired(true).setMinValue(1)),
    user(new SlashCommandBuilder().setName("notiz").setDescription("Interne Mod-Notiz anlegen (ab Moderator)").setDMPermission(false))
      .addStringOption(o => o.setName("text").setDescription("Notiz").setRequired(true).setMaxLength(500)),
    user(new SlashCommandBuilder().setName("notizen").setDescription("Mod-Notizen eines Mitglieds (ab Moderator)").setDMPermission(false))
  ];

  async function log(text) {
    const ch = await util.channel(client, config.channels.modLog);
    if (ch) await ch.send({ embeds: [util.embed("⚠️ Discord-Verwarnung", text)], allowedMentions: { parse: [] } }).catch(() => {});
  }

  function overview(target) {
    const e = entry(target.id), list = active(target.id), old = e.warns.length - list.length;
    return util.embed(`📋 ${target.displayName || target.username}`, [
      `**Verwarnungen (aktiv): ${list.length}**${old ? ` · ${old} verfallen` : ""}`,
      ...e.warns.map((w, n) => `\`${n + 1}.\` ${Date.now() - w.at >= cfg().expireDays * 86400e3 ? "~~" : ""}${util.clean(w.reason)} – <@${w.by}> <t:${Math.floor(w.at / 1000)}:d>${Date.now() - w.at >= cfg().expireDays * 86400e3 ? "~~" : ""}`),
      "", `**Notizen: ${e.notes.length}**`,
      ...e.notes.slice(-10).map(n => `• ${util.clean(n.text)} – <@${n.by}> <t:${Math.floor(n.at / 1000)}:d>`)
    ].join("\n").slice(0, 4000)).setThumbnail(target.displayAvatarURL?.() || null);
  }

  async function handle(i) {
    if (!i.isChatInputCommand() || !["dwarn", "dwarns", "dwarn-entfernen", "notiz", "notizen"].includes(i.commandName)) return false;
    if (!await ranks.atLeast(i.member, "mod")) return i.reply({ content: `❌ Erst ab Moderator.`, flags: 64 });
    const target = i.options.getMember("mitglied") || i.options.getUser("mitglied");
    if (!target) return i.reply({ content: "Mitglied nicht gefunden.", flags: 64 });
    const e = entry(target.id);

    if (i.commandName === "dwarns" || i.commandName === "notizen") return i.reply({ embeds: [overview(target)], flags: 64, allowedMentions: { parse: [] } });
    if (i.commandName === "notiz") {
      e.notes.push({ text: i.options.getString("text"), by: i.user.id, at: Date.now() });
      save();
      return i.reply({ content: `📝 Notiz zu ${target} gespeichert (nur für das Team sichtbar).`, flags: 64, allowedMentions: { parse: [] } });
    }
    if (i.commandName === "dwarn-entfernen") {
      const n = i.options.getInteger("nummer");
      if (!e.warns[n - 1]) return i.reply({ content: "Diese Nummer gibt es nicht.", flags: 64 });
      const [w] = e.warns.splice(n - 1, 1);
      save();
      await log(`🗑️ ${i.user} hat Verwarnung „${util.clean(w.reason)}“ von <@${target.id}> entfernt.`);
      return i.reply({ content: "🗑️ Entfernt.", flags: 64 });
    }
    // /dwarn
    if (target.user?.bot || target.bot) return i.reply({ content: "Bots verwarnen? 😄", flags: 64 });
    if (target.id === i.user.id) return i.reply({ content: "Dich selbst? 😄", flags: 64 });
    if (target.roles && await ranks.atLeast(target, "mod") && !await ranks.atLeast(i.member, "admin")) return i.reply({ content: "❌ Teammitglieder verwarnt nur Admin+.", flags: 64 });
    const reason = i.options.getString("grund");
    e.warns.push({ reason, by: i.user.id, at: Date.now() });
    save();
    const count = active(target.id).length, c = cfg();
    let action = "";
    if (target.moderatable !== undefined) {
      if (count >= c.kickAt && target.kickable) {
        await target.send(`Du wurdest von **${i.guild.name}** gekickt (${count} Verwarnungen). Letzter Grund: ${reason}`).catch(() => {});
        await target.kick(`${count} Verwarnungen`).catch(() => {});
        action = ` → **Kick** (${count}/${c.kickAt})`;
      } else if (count >= c.timeoutAt && target.moderatable) {
        await target.timeout(c.timeoutHours * 3600e3, `${count} Verwarnungen`).catch(() => {});
        action = ` → **${c.timeoutHours} h Timeout** (${count}/${c.timeoutAt})`;
      }
    }
    if (!action.includes("Kick")) await target.send?.(`⚠️ Du hast auf **${i.guild.name}** eine Verwarnung bekommen: **${reason}**\nAktive Verwarnungen: ${count}. Ab ${c.timeoutAt} gibt es einen Timeout, ab ${c.kickAt} einen Kick.`).catch(() => {});
    await log(`${i.user} → <@${target.id}>: **${util.clean(reason)}** · aktiv: ${count}${action}`);
    return i.reply({ content: `⚠️ ${target} verwarnt (${count} aktiv)${action}.`, flags: 64, allowedMentions: { parse: [] } });
  }

  return { commands, handle };
};
