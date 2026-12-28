// Lerntermine: /termine hinzufuegen|liste|absagen. Unter jedem Termin gibt es „Teilnehmen“.
// 5 Minuten vorher entsteht automatisch ein Lernraum und alle Teilnehmer werden erwähnt.
"use strict";
const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const MIN = 60e3, BEFORE = 5 * MIN;
const WAIT = 30 * MIN; // so lange nach Beginn bleibt ein leerer Raum stehen
const LATE = 15 * MIN; // war der Bot aus: bis dahin wird der Raum noch nachgeholt
const MAX_OPEN = 5;    // offene Termine pro Person

module.exports = ctx => {
  const { client, config, store, util, errors } = ctx;
  const ranks = require("../ranks")(config);
  const data = store.get("meetings", { next: 1, items: {} }); // Nr. → { topic, info, at, host, users, channel, message, status, room }
  const save = () => store.set("meetings", data);
  const open = () => Object.entries(data.items).filter(([, t]) => t.status === "open").sort((a, b) => a[1].at - b[1].at);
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
        .addIntegerOption(o => o.setName("nummer").setDescription("Nummer aus /termine liste").setRequired(true).setMinValue(1)))
  ];

  function card(no, t) {
    const state = { open: "", room: `\n🔊 **Der Lernraum ist offen:** <#${t.room}>`, done: "\n🏁 Vorbei", empty: "\nNiemand hat zugesagt, deshalb gab es keinen Raum.", cancelled: "\n❌ **Abgesagt**" }[t.status];
    const e = util.embed(`📆 ${t.topic}`.slice(0, 250), [
      `🕒 <t:${unix(t)}:F> (<t:${unix(t)}:R>)`, t.info ? `📝 ${util.clean(t.info)}` : "", `👤 Von <@${t.host}>`, "",
      `**Dabei (${t.users.length}):** ${t.users.slice(0, 80).map(u => `<@${u}>`).join(" ") || "noch niemand"}`, state,
      t.status === "open" ? `\n> Der Lernraum öffnet sich 5 Minuten vorher von selbst. · Nr. ${no}` : ""].filter((x, n) => x || n === 3).join("\n"));
    if (["done", "empty", "cancelled"].includes(t.status)) e.setColor(0x777777);
    return { embeds: [e], allowedMentions: { parse: [] }, components: t.status !== "open" ? [] : [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`termin:join:${no}`).setLabel("Teilnehmen / Austragen").setEmoji("🙋").setStyle(ButtonStyle.Success),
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
    if (ch) await ch.send({ content: `${text}\n${some.map(u => `<@${u}>`).join(" ")}`, allowedMentions: { users: some } });
  }

  // ---------------------------------------------------------------- Zeitplan

  let busy = false;
  async function tick(now = Date.now()) {
    if (busy) return;
    busy = true;
    try {
      for (const [no, t] of Object.entries(data.items)) {
        if (t.status === "open" && now >= t.at - BEFORE) {
          if (!t.users.length || now > t.at + LATE) t.status = t.users.length ? "done" : "empty";
          else {
            const owner = t.users.includes(t.host) ? t.host : t.users[0];
            const room = await ctx.modules.tempvoice.openRoom(t.topic, owner, t.at + WAIT);
            if (!room) continue; // Fehler steht im Log, nächster Versuch beim nächsten Durchlauf
            t.status = "room"; t.room = room.id;
            save();
            await tell(t, `🔊 **${util.clean(t.topic)}** ${now < t.at ? `startet <t:${unix(t)}:R>` : "geht los"}! Euer Lernraum: ${room}`).catch(e => errors.log("Lerntermin", e));
          }
          save();
          await refresh(no, t);
        } else if (t.status === "room" && now > t.at + WAIT && !store.get("tempVoice", {})[t.room]) {
          t.status = "done"; save(); // Raum ist wieder weg
          await refresh(no, t);
        }
        if (t.status !== "open" && now - t.at > 7 * 86400e3) { delete data.items[no]; save(); }
      }
    } finally { busy = false; }
  }

  // ---------------------------------------------------------------- Bedienung

  const mayCancel = async (i, t) => t.host === i.user.id || await ranks.atLeast(i.member, "mod");

  async function cancel(no, t, by) {
    t.status = "cancelled"; save();
    await refresh(no, t);
    await tell(t, `❌ **${util.clean(t.topic)}** (<t:${unix(t)}:f>) wurde abgesagt.`, t.users.filter(u => u !== by)).catch(e => errors.log("Lerntermin", e));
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

  async function handle(i) {
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    if (i.isButton() && i.customId.startsWith("termin:")) {
      const [, what, no] = i.customId.split(":"), t = data.items[no];
      if (!t || t.status !== "open") return reply("Dieser Termin ist nicht mehr offen.");
      if (!ctx.modules.access.isStudent(i.member) && !await ranks.atLeast(i.member, "mod")) return reply("❌ Akzeptier zuerst die Regeln.");
      if (what === "cancel") {
        if (!await mayCancel(i, t)) return reply("❌ Absagen kann nur, wer den Termin erstellt hat, oder das Team.");
        const done = await util.later(i);
        await cancel(no, t, i.user.id);
        return done("❌ Termin abgesagt.");
      }
      const n = t.users.indexOf(i.user.id);
      if (n >= 0) t.users.splice(n, 1); else t.users.push(i.user.id);
      save();
      await i.update(card(no, t));
      return true;
    }
    if (!i.isChatInputCommand() || i.commandName !== "termine") return false;
    const sub = i.options.getSubcommand();
    if (sub === "liste") {
      const list = open();
      return i.reply({ flags: 64, embeds: [util.embed("📆 Lerntermine", list.length ? list.map(([no, t]) =>
        `**${util.clean(t.topic)}** – <t:${unix(t)}:F>\n\`Nr. ${no}\` · ${t.users.length} dabei · https://discord.com/channels/${i.guildId}/${t.channel}/${t.message}`).join("\n\n").slice(0, 3900)
        : "Noch nichts geplant. Leg los mit `/termine hinzufuegen`!")] });
    }
    if (sub === "absagen") {
      const no = i.options.getInteger("nummer"), t = data.items[no];
      if (!t || t.status !== "open") return reply("❌ Diese Nummer gibt es nicht. `/termine liste` zeigt alle.");
      if (!await mayCancel(i, t)) return reply("❌ Absagen kann nur, wer den Termin erstellt hat, oder das Team.");
      const done = await util.later(i);
      await cancel(no, t, i.user.id);
      return done("❌ Termin abgesagt.");
    }
    const at = when(i.options.getString("datum"), i.options.getString("uhrzeit"));
    if (at === null) return reply("❌ Datum wie `heute`, `morgen` oder `05.01.`, Uhrzeit wie `18:30`.");
    if (at <= Date.now()) return reply("❌ Der Zeitpunkt ist schon vorbei.");
    if (at - Date.now() > 180 * 86400e3) return reply("❌ Höchstens 6 Monate im Voraus.");
    if (open().filter(([, t]) => t.host === i.user.id).length >= MAX_OPEN) return reply(`❌ Du hast schon ${MAX_OPEN} offene Termine.`);
    const done = await util.later(i);
    const ch = await home();
    if (!ch) return done("❌ Der Kanal für Lerntermine fehlt – ein Admin muss `/setup` ausführen.");
    const no = data.next++, t = { topic: i.options.getString("thema").trim(), info: i.options.getString("info")?.trim() || null, at, host: i.user.id, users: [i.user.id], channel: ch.id, status: "open" };
    t.message = (await ch.send(card(no, t))).id;
    data.items[no] = t; save();
    return done(`✅ Termin steht: <t:${unix(t)}:F> in ${ch}. Der Lernraum öffnet sich 5 Minuten vorher.`);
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
  }

  return { commands, handle, tick, when, repost, ready() { const run = () => tick().catch(e => errors.log("Lerntermine", e)); run(); setInterval(run, 15e3); } };
};
