// /setup (nur Admins): legt Rollen, Kategorien, Kanäle und Rechte aus src/layout.js an, postet alle Panels,
// schaltet die Community-Funktion ein und trägt sämtliche IDs selbst in config.json ein.
// Gefahrlos wiederholbar: Vorhandenes wird wiederverwendet, Fehlendes ergänzt. Leere Standard-Kanäle von Discord werden entfernt. Alles andere löscht nur
// der Knopf „Alles löschen & neu“ (nach Bestätigung): erst entstehen die neuen Kanäle, dann verschwinden alle alten.
"use strict";
const {
  SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, GuildFeature, GuildVerificationLevel, GuildExplicitContentFilter, GuildDefaultMessageNotifications, GuildSystemChannelFlags
} = require("discord.js");
const { ROLES, layout, subjectCategory } = require("../layout");

const LOGO = require("path").join(__dirname, "..", "..", "assets", "logo.png");

const READ = [P.ViewChannel, P.ReadMessageHistory, P.AddReactions];
const WRITE = [P.SendMessages, P.SendMessagesInThreads, P.CreatePublicThreads, P.AttachFiles, P.EmbedLinks, P.UseExternalEmojis, P.UseExternalStickers, P.UseApplicationCommands];
const NOWRITE = [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads];
const TALK = [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.Connect, P.Speak, P.Stream, P.UseVAD, P.UseSoundboard, P.UseEmbeddedActivities];
const MODVOICE = [P.ViewChannel, P.Connect, P.Speak, P.MoveMembers, P.MuteMembers, P.DeafenMembers];
const BOT = [...READ, ...WRITE, P.ManageMessages, P.ManageChannels, P.ManageRoles, P.Connect, P.Speak, P.MoveMembers];

// Kanäle, die Discord bei einem neuen Server selbst anlegt (deutsch und englisch)
const DEFAULTS = ["textkanäle", "text channels", "sprachkanäle", "voice channels", "allgemein", "general"];

const at = (obj, key) => key.split(".").reduce((o, k) => o?.[k], obj);

