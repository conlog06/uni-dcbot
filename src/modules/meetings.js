// Lerntermine über das Panel (channels.meetingsPanel) oder /termine hinzufuegen|liste|absagen|delete. Unter jedem Termin gibt es „Teilnehmen“.
// Die Termine stehen in channels.meetings und verschwinden dort von selbst, sobald sie vorbei sind.
// 5 Minuten vorher entsteht automatisch ein Lernraum, den nur die Teilnehmer sehen, und alle werden erwähnt.
// Wer danach noch teilnimmt, bekommt den Raum auch zu sehen.
"use strict";
const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");

const MIN = 60e3, BEFORE = 5 * MIN;
const WAIT = 30 * MIN; // so lange nach Beginn bleibt ein leerer Raum stehen
const LATE = 15 * MIN; // war der Bot aus: bis dahin wird der Raum noch nachgeholt
const GONE = 30 * MIN; // abgesagte Termine bleiben so lange sichtbar
const MAX_OPEN = 5;    // offene Termine pro Person

module.exports = ctx => {
  const { client, config, store, util, errors } = ctx;
  const ranks = require("../ranks")(config);
  const data = store.get("meetings", { next: 1, items: {} }); // panel: { channel, message }, items: Nr. → { topic, info, at, host, users, channel, message, status, room, pings, cancelledAt }
  const save = () => store.set("meetings", data);
  const open = () => Object.entries(data.items).filter(([, t]) => t.status === "open").sort((a, b) => a[1].at - b[1].at);
  const live = t => t.status === "open" || t.status === "room"; // geplant oder läuft gerade
  const unix = t => Math.floor(t.at / 1000);

  const commands = [
    new SlashCommandBuilder().setName("termine").setDescription("Lerntermine: zusammen verabreden").setDMPermission(false)
      .addSubcommand(s => s.setName("hinzufuegen").setDescription("Neuen Lerntermin anlegen")
        .addStringOption(o => o.setName("thema").setDescription("z. B. Datenbanken").setRequired(true).setMaxLength(60).setAutocomplete(true))
        .addStringOption(o => o.setName("datum").setDescription("heute, morgen oder TT.MM.").setRequired(true).setMaxLength(12))
        .addStringOption(o => o.setName("uhrzeit").setDescription("z. B. 18:30").setRequired(true).setMaxLength(6))
        .addStringOption(o => o.setName("info").setDescription("z. B. Normalformen und SQL üben").setMaxLength(300)))
      .addSubcommand(s => s.setName("liste").setDescription("Alle anstehenden Lerntermine"))
      .addSubcommand(s => s.setName("absagen").setDescription("Eigenen Termin absagen")
        .addIntegerOption(o => o.setName("nummer").setDescription("Welcher Termin?").setRequired(true).setMinValue(1).setAutocomplete(true)))
      .addSubcommand(s => s.setName("delete").setDescription("Termin sofort löschen, auch einen laufenden (nur Admins/Mods)")
        .addIntegerOption(o => o.setName("nummer").setDescription("Welcher Termin?").setRequired(true).setMinValue(1).setAutocomplete(true)))
  ];

  function card(no, t) {
    const state = { room: `\n🔊 **Der Lernraum ist offen:** <#${t.room}>\n> Nur Teilnehmer sehen ihn. Klick auf **Noch teilnehmen**, wenn du dazukommen willst.`, cancelled: "\n❌ **Abgesagt**" }[t.status] || "";
    const e = util.embed(`📆 ${t.topic}`.slice(0, 250), [
      `🕒 <t:${unix(t)}:F> (<t:${unix(t)}:R>)`, t.info ? `📝 ${util.clean(t.info)}` : "", `👤 Von <@${t.host}>`, "",
      `**Dabei (${t.users.length}):** ${t.users.slice(0, 80).map(u => `<@${u}>`).join(" ") || "noch niemand"}`, state,
      t.status === "open" ? `\n> Der Lernraum öffnet sich 5 Minuten vorher von selbst. Nur Teilnehmer sehen ihn. · Nr. ${no}` : ""].filter((x, n) => x || n === 3).join("\n"));
    if (t.status === "cancelled") e.setColor(0x777777);
    return { embeds: [e], allowedMentions: { parse: [] }, components: t.status === "cancelled" ? [] : [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`termin:join:${no}`).setLabel(t.status === "room" ? "Noch teilnehmen" : "Teilnehmen / Austragen").setEmoji("🙋").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`termin:cancel:${no}`).setLabel("Absagen").setStyle(ButtonStyle.Secondary))] };
  }

  /** Termin-Kanal; vor dem nächsten /setup gibt es ihn noch nicht, dann der Uni-Chat */
  const home = async () => await util.channel(client, config.channels.meetings) || util.channel(client, config.channels.chat);

  async function refresh(no, t) {
    const ch = await util.channel(client, t.channel), msg = ch && await ch.messages.fetch(t.message).catch(() => null);
    if (msg) await msg.edit(card(no, t)).catch(() => {});
    return msg;
  }

  /** Teilnehmer im Kanal des Termins erwähnen (gibt es ihn nicht mehr: im aktuellen Termin-Kanal) */
  async function tell(t, text, users = t.users) {
    if (!users.length) return;
    const ch = await util.channel(client, t.channel) || await home(), some = users.slice(0, 80);
    if (!ch) return;
    const msg = await ch.send({ content: `${text}\n${some.map(u => `<@${u}>`).join(" ")}`, allowedMentions: { users: some } });
    (t.pings = t.pings || []).push([ch.id, msg.id]); save(); // wird mit dem Termin gelöscht
  }

  // ---------------------------------------------------------------- Panel

  const panel = () => ({ embeds: [util.embed("📆 Zusammen lernen", [
    "Klick auf **Termin erstellen** und trag Thema, Datum und Uhrzeit ein. Andere sagen dann mit **Teilnehmen** zu.", "",
    "> 5 Minuten vorher öffnet sich automatisch ein Lernraum. Nur Teilnehmer sehen ihn und werden erwähnt."].join("\n")).setTimestamp(null)],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("termine:new").setLabel("Termin erstellen").setEmoji("➕").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("termine:list").setLabel("Alle Termine").setEmoji("📋").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("termine:mine").setLabel("Meine Termine").setEmoji("🙋").setStyle(ButtonStyle.Secondary))] });

  /** Panel posten bzw. aktualisieren. Vor dem nächsten /setup gibt es seinen Kanal noch nicht */
  async function showPanel() {
    const ch = await util.channel(client, config.channels.meetingsPanel);
    if (!ch) return;
    const was = data.panel, from = was && await util.channel(client, was.channel), old = from && await from.messages.fetch(was.message).catch(() => null);
    if (old && was.channel === ch.id) return void await old.edit(panel());
    data.panel = { channel: ch.id, message: (await ch.send(panel())).id }; save();
    if (old) await old.delete().catch(() => {}); // stand früher bei den Terminen
  }

  // ---------------------------------------------------------------- Zeitplan

  /** Termin samt Erwähnungen aus dem Kanal löschen. Ist Discord gerade nicht erreichbar, klappt es beim nächsten Durchlauf */
  async function remove(no, t) {
    for (const [channel, id] of [[t.channel, t.message], ...t.pings || []]) {
      const ch = await util.channel(client, channel);
      const error = ch && await ch.messages.delete(id).then(() => null, e => e);
      if (error && error.code !== 10008) return errors.log("Lerntermin löschen", error); // 10008 = schon weg
    }
    delete data.items[no]; save();
  }

  /** Wer nicht mehr auf dem Server ist oder abgelehnt wurde, bekommt weder Erwähnung noch Zutritt */
  async function present(t) {
    const guild = await client.guilds.fetch(config.guildId), list = [];
    for (const id of t.users) {
      const m = await guild.members.fetch(id).catch(e => { if (e.code === 10007 || e.code === 10013) return null; throw e; });
      if (m && (ctx.modules.access.isStudent(m) || await ranks.atLeast(m, "mod"))) list.push(id);
    }
    return list;
  }

  let busy = false;
  async function tick(now = Date.now()) {
    if (busy) return;
    busy = true;
    try {
      for (const [no, t] of Object.entries(data.items)) {
        if (t.status === "open") {
          if (now < t.at - BEFORE) continue;
          t.users = await present(t);
          if (!t.users.length || now > t.at + LATE) { await remove(no, t); continue; } // niemand dabei oder Bot war zu lange aus
          const owner = t.users.includes(t.host) ? t.host : t.users[0];
          const room = await ctx.modules.tempvoice.openRoom(t.topic, owner, t.at + WAIT, t.users.slice(0, 80));
          if (!room) continue; // Fehler steht im Log, nächster Versuch beim nächsten Durchlauf
          t.status = "room"; t.room = room.id; save();
          await tell(t, `🔊 **${util.clean(t.topic)}** ${now < t.at ? `startet <t:${unix(t)}:R>` : "geht los"}! Euer Lernraum: ${room}`).catch(e => errors.log("Lerntermin", e));
          await refresh(no, t);
        } else if (t.status === "room") {
          if (now > t.at + WAIT && !store.get("tempVoice", {})[t.room]) await remove(no, t); // Raum ist weg → vorbei
        } else if (t.status !== "cancelled" || now >= (t.cancelledAt || 0) + GONE) await remove(no, t);
      }
    } finally { busy = false; }
  }

  // ---------------------------------------------------------------- Bedienung

  const mayCancel = async (i, t) => t.host === i.user.id || await ranks.atLeast(i.member, "mod");

  async function cancel(no, t, by) {
    t.status = "cancelled"; t.cancelledAt = Date.now(); save();
    await refresh(no, t);
    await tell(t, `❌ **${util.clean(t.topic)}** (<t:${unix(t)}:f>) wurde abgesagt.`, t.users.filter(u => u !== by)).catch(e => errors.log("Lerntermin", e));
    if (t.room) await ctx.modules.tempvoice.release(t.room); // leerer Raum geht sofort zu, sonst wenn der Letzte geht
  }

  /** „heute“, „morgen“ oder Datum + Uhrzeit → Zeitpunkt oder null */
  function when(date, time) {
    const add = { heute: 0, morgen: 1, "übermorgen": 2 }[date.trim().toLowerCase()];
    if (add !== undefined) {
      const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date()).split("-").map(Number);
      const day = new Date(Date.UTC(y, m - 1, d + add));
      date = `${day.getUTCDate()}.${day.getUTCMonth() + 1}.${day.getUTCFullYear()}`;
    }
    const t = time.trim().replace(/\s*uhr$/i, "");
    return ctx.modules.uni.parseDate(date, /^\d{1,2}$/.test(t) ? `${t}:00` : t);
  }

  const short = t => new Date(t.at).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  /** Laufende und anstehende Termine; mit user nur die, bei denen er dabei ist oder die er erstellt hat */
  function overview(i, user) {
    const list = Object.entries(data.items).filter(([, t]) => live(t)).sort((a, b) => a[1].at - b[1].at).filter(([, t]) => !user || t.host === user || t.users.includes(user));
    // Eigene Termine absagen, aus fremden austragen – auch wenn sie schon laufen
    const menu = user && list.length ? [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("termine:cancel").setPlaceholder("❌ Absagen oder austragen …")
      .addOptions(list.slice(0, 25).map(([no, t]) => ({ label: `${t.topic} – ${short(t)}`.slice(0, 100), value: no, emoji: t.host === user ? "❌" : "🚪",
        description: t.host === user ? "Für alle absagen" : "Nur dich austragen" }))))] : [];
    return { flags: 64, components: menu, embeds: [util.embed(user ? "🙋 Deine Termine" : "📆 Lerntermine", list.length ? list.map(([no, t]) =>
      `**${util.clean(t.topic)}** – <t:${unix(t)}:F>${t.status === "room" ? (t.users.includes(i.user.id) ? `\n🔊 **Läuft:** <#${t.room}>` : "\n🔊 **Läuft** – im Termin auf **Noch teilnehmen** klicken") : ""}\n\`Nr. ${no}\` · ${t.users.length} dabei · https://discord.com/channels/${i.guildId}/${t.channel}/${t.message}`).join("\n\n").slice(0, 3900)
      : user ? "Du bist bei keinem Termin dabei." : "Noch nichts geplant.")] };
  }

  /** Private Antwort nach einer Minute wieder wegnehmen, damit sie sich unter dem Panel nicht stapeln */
  function fade(i) {
    setTimeout(() => i.deleteReply().catch(() => {}), MIN).unref();
    return true;
  }

  /** Termin prüfen und posten (aus dem Formular oder /termine hinzufuegen) */
  async function add(i, { topic, date, time, info }) {
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    topic = topic.trim();
    if (!topic) return reply("❌ Das Thema fehlt.");
    const at = when(date, time);
    if (at === null) return reply("❌ Datum wie `heute`, `morgen` oder `05.01.`, Uhrzeit wie `18:30`.");
    if (at <= Date.now()) return reply("❌ Der Zeitpunkt ist schon vorbei.");
    if (at - Date.now() > 180 * 86400e3) return reply("❌ Höchstens 6 Monate im Voraus.");
    if (open().filter(([, t]) => t.host === i.user.id).length >= MAX_OPEN) return reply(`❌ Du hast schon ${MAX_OPEN} offene Termine.`);
    const done = await util.later(i);
    const ch = await home();
    if (!ch) return done("❌ Der Kanal für Lerntermine fehlt – ein Admin muss `/setup` ausführen.");
    const no = data.next++, t = { topic: topic, info: info?.trim() || null, at, host: i.user.id, users: [i.user.id], channel: ch.id, status: "open" };
    t.message = (await ch.send(card(no, t))).id;
    data.items[no] = t; save();
    return done(`✅ Termin steht: <t:${unix(t)}:F> in ${ch}. Der Lernraum öffnet sich 5 Minuten vorher.`);
  }

  async function handle(i) {
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    if (i.isAutocomplete?.()) {
      const typed = String(i.options.getFocused()).toLowerCase(), del = i.options.getSubcommand() === "delete", mod = await ranks.atLeast(i.member, "mod");
      const list = Object.entries(data.items).filter(([no, t]) => (del ? mod : live(t) && (mod || t.host === i.user.id)) && `${no} ${t.topic}`.toLowerCase().includes(typed)).sort((a, b) => a[1].at - b[1].at);
      await i.respond(list.slice(0, 25).map(([no, t]) => ({ name: `Nr. ${no}: ${t.topic} – ${short(t)}`.slice(0, 100), value: Number(no) })));
      return true;
    }
    if (i.isButton() && i.customId.startsWith("termin:")) {
      const [, what, no] = i.customId.split(":"), t = data.items[no];
      if (!t || !live(t)) return reply("Dieser Termin ist nicht mehr offen.");
      if (!ctx.modules.access.isStudent(i.member) && !await ranks.atLeast(i.member, "mod")) return reply("❌ Akzeptier zuerst die Regeln.");
      if (what === "cancel") {
        if (!await mayCancel(i, t)) return reply("❌ Absagen kann nur, wer den Termin erstellt hat, oder das Team.");
        const done = await util.later(i);
        await cancel(no, t, i.user.id);
        return done("❌ Termin abgesagt.");
      }
      if (t.status === "room") {
        const done = await util.later(i);
        if (!await ctx.modules.tempvoice.admit(t.room, i.user.id)) return done("Der Lernraum ist schon wieder zu.");
        if (!t.users.includes(i.user.id)) { t.users.push(i.user.id); save(); await refresh(no, t); }
        return done(`🔊 Du bist dabei: <#${t.room}>`);
      }
      const n = t.users.indexOf(i.user.id);
      if (n >= 0) t.users.splice(n, 1); else t.users.push(i.user.id);
      save();
      await i.update(card(no, t));
      return true;
    }
    if (((i.isButton() || i.isStringSelectMenu()) && i.customId.startsWith("termine:")) || (i.isModalSubmit() && i.customId === "termine:form")) {
      if (!ctx.modules.access.isStudent(i.member) && !await ranks.atLeast(i.member, "mod")) return reply("❌ Akzeptier zuerst die Regeln.");
      if (i.isModalSubmit()) { const get = k => i.fields.getTextInputValue(k) || ""; return add(i, { topic: get("thema"), date: get("datum"), time: get("uhrzeit"), info: get("info") }).then(() => fade(i)); }
      if (i.customId === "termine:cancel") {
        const no = i.values[0], t = data.items[no];
        await i.deferUpdate();
        const done = content => i.editReply({ content, embeds: [], components: [], allowedMentions: { parse: [] } });
        if (!t || !live(t)) return done("Dieser Termin ist nicht mehr offen.");
        if (t.host === i.user.id) { await cancel(no, t, i.user.id); return done(`❌ **${util.clean(t.topic)}** ist abgesagt.`); }
        t.users = t.users.filter(u => u !== i.user.id); save();
        if (t.room) await ctx.modules.tempvoice.revoke(t.room, i.user.id);
        await refresh(no, t);
        return done(`🚪 Du bist bei **${util.clean(t.topic)}** nicht mehr dabei.`);
      }
      if (i.customId === "termine:list") { await i.reply(overview(i)); return fade(i); }
      if (i.customId === "termine:mine") { await i.reply(overview(i, i.user.id)); return fade(i); }
      const field = (id, label, hint, max, required = true, style = TextInputStyle.Short) => new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(hint).setStyle(style).setMaxLength(max).setRequired(required));
      await i.showModal(new ModalBuilder().setCustomId("termine:form").setTitle("Lerntermin erstellen").addComponents(
        field("thema", "Thema", "z. B. Datenbanken", 60), field("datum", "Datum", "heute, morgen oder 05.01.", 12), field("uhrzeit", "Uhrzeit", "z. B. 18:30", 6),
        field("info", "Was wollt ihr machen? (optional)", "z. B. Joins und Normalformen üben", 300, false, TextInputStyle.Paragraph)));
      return true;
    }
    if (!i.isChatInputCommand() || i.commandName !== "termine") return false;
    const sub = i.options.getSubcommand();
    if (sub === "liste") return i.reply(overview(i));
    if (sub === "delete") {
      if (!await ranks.atLeast(i.member, "mod")) return reply("❌ Nur Admins und Moderatoren. Eigene Termine: `/termine absagen`.");
      const no = i.options.getInteger("nummer"), t = data.items[no];
      if (!t) return reply("❌ Diese Nummer gibt es nicht. `/termine liste` zeigt alle.");
      const done = await util.later(i);
      t.status = "deleted"; save(); // klappt das Löschen gerade nicht, holt tick() es nach
      await remove(no, t);
      if (t.room) await ctx.modules.tempvoice.release(t.room);
      const log = await util.channel(client, config.channels.modLog);
      if (log) await log.send({ embeds: [util.embed("🗑️ Lerntermin gelöscht", `${i.user} hat **${util.clean(t.topic)}** (<t:${unix(t)}:f>, von <@${t.host}>) gelöscht.`)], allowedMentions: { parse: [] } }).catch(() => {});
      return done(`🗑️ **${util.clean(t.topic)}** ist gelöscht.`);
    }
    if (sub === "absagen") {
      const no = i.options.getInteger("nummer"), t = data.items[no];
      if (!t || !live(t)) return reply("❌ Diese Nummer gibt es nicht. `/termine liste` zeigt alle.");
      if (!await mayCancel(i, t)) return reply("❌ Absagen kann nur, wer den Termin erstellt hat, oder das Team.");
      const done = await util.later(i);
      await cancel(no, t, i.user.id);
      return done("❌ Termin abgesagt.");
    }
    return add(i, { topic: i.options.getString("thema"), date: i.options.getString("datum"), time: i.options.getString("uhrzeit"), info: i.options.getString("info") });
  }

  /** Offene Termine in den Termin-Kanal holen, falls sie woanders stehen oder ihr Kanal gelöscht wird (bei /setup) */
  async function repost() {
    const ch = await util.channel(client, config.channels.meetings);
    if (!ch) return;
    for (const [no, t] of open()) {
      if (t.channel === ch.id) continue;
      const old = await util.channel(client, t.channel), msg = old && await old.messages.fetch(t.message).catch(() => null);
      t.message = (await ch.send(card(no, t))).id; t.channel = ch.id; save();
      if (msg) await msg.delete().catch(() => {});
    }
    await showPanel();
  }

  return { commands, handle, tick, when, repost, ready() { const run = () => tick().catch(e => errors.log("Lerntermine", e)); run(); setInterval(run, 15e3); showPanel().catch(e => errors.log("Termin-Panel", e)); } };
};
