// Klausurplan mit Erinnerungen und gemeinsamer Lern-Timer.
// /klausur import|eintragen|entfernen|liste · /lernen start|stopp|stand
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");

const examscan = require("../examscan");
const { MODULES } = require("../layout");

const REMIND = [14, 7, 3, 1, 0]; // Tage vor der Klausur
const DAY = 86400e3;

/** Uhrzeit in Deutschland als „UTC“-Zahl, damit man mit Kalendertagen rechnen kann */
const berlin = t => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(t).map(x => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
};
const daysUntil = (at, now = Date.now()) => Math.floor(berlin(at) / DAY) - Math.floor(berlin(now) / DAY);

/** „21.01.“ / „21.01.2027“ + „09:30“ → Zeitpunkt (deutsche Zeit) oder null */
function parseDate(date, time, now = Date.now()) {
  const d = /^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/.exec(date.trim()), t = time ? /^(\d{1,2})[:.](\d{2})$/.exec(time.trim()) : ["", 0, 0];
  if (!d || !t || t[1] > 23 || t[2] > 59) return null;
  const make = y => {
    const wall = Date.UTC(y, d[2] - 1, d[1], t[1], t[2]), check = new Date(wall);
    if (check.getUTCMonth() !== d[2] - 1 || check.getUTCDate() !== Number(d[1])) return null;
    let at = wall - 3600e3;
    at -= berlin(at) - wall; // Sommerzeit ausgleichen
    return at;
  };
  if (d[3]) return make(Number(d[3]));
  const year = new Date(berlin(now)).getUTCFullYear();
  const at = make(year);
  return at !== null && daysUntil(at, now) >= 0 ? at : make(year + 1);
}

const KINDS = { klausur: "📝", testat: "💻", abgabe: "📤", termin: "📌" };