module.exports = ctx => {
  const { client, config, store, util } = ctx;
  const ranks = require("../ranks")(config);
  const mod = name => ctx.modules[name];
  let running = false;
  const doomed = new Set(); // alte Kanäle, die gleich gelöscht werden und nicht wiederverwendet werden dürfen

  const commands = [
    new SlashCommandBuilder().setName("setup").setDescription("Kompletten Server einrichten: Rollen, Channels, Rechte, Panels (nur Admins)")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
  ];

  // ---------------------------------------------------------------- Rechte

  function overwrites(guild, access, voice, t) {
    const everyone = guild.id, member = config.roles.member;
    const map = new Map();
    const add = (ids, allow, deny = []) => {
      for (const id of [ids].flat()) {
        const o = map.get(id) || { id, allow: new Set(), deny: new Set() };
        for (const p of deny) if (!o.allow.has(p)) o.deny.add(p);
        for (const p of allow) { o.allow.add(p); o.deny.delete(p); }
        map.set(id, o);
      }
    };
    add(client.user.id, BOT);
    const hidden = () => add(everyone, [], [P.ViewChannel, P.Connect]);
    switch (access) {
      case "stats": add(everyone, [P.ViewChannel], [P.Connect, P.SendMessages]); break;
      case "public": add(everyone, READ, NOWRITE); break;
      case "read":
        hidden(); add([member, config.roles.bots, ...t.mod], [...READ, P.SendMessagesInThreads, P.UseApplicationCommands], NOWRITE);
        add(t.mod, [...WRITE, P.ManageMessages, P.MentionEveryone]); break;
      case "write":
        hidden(); add([member, config.roles.bots, ...t.mod], [...READ, ...WRITE]); add(t.mod, [P.ManageMessages]); break;
      case "voice":
        hidden(); add([member, config.roles.bots, ...t.mod], TALK); add(t.mod, MODVOICE); break;
      case "listen":
        hidden(); add([member, config.roles.bots, ...t.mod], [P.ViewChannel, P.Connect], [P.Speak, P.Stream, P.SendMessages]); break;
      case "silent":
        hidden(); add([member, ...t.mod], [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.Connect, P.Stream], [P.Speak]); break;
      case "log":
        hidden(); add([member, config.roles.bots, ...t.mod], [...READ, P.UseApplicationCommands], NOWRITE); break;
      case "mod": hidden(); add(t.mod, voice ? TALK : [...READ, ...WRITE]); break;
      case "modlog": hidden(); add(t.mod, READ, NOWRITE); break;
      case "admin": hidden(); add(t.admin, voice ? TALK : [...READ, ...WRITE]); break;
      default: throw new Error(`Unbekannte Zugriffsart „${access}“ in src/layout.js`);
    }
    return [...map.values()].map(o => ({ id: o.id, allow: [...o.allow], deny: [...o.deny] }));
  }

  const plan = () => layout(mod("subjects").list());

  // ---------------------------------------------------------------- Schritte

  async function ensureRoles(guild, log) {
    await guild.roles.fetch();
    const list = [];
    let made = 0;
    for (const r of ROLES) {
      const id = at(config.roles, r.key);
      let role = guild.roles.cache.get(id) || guild.roles.cache.find(x => x.name === r.name && !x.managed);
      if (!role) {
        role = await guild.roles.create({ name: r.name, colors: { primaryColor: r.color || 0 }, hoist: !!r.hoist, permissions: r.permissions, reason: "/setup" });
        made++;
      }
      list.push(role);
      if (id !== role.id) ranks.save([[`roles.${r.key}`, role.id]]);
    }
    const map = config.roles.ranks;
    ranks.save([["roles.staff", [map.owner, map.admin, map.moderator]]]);
    // Reihenfolge wie im Layout (nur Rollen, die der Bot verschieben darf)
    await guild.roles.fetch();
    const mine = list.map(r => guild.roles.cache.get(r.id)).filter(r => r?.editable);
    const slots = mine.map(r => r.position).sort((a, b) => b - a);
    if (mine.some((r, n) => r.position !== slots[n])) {
      await guild.roles.setPositions(mine.map((r, n) => ({ role: r.id, position: slots[n] }))).catch(() => log.push("⚠️ Rollen-Reihenfolge bitte kurz selbst prüfen."));
    }
    log.push(`🎭 ${made} Rollen angelegt, ${list.length - made} waren schon da`);
    // @everyone darf nicht alle pingen
    const ev = guild.roles.everyone;
    if (ev.permissions.has(P.MentionEveryone)) await ev.setPermissions(ev.permissions.remove(P.MentionEveryone), "/setup").catch(() => {});
    // Bot-Rolle an alle Bots
    const bots = (await util.members(guild)).filter(m => m.user.bot && !m.roles.cache.has(config.roles.bots));
    let given = 0;
    for (const m of bots.values()) if (await m.roles.add(config.roles.bots, "/setup").then(() => true, () => false)) given++;
    if (given) log.push(`🤖 Bot-Rolle an ${given} ${given === 1 ? "Bot" : "Bots"} vergeben`);
    if (given < bots.size) log.push(`⚠️ ${bots.size - given} Bots konnte ich die Bot-Rolle nicht geben – meine Rolle muss höher stehen.`);
    const owner = await guild.fetchOwner().catch(() => null);
    if (owner) await owner.roles.add([map.owner, config.roles.member], "/setup").catch(() => log.push("⚠️ Owner-Rolle konnte ich nicht vergeben – bitte selbst geben."));
  }

  async function ensureChannel(guild, spec, access, parent, t, stats) {
    const type = spec.category ? ChannelType.GuildCategory : spec.voice || spec.counter ? ChannelType.GuildVoice : ChannelType.GuildText;
    const name = spec.counter ? mod("counters").names[spec.counter](guild) : spec.name;
    const same = c => !doomed.has(c.id) && (c.type === type || (type === ChannelType.GuildText && c.type === ChannelType.GuildAnnouncement));
    const saved = at(config.channels, spec.key);
    let ch = guild.channels.cache.get(saved);
    if (!ch || !same(ch)) ch = guild.channels.cache.find(c => same(c) && c.name === name);
    const permissionOverwrites = overwrites(guild, access, type === ChannelType.GuildVoice, t);
    if (ch) {
      await ch.permissionOverwrites.set(permissionOverwrites, "/setup");
      stats.kept++;
    } else {
      ch = await guild.channels.create({ name, type, parent: parent?.id, topic: spec.topic, userLimit: spec.limit,
        rateLimitPerUser: spec.slowmode, permissionOverwrites, reason: "/setup" });
      stats.made++;
    }
    if (saved !== ch.id) ranks.save([[`channels.${spec.key}`, ch.id]]);
    return ch;
  }

  async function ensureChannels(guild, log, progress) {
    const LAYOUT = plan();
    await guild.channels.fetch();
    const { t } = await ranks.tiers(guild);
    const stats = { made: 0, kept: 0 }, cats = [];
    for (const c of LAYOUT) {
      await progress(`📁 ${c.name} …`);
      const cat = await ensureChannel(guild, { ...c, category: true }, c.access, null, t, stats);
      cats.push(cat);
      for (const s of c.channels) await ensureChannel(guild, s, s.access || c.access, cat, t, stats);
    }
    await guild.channels.setPositions(cats.map((c, n) => ({ channel: c.id, position: n }))).catch(() => {});
    log.push(`📁 ${stats.made} Kategorien & Kanäle angelegt, ${stats.kept} waren schon da (Rechte aufgefrischt)`);
  }

  /** Kanäle eines Fachs anlegen bzw. Rechte und Name nach dem Archivieren anpassen, dann Kategorien sortieren */
  async function applySubject(guild, subject) {
    await guild.channels.fetch();
    const { t } = await ranks.tiers(guild), stats = { made: 0, kept: 0 }, c = subjectCategory(subject);
    const cat = await ensureChannel(guild, { ...c, category: true }, c.access, null, t, stats);
    if (cat.name !== c.name) await cat.setName(c.name, "/fach");
    for (const s of c.channels) await ensureChannel(guild, s, s.access || c.access, cat, t, stats);
    const cats = plan().map(x => at(config.channels, x.key)).filter(id => guild.channels.cache.has(id));
    await guild.channels.setPositions(cats.map((id, n) => ({ channel: id, position: n }))).catch(() => {});
  }

  async function communityMode(guild, log) {
    // Logo nur setzen, wenn der Server noch kein Icon bzw. der Bot noch kein Profilbild hat
    if (!guild.icon) await guild.setIcon(LOGO, "/setup").then(() => log.push("🖼️ Server-Icon gesetzt"), () => log.push("⚠️ Server-Icon bitte selbst hochladen (assets/logo.png)."));
    if (!client.user.avatar) await client.user.setAvatar(LOGO).then(() => log.push("🖼️ Bot-Profilbild gesetzt"), () => {});
    const ch = config.channels;
    await guild.edit({ afkChannel: ch.afk, afkTimeout: 300, systemChannel: ch.chat,
      systemChannelFlags: [GuildSystemChannelFlags.SuppressJoinNotifications, GuildSystemChannelFlags.SuppressGuildReminderNotifications],
      reason: "/setup" }).catch(e => log.push(`⚠️ AFK-/System-Kanal: ${e.message}`));
    if (doomed.size && guild.features.includes(GuildFeature.Community)) {
      // Discord lässt den Regel- und Update-Kanal erst löschen, wenn neue eingetragen sind
      await guild.edit({ rulesChannel: ch.rules, publicUpdatesChannel: ch.adminChat, reason: "/setup" }).catch(e => log.push(`⚠️ Regel-Kanal: ${e.message}`));
    }
    if (!guild.features.includes(GuildFeature.Community)) {
      try {
        await guild.edit({
          features: [...guild.features, GuildFeature.Community], rulesChannel: ch.rules, publicUpdatesChannel: ch.adminChat,
          verificationLevel: Math.max(guild.verificationLevel, GuildVerificationLevel.Low),
          explicitContentFilter: GuildExplicitContentFilter.AllMembers,
          defaultMessageNotifications: GuildDefaultMessageNotifications.OnlyMentions, preferredLocale: "de", reason: "/setup"
        });
      } catch (e) {
        log.push(`⚠️ Community-Funktion bitte selbst einschalten (Servereinstellungen → Community aktivieren): ${e.message}`);
        return;
      }
    }
    // Ankündigungen: andere Server können dem Kanal erst mit der Community-Funktion folgen
    for (const s of plan().flatMap(c => c.channels).filter(s => s.announcement)) {
      const news = guild.channels.cache.get(at(ch, s.key));
      if (news?.type === ChannelType.GuildText) await news.setType(ChannelType.GuildAnnouncement, "/setup").catch(() => {});
    }
    log.push("🌍 Community-Server aktiv");
  }

  /** Panel posten oder das vorhandene aktualisieren */
  async function panel(key, payload) {
    const ids = store.get("panels", {});
    const ch = await util.channel(client, config.channels[key]);
    if (!ch) throw new Error(`Kanal ${key} fehlt`);
    const old = ids[key]?.channel === ch.id ? await ch.messages.fetch(ids[key].message).catch(() => null) : null;
    if (old) return old.edit(payload);
    const msg = await ch.send(payload);
    ids[key] = { channel: ch.id, message: msg.id };
    store.set("panels", ids);
    return msg;
  }

  function guide() {
    const ch = config.channels, link = id => `<#${id}>`;
    return { embeds: [util.embed("🧭 So geht's", [
      `**📚 Fächer** – jedes Fach hat Chat, Fragen und Unterlagen. Schreibst du in einen Fragen-Kanal, macht der Bot einen Thread daraus. Ist alles klar, klick auf **Gelöst**.`, "",
      `**📅 Klausuren** – ${link(ch.exams)}\n\`/klausur import\` liest ein Foto vom Prüfungsplan ein, \`/klausur eintragen\` geht von Hand. Erinnerung 14, 7, 3 und 1 Tag vorher und am Tag selbst.`, "",
      `**⏱️ Zusammen lernen** – ${link(ch.timer)}\n\`/lernen start\` startet 4 × 25 Minuten mit Pausen, \`/lernen stand\` zeigt die Rangliste der Woche.`, "",
      `**🔊 Eigener Lernraum** – ${link(ch.tempVoiceCreate)} betreten, dann mit \`/voice\` steuern.`, "",
      `**🗳️ Abstimmen** – \`/umfrage\`, am besten in ${link(ch.polls)}`, "",
      `**🎭 Rollen** – Studiengang, Semester und Benachrichtigungen in ${link(ch.selfRoles)}`].join("\n"))] };
  }

  async function panels(guild, log) {
    await mod("selfroles").ensureRoles(guild);
    const list = [["rules", mod("community").rulesPanel()], ["guide", guide()], ["selfRoles", mod("selfroles").panel()]];
    let ok = 0;
    for (const [key, payload] of list) {
      try { await panel(key, payload); ok++; } catch (e) { log.push(`⚠️ Panel „${key}“: ${e.message}`); }
    }
    await mod("uni").refresh().catch(e => log.push(`⚠️ Klausurplan: ${e.message}`));
    log.push(`📌 ${ok} von ${list.length} Panels gepostet`);
  }

  /** Standard-Kanäle von Discord löschen – außer jemand hat dort schon etwas geschrieben */
  async function removeDefaults(guild, log) {
    const mine = new Set();
    const collect = v => { if (typeof v === "string") mine.add(v); else if (v && typeof v === "object") Object.values(v).forEach(collect); };
    collect(config.channels);
    const found = [...guild.channels.cache.values()].filter(c => !c.isThread() && !mine.has(c.id) && DEFAULTS.includes(c.name.toLowerCase()));
    const gone = new Set(), kept = [];
    for (const c of found.sort((a, b) => (a.type === ChannelType.GuildCategory) - (b.type === ChannelType.GuildCategory))) { // Kategorien zuletzt
      if (c.type === ChannelType.GuildCategory) {
        if (guild.channels.cache.some(x => x.parentId === c.id && !gone.has(x.id))) continue; // enthält noch andere Kanäle
      } else {
        const msgs = await c.messages.fetch({ limit: 100 }).catch(() => null);
        if (!msgs || msgs.some(m => !m.author.bot && !m.system)) { kept.push(c); continue; }
      }
      await c.delete("/setup: Standard-Kanal").then(() => gone.add(c.id), () => kept.push(c));
    }
    if (gone.size) log.push(`🧹 ${gone.size} Standard-Kanäle von Discord gelöscht`);
    if (kept.length) log.push(`ℹ️ Nicht gelöscht, weil dort schon geschrieben wurde oder Discord es ablehnt: ${kept.map(c => `${c}`).join(" ")}`);
    return gone;
  }

  async function run(guild, progress = async () => {}) {
    const log = [];
    await progress("🎭 Rollen …");
    await ensureRoles(guild, log);
    await ensureChannels(guild, log, progress);
    await progress("🌍 Community-Funktion …");
    await communityMode(guild, log);
    await progress("📌 Panels …");
    await panels(guild, log);
    if (!doomed.size) log.gone = await removeDefaults(guild, log); // beim Neuaufbau verschwinden sie ohnehin
    return log;
  }

  /** Alles neu: Aufbau sichern, neue Kanäle anlegen, dann alle vorher vorhandenen löschen */
  async function reset(guild, by, progress = async () => {}) {
    await progress("💾 Aufbau sichern …");
    const file = mod("backup").saveFile(await mod("backup").snapshot(guild));
    const old = [...(await guild.channels.fetch()).filter(Boolean).values()];
    for (const c of old) doomed.add(c.id);
    try {
      const log = await run(guild, progress);
      await mod("access").repost();
      await progress("🗑️ Alte Kanäle löschen …");
      let gone = 0;
      const failed = [];
      for (const c of old.sort((a, b) => (a.type === ChannelType.GuildCategory) - (b.type === ChannelType.GuildCategory))) { // Kategorien zuletzt
        // 10003 = gibt es schon nicht mehr (z. B. leerer Lernraum)
        await c.delete(`/setup: alles neu (von ${by.tag})`).then(() => gone++, e => e.code === 10003 ? gone++ : failed.push(c.name));
      }
      log.unshift(`🗑️ ${gone} alte Kategorien & Kanäle gelöscht`, `💾 Alter Aufbau gesichert: \`${file}\` (ohne Nachrichten)`);
      if (failed.length) log.push(`⚠️ Nicht gelöscht: ${failed.join(", ").slice(0, 500)}`);
      return log;
    } finally { doomed.clear(); }
  }

  // ---------------------------------------------------------------- Befehl

  const CONFIRM = "LÖSCHEN";

  async function handle(i) {
    if (i.isChatInputCommand() && i.commandName === "setup") {
      const LAYOUT = plan(), n = LAYOUT.reduce((a, c) => a + c.channels.length, 0);
      return i.reply({ flags: 64, embeds: [util.embed("🧰 Server einrichten", [
        `Ich lege **${ROLES.length} Rollen**, **${LAYOUT.length} Kategorien** und **${n} Kanäle** an und poste alle Panels:`, "",
        ...LAYOUT.map(c => `**${c.name}**\n${c.channels.map(s => s.counter ? { members: "👥 Mitglieder", exam: "📅 Nächste Klausur" }[s.counter] : s.name).join(" · ")}`), "",
        "> **⚡ Jetzt einrichten:** Vorhandenes bleibt, Fehlendes kommt dazu. Nur die leeren Standard-Kanäle von Discord lösche ich. Bei den Bot-Kanälen setze ich die Rechte neu.",
        "> **🗑️ Alles löschen & neu:** löscht **alle** bisherigen Kanäle samt Nachrichten und baut den Server neu auf. Rollen und Mitglieder bleiben.",
        "> `@everyone` verliert das Recht, alle zu pingen."].join("\n"))],
        components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("setup:run").setLabel("Jetzt einrichten").setEmoji("⚡").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId("setup:wipe").setLabel("Alles löschen & neu").setEmoji("🗑️").setStyle(ButtonStyle.Danger))] });
    }
    const wipe = i.isModalSubmit() && i.customId === "setup:wipe";
    if (!wipe && !(i.isButton() && ["setup:run", "setup:wipe"].includes(i.customId))) return false;
    if (!i.memberPermissions?.has(P.Administrator)) return i.reply({ content: "❌ Nur Administratoren.", flags: 64 });
    if (running) return i.reply({ content: "⏳ Die Einrichtung läuft schon.", flags: 64 });
    const me = await i.guild.members.fetchMe();
    if (!me.permissions.has(P.Administrator)) return i.reply({ content: "❌ Ich brauche das Recht **Administrator** – lade mich mit dem Link aus der Konsole neu ein.", flags: 64 });
    if (i.isButton() && i.customId === "setup:wipe") {
      const n = i.guild.channels.cache.filter(c => !c.isThread()).size;
      await i.showModal(new ModalBuilder().setCustomId("setup:wipe").setTitle(`${n} Kanäle endgültig löschen?`).addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId("confirm").setLabel(`Zum Bestätigen ${CONFIRM} eintippen`).setPlaceholder("Alle Nachrichten sind danach weg")
          .setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(true))));
      return true;
    }
    if (wipe && i.fields.getTextInputValue("confirm").trim().toUpperCase() !== CONFIRM) return i.reply({ content: `Abgebrochen, nichts gelöscht. Zum Bestätigen musst du **${CONFIRM}** eintippen.`, flags: 64 });
    running = true;
    try {
      const show = text => i.editReply({ embeds: [util.embed("🧰 Server wird eingerichtet", `⏳ ${text}\n\nDas dauert ein bis zwei Minuten.`)], components: [] }).catch(() => {});
      await i.update({ embeds: [util.embed("🧰 Server wird eingerichtet", "⏳ Los geht's …")], components: [] });
      const log = wipe ? await reset(i.guild, i.user, show) : await run(i.guild, show);
      const done = { embeds: [util.embed("✅ Server ist eingerichtet", [...log, "",
        "**Jetzt noch du:**",
        "• Dem Team die Rollen 🛡️ Admin und ⚔️ Moderator geben",
        "• Neue Leute bestätigen: Anfragen kommen in **🛂・anfragen**, nur Owner und Admins können freischalten",
        "• Fächer prüfen: `/fach hinzufuegen` und `/fach archivieren`",
        "• Klausurtermine eintragen: `/klausur import` mit Foto vom Prüfungsplan"].join("\n").slice(0, 4000))], components: [] };
      // Der Kanal mit der Antwort kann inzwischen gelöscht sein → Ergebnis in den Admin-Chat
      if (wipe || log.gone?.has(i.channelId)) await (await util.channel(client, config.channels.adminChat))?.send({ content: `${i.user}`, ...done }).catch(e => ctx.errors.log("/setup Ergebnis", e));
      else await i.editReply(done).catch(() => {});
    } catch (e) {
      ctx.errors.log("/setup", e);
      await i.editReply({ embeds: [util.embed("❌ Einrichtung abgebrochen", `${e.message}\n\nBehebe das und führ \`/setup\` nochmal aus – es geht da weiter, wo es aufgehört hat.`).setColor(0xe74c3c)], components: [] }).catch(() => {});
    } finally { running = false; }
    return true;
  }

  return { commands, handle, run, reset, applySubject };
};
