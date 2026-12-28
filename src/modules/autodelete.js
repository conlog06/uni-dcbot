// Nachrichten nach einer festen Zeit automatisch löschen: /autodelete an|aus|liste (nur Admins), je Kanal einstellbar.
// Es bleiben immer: angepinnte Nachrichten, laufende Lern-Timer und laufende Umfragen.
// Ohne „auch_alte“ zählen nur Nachrichten, die nach dem Einschalten geschrieben wurden.
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, SnowflakeUtil } = require("discord.js");

const MINUTE = 60e3, DAY = 86400e3, MAX = 30 * DAY;
const BULK = 14 * DAY - 10 * MINUTE; // ältere Nachrichten löscht Discord nur einzeln
const OWN = ["rules", "exams", "meetings", "meetingsPanel", "approvals"]; // diese Kanäle räumt der Bot selbst auf bzw. braucht sie

module.exports = ({ client, config, store, util, errors }) => {
  const rules = store.get("autodelete", {}); // Kanal → { ms, from }
  const save = () => store.set("autodelete", rules);

  const where = o => o.setName("kanal").setDescription("Welcher Kanal? (leer = dieser hier)").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice);
  const commands = [
    new SlashCommandBuilder().setName("autodelete").setDescription("Nachrichten nach einer Zeit automatisch löschen (nur Admins)")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
      .addSubcommand(s => s.setName("an").setDescription("Einschalten oder Zeit ändern")
        .addStringOption(o => o.setName("zeit").setDescription("Nach dieser Zeit löschen, z. B. 30m, 2h, 7d").setRequired(true).setMaxLength(10))
        .addChannelOption(where)
        .addBooleanOption(o => o.setName("auch_alte").setDescription("Auch Nachrichten löschen, die schon da sind? Endgültig! (Standard: nein)")))
      .addSubcommand(s => s.setName("aus").setDescription("Ausschalten").addChannelOption(where))
      .addSubcommand(s => s.setName("liste").setDescription("Wo ist es eingeschaltet?"))
  ];

  function parse(s) {
    const m = /^(\d{1,5})\s*(m|min|h|std|d|t|tage?)$/i.exec(s.trim());
    return m ? m[1] * { m: MINUTE, h: 3600e3, s: 3600e3, d: DAY, t: DAY }[m[2][0].toLowerCase()] : null;
  }
  const text = ms => {
    const [n, one, many] = ms % DAY === 0 ? [ms / DAY, "Tag", "Tagen"] : ms % 3600e3 === 0 ? [ms / 3600e3, "Stunde", "Stunden"] : [ms / MINUTE, "Minute", "Minuten"];
    return `${n} ${n === 1 ? one : many}`;
  };

  /** Laufende Timer und Umfragen nicht wegräumen */
  function running() {
    const polls = store.get("polls", {});
    return new Set([...Object.keys(store.get("studyTimers", {})), ...Object.keys(polls).filter(id => !polls[id].ended)]);
  }

  async function clean(id, rule, now) {
    let ch;
    try { ch = await client.channels.fetch(id); } catch (e) {
      if (e.code === 10003) { delete rules[id]; save(); return; } // Kanal gibt es nicht mehr
      throw e;
    }
    const keep = running();
    let before = String(SnowflakeUtil.generate({ timestamp: now - rule.ms }));
    for (let page = 0; page < 5; page++) {
      const list = [...(await ch.messages.fetch({ limit: 100, before, cache: false })).values()];
      const old = list.filter(m => m.createdTimestamp >= rule.from && m.createdTimestamp <= now - rule.ms && !m.pinned && !keep.has(m.id));
      for (const m of old) util.quiet.add(m.id); // nicht als „Nachricht gelöscht“ ins Mod-Log
      const fresh = old.filter(m => now - m.createdTimestamp < BULK);
      if (fresh.length) await ch.bulkDelete(fresh.map(m => m.id));
      for (const m of old) if (!fresh.includes(m)) await ch.messages.delete(m.id).catch(e => { if (e.code !== 10008) throw e; });
      if (list.length < 100 || list.at(-1).createdTimestamp < rule.from) break;
      before = list.at(-1).id;
    }
  }

  let busy = false;
  async function tick(now = Date.now()) {
    if (busy) return;
    busy = true;
    try {
      for (const [id, rule] of Object.entries(rules)) await clean(id, rule, now).catch(e => errors.log("Autodelete", e));
    } finally { busy = false; }
  }

  async function handle(i) {
    if (!i.isChatInputCommand() || i.commandName !== "autodelete") return false;
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    if (!i.memberPermissions?.has(P.Administrator)) return reply("❌ Nur Admins.");
    const sub = i.options.getSubcommand();
    if (sub === "liste") {
      const list = Object.entries(rules);
      return i.reply({ flags: 64, embeds: [util.embed("🧹 Autodelete", list.length ? list.map(([id, r]) => `<#${id}> – nach **${text(r.ms)}**`).join("\n") : "Nirgends eingeschaltet. Los geht's mit `/autodelete an`.")] });
    }
    const id = i.options.getChannel("kanal")?.id || i.channelId;
    if (sub === "aus") {
      if (!rules[id]) return reply(`In <#${id}> ist Autodelete nicht an.`);
      delete rules[id]; save();
      return reply(`✅ In <#${id}> wird nichts mehr automatisch gelöscht.`);
    }
    if (i.channel?.isThread?.() && !i.options.getChannel("kanal")) return reply("❌ In Threads geht das nicht. Gib einen Kanal an.");
    if (OWN.some(k => config.channels[k] === id)) return reply(`❌ <#${id}> verwaltet der Bot selbst, dort würden Regeln, Termine oder Anfragen verschwinden.`);
    const ms = parse(i.options.getString("zeit"));
    if (!ms || ms > MAX) return reply("❌ Zeit wie `30m`, `2h` oder `7d` (1 Minute bis 30 Tage).");
    const all = !!i.options.getBoolean("auch_alte");
    rules[id] = { ms, from: all ? 0 : rules[id]?.from ?? Date.now() }; save();
    await reply(`🧹 In <#${id}> lösche ich Nachrichten jetzt nach **${text(ms)}**${rules[id].from ? ". Was vor dem Einschalten geschrieben wurde, bleibt." : ", auch die alten."} Angepinntes bleibt immer.`);
    return true;
  }

  return { commands, handle, tick, ready() { const run = () => tick().catch(e => errors.log("Autodelete", e)); setInterval(run, MINUTE); run(); } };
};