module.exports = ctx => {
  const { client, config, store, util, stats, errors } = ctx;
  const ranks = require("../ranks")(config);
  const exams = store.get("exams", { next: 1, items: {}, message: null }); // no → { name, at, time, end, room, course, by, sent:[] }
  const timers = store.get("studyTimers", {});  // Nachrichten-ID → { channel, host, users, focus, pause, rounds, round, phase, until }
  const learned = store.get("studyMinutes", {}); // userId → { total, week, minutes }
  const save = () => { store.set("exams", exams); store.set("studyTimers", timers); store.set("studyMinutes", learned); };
  const allowed = m => m?.permissions?.has(P.Administrator) || m?.roles?.cache.has(config.roles.member);

  const commands = [
    new SlashCommandBuilder().setName("klausur").setDescription("Klausuren, Testate und Abgaben").setDMPermission(false)
      .addSubcommand(s => s.setName("import").setDescription("Termine aus einem Foto oder Screenshot vom Prüfungsplan übernehmen")
        .addStringOption(o => o.setName("fach").setDescription("z. B. Datenbanken").setRequired(true).setMaxLength(80).setAutocomplete(true))
        .addAttachmentOption(o => o.setName("bild").setDescription("Foto/Screenshot der Tabelle (leer = Text einfügen)"))
        .addStringOption(o => o.setName("studiengang").setDescription("Nur diese Zeilen, z. B. PWI").setMaxLength(10)))
      .addSubcommand(s => s.setName("eintragen").setDescription("Klausur oder Abgabe eintragen")
        .addStringOption(o => o.setName("name").setDescription("z. B. Datenbanken").setRequired(true).setMaxLength(80).setAutocomplete(true))
        .addStringOption(o => o.setName("datum").setDescription("TT.MM. oder TT.MM.JJJJ").setRequired(true))
        .addStringOption(o => o.setName("uhrzeit").setDescription("z. B. 09:30"))
        .addStringOption(o => o.setName("raum").setDescription("z. B. A 101").setMaxLength(60))
        .addStringOption(o => o.setName("art").setDescription("Standard: Klausur").addChoices({ name: "📝 Klausur", value: "klausur" }, { name: "💻 Testat", value: "testat" }, { name: "📤 Abgabe", value: "abgabe" }, { name: "📌 Termin", value: "termin" })))
      .addSubcommand(s => s.setName("entfernen").setDescription("Eintrag löschen").addIntegerOption(o => o.setName("nummer").setDescription("Nummer aus dem Klausurplan").setRequired(true)))
      .addSubcommand(s => s.setName("liste").setDescription("Alle anstehenden Klausuren")),
    new SlashCommandBuilder().setName("lernen").setDescription("Gemeinsam lernen mit Timer").setDMPermission(false)
      .addSubcommand(s => s.setName("start").setDescription("Lern-Timer starten (Standard: 4 × 25 Min., 5 Min. Pause)")
        .addIntegerOption(o => o.setName("fokus").setDescription("Lernzeit in Minuten").setMinValue(5).setMaxValue(120))
        .addIntegerOption(o => o.setName("pause").setDescription("Pause in Minuten").setMinValue(1).setMaxValue(60))
        .addIntegerOption(o => o.setName("runden").setDescription("Anzahl Runden").setMinValue(1).setMaxValue(12)))
      .addSubcommand(s => s.setName("stopp").setDescription("Laufenden Timer in diesem Kanal beenden"))
      .addSubcommand(s => s.setName("stand").setDescription("Wer hat diese Woche wie viel gelernt?"))
  ];

  // ---------------------------------------------------------------- Klausurplan

  function plan() {
    const list = Object.entries(exams.items).filter(([, e]) => daysUntil(e.at) >= 0).sort((a, b) => a[1].at - b[1].at);
    const left = d => d === 0 ? "**heute!** 🍀" : d === 1 ? "**morgen**" : `in **${d}** Tagen`;
    const dot = d => d <= 3 ? "🔴" : d <= 14 ? "🟡" : "🟢";
    return { embeds: [util.embed("📅 Klausurplan", (list.length ? list.map(([no, e]) => {
      const d = daysUntil(e.at);
      return `${dot(d)} ${KINDS[e.kind] || KINDS.klausur} **${util.clean(e.name)}** – ${left(d)}\n${when(e)} · \`Nr. ${no}\``;
    }).join("\n\n").slice(0, 3700) : "Noch nichts eingetragen.") + "\n\n> Eintragen: `/klausur import` (Foto) oder `/klausur eintragen` · Erinnerung 14, 7, 3 und 1 Tag vorher und am Tag selbst")] };
  }

  /** Nächster Eintrag im Plan: { name, days } oder null */
  function next() {
    const e = Object.values(exams.items).filter(x => daysUntil(x.at) >= 0).sort((a, b) => a.at - b.at)[0];
    return e ? { name: e.name, days: daysUntil(e.at) } : null;
  }

  const when = e => `<t:${Math.floor(e.at / 1000)}:${e.time ? "F" : "D"}>${e.end ? ` bis ${e.end} Uhr` : ""}${e.room ? ` · 📍 ${util.clean(e.room)}` : ""}${e.course ? ` · 🎓 ${util.clean(e.course)}` : ""}`;

  /** Eintragen; denselben Termin (Fach + Zeit + Studiengang) nicht doppelt */
  function addExam(e) {
    const same = Object.values(exams.items).find(x => x.name.toLowerCase() === e.name.toLowerCase() && x.at === e.at && (x.kind || "klausur") === (e.kind || "klausur") && (x.course || null) === (e.course || null));
    if (same) { same.room = e.room || same.room; same.end = e.end || same.end; return false; }
    exams.items[exams.next++] = { ...e, sent: [daysUntil(e.at)] };
    return true;
  }

  /** Termine aus src/exams.js einmalig übernehmen */
  function seed(list) {
    const done = exams.seeded = exams.seeded || [];
    for (const e of list) {
      const key = `${e.name}|${e.date}`, at = parseDate(e.date, e.time);
      if (done.includes(key) || at === null || daysUntil(at) < 0) continue;
      addExam({ name: e.name, at, time: !!e.time, end: e.end, room: e.room, kind: e.kind || "klausur", by: null });
      done.push(key);
    }
    save();
  }
  seed(require("../exams"));

  // ---- Import: erkannte Zeilen erst zeigen, dann übernehmen (Texterkennung kann sich verlesen)
  const pending = new Map(); // Vorschau-ID → { user, name, rows, picked:Set, at }

  function preview(key) {
    const p = pending.get(key);
    const label = r => `${r.date}${r.time ? ` · ${r.time}${r.end ? `–${r.end}` : ""}` : ""}${r.course ? ` · ${r.course}` : ""}`;
    return { content: null, embeds: [util.embed(`🔎 Erkannt: ${p.name}`, p.rows.map((r, n) => `${p.picked.has(n) ? "✅" : "⬜"} **${label(r)}**${r.room ? ` · 📍 ${util.clean(r.room)}` : ""}`).join("\n")
      + "\n\n> Bitte kurz mit dem Plan vergleichen. Unten wählst du aus, was eingetragen wird.")],
      components: [
        new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`uni:pick:${key}`).setPlaceholder("Termine auswählen …").setMinValues(0).setMaxValues(p.rows.length)
          .addOptions(p.rows.map((r, n) => ({ label: label(r).slice(0, 100), description: r.room ? `Raum ${r.room}`.slice(0, 100) : undefined, value: String(n), default: p.picked.has(n) })))),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`uni:import:${key}`).setLabel(`${p.picked.size} eintragen`).setEmoji("✅").setStyle(ButtonStyle.Success).setDisabled(!p.picked.size),
          new ButtonBuilder().setCustomId(`uni:cancel:${key}`).setLabel("Abbrechen").setStyle(ButtonStyle.Secondary))] };
  }

  function propose(i, name, found, course) {
    for (const [k, p] of pending) if (Date.now() - p.at > 15 * 60e3) pending.delete(k);
    let rows = found.map(r => ({ ...r, ts: parseDate(r.date, r.time) })).filter(r => r.ts !== null && daysUntil(r.ts) >= 0);
    if (!rows.length) return { content: found.length ? "❌ Alle erkannten Termine sind schon vorbei." : "❌ Ich habe keinen Termin gefunden. Fotografier die Tabelle möglichst gerade und nah, oder lass das Bild weg und füg den Text ein." };
    const mine = course && rows.filter(r => r.course === course.trim().toUpperCase());
    if (course && !mine.length) return { content: `❌ Keine Zeile für **${util.clean(course)}** gefunden. Erkannt: ${[...new Set(rows.map(r => r.course || "?"))].join(", ")}` };
    rows = (mine || rows).slice(0, 25);
    // Eindeutig → vorausgewählt. Mehrere Studiengänge → selbst wählen
    const one = new Set(rows.map(r => r.course)).size <= 1;
    pending.set(i.id, { user: i.user.id, name, rows, picked: new Set(one ? rows.keys() : []), at: Date.now() });
    return preview(i.id);
  }

  async function importStart(i) {
    const name = i.options.getString("fach"), file = i.options.getAttachment("bild"), course = i.options.getString("studiengang");
    if (!file) {
      pending.set(`text:${i.user.id}`, { name, course, at: Date.now() });
      await i.showModal(new ModalBuilder().setCustomId("uni:text").setTitle("Prüfungsplan einfügen").addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId("plan").setLabel("Zeilen aus der Tabelle").setStyle(TextInputStyle.Paragraph).setMaxLength(3900).setRequired(true)
          .setPlaceholder("05.01.2027  Dienstag  10:00 - 11:30  PWI  C331-C332"))));
      return true;
    }
    if (!/^image\/(png|jpe?g|webp)/.test(file.contentType || "")) return i.reply({ content: "❌ Bitte ein Bild (PNG, JPG oder WebP). Bei PDFs: Screenshot machen oder Text einfügen (Bild weglassen).", flags: 64 });
    if (file.size > 10e6) return i.reply({ content: "❌ Das Bild ist zu groß (max. 10 MB).", flags: 64 });
    await i.deferReply({ flags: 64 });
    let rows;
    try {
      const res = await fetch(file.url);
      if (!res.ok) throw new Error(`Bild nicht ladbar (${res.status})`);
      rows = (await examscan.scan(Buffer.from(await res.arrayBuffer()))).rows;
    } catch (e) {
      errors.log("Prüfungsplan auslesen", e);
      return i.editReply("❌ Das Bild konnte ich nicht auslesen. Lass das Bild weg und füg den Text ein, das klappt immer.");
    }
    return i.editReply(propose(i, name, rows, course));
  }

  async function importClick(i) {
    const [, what, key] = i.customId.split(":"), p = pending.get(key);
    if (!p || p.user !== i.user.id) return i.update({ content: "Diese Vorschau ist abgelaufen – bitte nochmal `/klausur import`.", embeds: [], components: [] });
    if (what === "pick") { p.picked = new Set(i.values.map(Number)); return i.update(preview(key)); }
    pending.delete(key);
    if (what === "cancel") return i.update({ content: "Abgebrochen, nichts eingetragen.", embeds: [], components: [] });
    const list = [...p.picked].sort((a, b) => a - b).map(n => p.rows[n]);
    const added = list.filter(r => addExam({ name: p.name, at: r.ts, time: !!r.time, end: r.end, room: r.room, course: r.course, by: i.user.id })).length;
    save();
    await i.update({ content: `✅ ${added} ${added === 1 ? "Termin" : "Termine"} für **${util.clean(p.name)}** eingetragen${added < list.length ? `, ${list.length - added} stand schon drin` : ""}.`, embeds: [], components: [] });
    await refresh();
    return true;
  }

  /** Plan im Klausuren-Kanal posten bzw. aktualisieren */
  async function refresh() {
    const ch = await util.channel(client, config.channels.exams);
    if (!ch) return;
    const old = exams.message ? await ch.messages.fetch(exams.message).catch(() => null) : null;
    if (old) await old.edit(plan());
    else { exams.message = (await ch.send(plan())).id; save(); }
  }

  let planDay = null;
  async function remind(now = Date.now()) {
    const today = Math.floor(berlin(now) / DAY);
    if (planDay !== today) { planDay = today; await refresh(); } // „in X Tagen“ stimmt jeden Tag
    if (new Date(berlin(now)).getUTCHours() < 8) return;
    const ch = await util.channel(client, config.channels.chat);
    for (const [no, e] of Object.entries(exams.items)) {
      const d = daysUntil(e.at, now);
      if (d < -30) { delete exams.items[no]; save(); continue; }
      if (!ch || !REMIND.includes(d) || e.sent.includes(d)) continue;
      if (d === 0 && now > e.at && e.time) continue;
      await ch.send({ content: `<@&${config.roles.member}>`, allowedMentions: { roles: [config.roles.member] }, embeds: [util.embed(
        d === 0 ? `🍀 Heute: ${e.name}` : `⏰ ${e.name} ${d === 1 ? "ist morgen" : `in ${d} Tagen`}`,
        `${when(e)}\n${d === 0 ? (e.kind === "termin" ? "Nicht vergessen!" : "Viel Erfolg euch allen!") : "Zusammen lernen? `/lernen start`"}`)] });
      e.sent.push(d); save();
    }
  }

  // ---------------------------------------------------------------- Lern-Timer

  function credit(id, min) {
    const week = stats.week(), u = learned[id] = learned[id] || { total: 0, week, minutes: 0 };
    if (u.week !== week) { u.week = week; u.minutes = 0; }
    u.total += min; u.minutes += min;
  }
  const hm = m => m >= 60 ? `${Math.floor(m / 60)} Std ${m % 60} Min` : `${m} Min`;

  function timerView(t, end) {
    const e = util.embed(end ? `🏁 ${end}` : t.phase === "focus" ? "📚 Fokus" : "☕ Pause", [
      end ? `Geschafft: **${t.done}** von ${t.rounds} Runden (${hm(t.done * t.focus)})` : `Runde **${t.round}** von ${t.rounds} · endet <t:${Math.floor(t.until / 1000)}:R>`,
      `${t.focus} Min. lernen, ${t.pause} Min. Pause`, "", `👥 ${t.users.map(u => `<@${u}>`).join(" ") || "niemand"}`].join("\n"))
      .setColor(end ? 0x777777 : t.phase === "focus" ? util.color : 0x2ecc71);
    return { embeds: [e], allowedMentions: { parse: [] }, components: end ? [] : [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("uni:join").setLabel("Mitmachen / Aussteigen").setEmoji("🙋").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("uni:stop").setLabel("Beenden").setEmoji("⏹️").setStyle(ButtonStyle.Secondary))] };
  }

  async function edit(id, t, end) {
    const ch = await util.channel(client, t.channel);
    const msg = ch && await ch.messages.fetch(id).catch(() => null);
    if (msg) await msg.edit(timerView(t, end)).catch(() => {});
    return ch;
  }

  async function tickTimers(now = Date.now()) {
    for (const [id, t] of Object.entries(timers)) {
      if (t.until > now) continue;
      let text, end = null;
      if (t.phase === "focus") {
        t.done++;
        for (const u of t.users) credit(u, t.focus);
        if (t.done >= t.rounds) { end = "Lernrunde fertig"; text = `🏁 Alle ${t.rounds} Runden geschafft – stark!`; }
        else { t.phase = "pause"; t.until = now + t.pause * 60e3; text = `☕ Pause! ${t.pause} Minuten durchatmen.`; }
      } else { t.phase = "focus"; t.round++; t.until = now + t.focus * 60e3; text = `📚 Weiter geht's: Runde ${t.round} von ${t.rounds}.`; }
      if (end) delete timers[id];
      save();
      const ch = await edit(id, t, end);
      if (!ch) { delete timers[id]; save(); continue; }
      if (t.users.length) await ch.send({ content: `${text} ${t.users.map(u => `<@${u}>`).join(" ")}`, allowedMentions: { users: t.users } }).catch(() => {});
    }
  }

  async function stop(id, t) { delete timers[id]; save(); await edit(id, t, "Timer beendet"); }

  // ---------------------------------------------------------------- Befehle

  async function handle(i) {
    if (i.isAutocomplete?.()) {
      if (i.options.getFocused(true).name === "nummer") return false; // Terminnummern: siehe meetings.js
      const typed = String(i.options.getFocused()).toLowerCase();
      await i.respond(MODULES.filter(m => m.toLowerCase().includes(typed)).slice(0, 25).map(m => ({ name: m, value: m })));
      return true;
    }
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    if (i.isModalSubmit() && i.customId === "uni:text") {
      const p = pending.get(`text:${i.user.id}`);
      pending.delete(`text:${i.user.id}`);
      if (!p || !allowed(i.member)) return reply("❌ Bitte nochmal `/klausur import` ausführen.");
      return i.reply({ ...propose(i, p.name, examscan.parseRows(i.fields.getTextInputValue("plan")), p.course), flags: 64 });
    }
    if ((i.isButton() || i.isStringSelectMenu()) && i.customId.startsWith("uni:")) {
      if (!allowed(i.member)) return reply("❌ Akzeptier zuerst die Regeln.");
      if (/^uni:(pick|import|cancel):/.test(i.customId)) { await importClick(i); return true; }
      const t = timers[i.message.id];
      if (!t) return reply("Dieser Timer läuft nicht mehr.");
      if (i.customId === "uni:stop") {
        if (!t.users.includes(i.user.id) && t.host !== i.user.id) return reply("❌ Beenden kann nur, wer mitmacht.");
        delete timers[i.message.id]; save();
        await i.update(timerView(t, "Timer beendet"));
        return true;
      }
      const n = t.users.indexOf(i.user.id);
      if (n >= 0) t.users.splice(n, 1); else t.users.push(i.user.id);
      save();
      await i.update(timerView(t));
      return true;
    }
    if (!i.isChatInputCommand() || !["klausur", "lernen"].includes(i.commandName)) return false;
    const sub = i.options.getSubcommand();

    if (!allowed(i.member)) return reply("❌ Akzeptier zuerst die Regeln.");
    if (i.commandName === "klausur") {
      if (sub === "import") { await importStart(i); return true; }
      if (sub === "liste") return i.reply({ ...plan(), flags: 64 });
      if (sub === "entfernen") {
        const no = i.options.getInteger("nummer"), e = exams.items[no];
        if (!e) return reply("❌ Diese Nummer gibt es nicht.");
        if (e.by !== i.user.id && !await ranks.atLeast(i.member, "mod")) return reply("❌ Löschen kann nur, wer es eingetragen hat, oder das Team.");
        delete exams.items[no]; save();
        const done = await util.later(i);
        await refresh();
        return done(`🗑️ **${util.clean(e.name)}** gelöscht.`);
      }
      const time = i.options.getString("uhrzeit"), at = parseDate(i.options.getString("datum"), time);
      if (at === null) return reply("❌ Datum wie `21.01.` oder `21.01.2027`, Uhrzeit wie `09:30`.");
      if (daysUntil(at) < 0) return reply("❌ Das Datum ist schon vorbei.");
      const e = { name: i.options.getString("name"), at, time: !!time, room: i.options.getString("raum"), kind: i.options.getString("art") || "klausur", by: i.user.id };
      if (!addExam(e)) return reply("Der Termin steht schon im Plan.");
      save();
      const done = await util.later(i);
      await refresh();
      return done(`✅ **${util.clean(e.name)}** eingetragen: <t:${Math.floor(at / 1000)}:${time ? "F" : "D"}>.`);
    }

    // /lernen
    if (sub === "stand") {
      const week = stats.week();
      const top = Object.entries(learned).map(([id, u]) => ({ id, w: u.week === week ? u.minutes : 0, t: u.total })).sort((a, b) => b.w - a.w || b.t - a.t).slice(0, 10);
      return i.reply({ allowedMentions: { parse: [] }, embeds: [util.embed("📈 Lernzeit diese Woche", top.length
        ? top.map((u, n) => `${["🥇", "🥈", "🥉"][n] || `\`${n + 1}.\``} <@${u.id}> – **${hm(u.w)}** · gesamt ${hm(u.t)}`).join("\n") : "Noch keine Lernzeit. Leg los mit `/lernen start`!")] });
    }
    const running = Object.entries(timers).find(([, t]) => t.channel === i.channelId);
    if (sub === "stopp") {
      if (!running) return reply("Hier läuft kein Timer.");
      if (!running[1].users.includes(i.user.id) && running[1].host !== i.user.id) return reply("❌ Beenden kann nur, wer mitmacht.");
      const done = await util.later(i);
      await stop(...running);
      return done("⏹️ Timer beendet.");
    }
    return startTimer(i, i.options.getInteger("fokus") || 25, i.options.getInteger("pause") || 5, i.options.getInteger("runden") || 4);
  }

  /** Lern-Timer im aktuellen Kanal starten (/lernen start oder Knopf im Lernraum-Panel) */
  async function startTimer(i, focus = 25, pause = 5, rounds = 4) {
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    if (Object.values(timers).some(t => t.channel === i.channelId)) return reply("Hier läuft schon ein Timer – klick dort auf **Mitmachen**.");
    // Wer mit im Sprachkanal sitzt, ist automatisch dabei
    const voice = i.member.voice?.channel;
    const users = [...new Set([i.user.id, ...(voice ? voice.members.filter(m => !m.user.bot && allowed(m)).map(m => m.id) : [])])];
    const t = { channel: i.channelId, host: i.user.id, users, focus, pause, rounds, round: 1, done: 0, phase: "focus", until: Date.now() + focus * 60e3 };
    const done = await util.later(i);
    const msg = await i.channel.send(timerView(t));
    timers[msg.id] = t; save();
    return done(`✅ Timer läuft: ${rounds} × ${focus} Minuten. Viel Erfolg!`);
  }

  return {
    commands, handle, startTimer, refresh, next, seed, remind, tickTimers, parseDate, daysUntil,
    ready() {
      const safe = (name, fn) => () => fn().catch(e => errors.log(name, e));
      safe("Klausurplan", remind)();
      setInterval(safe("Klausurplan", remind), 10 * 60_000);
      setInterval(safe("Lern-Timer", tickTimers), 5000);
    }
  };
};
