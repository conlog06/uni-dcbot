// Eigene Lernräume: Wer „➕ Lernraum erstellen“ betritt, bekommt einen eigenen Sprachkanal (wird gelöscht, sobald er leer ist).
// Gesteuert wird er über das Panel im Chat des Raums (Knöpfe) oder mit /voice.
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, Events, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, OverwriteType } = require("discord.js");

const LIMITS = [0, 2, 3, 4, 5, 6, 8, 10, 15, 20];

module.exports = ctx => {
  const { client, config, store, util, errors } = ctx;
  const ranks = require("../ranks")(config);
  const rooms = store.get("tempVoice", {});     // Kanal → Besitzer
  const state = store.get("tempVoiceState", {}); // Kanal → { panel, locked, hidden, limit, keep }
  const renames = new Map(); // Kanal → Zeitpunkte (Discord erlaubt 2 Umbenennungen pro 10 Minuten)
  const save = () => { store.set("tempVoice", rooms); store.set("tempVoiceState", state); };
  const st = id => state[id] = state[id] || {};
  const forget = id => { delete rooms[id]; delete state[id]; renames.delete(id); save(); };

  const who = o => o.setName("mitglied").setDescription("Wer?").setRequired(true);
  const commands = [
    new SlashCommandBuilder().setName("voice").setDescription("Deinen eigenen Lernraum steuern").setDMPermission(false)
      .addSubcommand(s => s.setName("panel").setDescription("Panel mit allen Einstellungen neu anzeigen"))
      .addSubcommand(s => s.setName("name").setDescription("Umbenennen").addStringOption(o => o.setName("name").setDescription("Neuer Name").setRequired(true).setMaxLength(40)))
      .addSubcommand(s => s.setName("limit").setDescription("Platzbegrenzung (0 = keine)").addIntegerOption(o => o.setName("anzahl").setDescription("0–99").setRequired(true).setMinValue(0).setMaxValue(99)))
      .addSubcommand(s => s.setName("sperren").setDescription("Nur noch Eingeladene können rein"))
      .addSubcommand(s => s.setName("entsperren").setDescription("Wieder für alle offen"))
      .addSubcommand(s => s.setName("einladen").setDescription("Jemanden reinlassen (auch wenn gesperrt)").addUserOption(who))
      .addSubcommand(s => s.setName("rauswerfen").setDescription("Jemanden rauswerfen und aussperren").addUserOption(who))
      .addSubcommand(s => s.setName("uebergeben").setDescription("Raum an jemand anderen übergeben").addUserOption(who))
  ];

  // ---------------------------------------------------------------- Panel

  function panel(ch) {
    const s = st(ch.id), btn = (id, label, emoji, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`room:${id}`).setLabel(label).setEmoji(emoji).setStyle(style);
    return { allowedMentions: { parse: [] }, embeds: [util.embed("📚 Dein Lernraum", [
      `**Name:** ${util.clean(ch.name)}`, `**Besitzer:** <@${rooms[ch.id]}>`,
      `**Zugang:** ${s.locked ? "🔒 nur Eingeladene" : "🔓 offen für alle"}${s.hidden ? " · 🙈 versteckt" : ""}`,
      `**Plätze:** ${s.limit || "unbegrenzt"}`, "",
      "> Einstellen kann nur der Besitzer. Der Raum verschwindet, sobald er leer ist."].join("\n"))],
      components: [
        new ActionRowBuilder().addComponents(btn("name", "Name", "✏️"),
          s.locked ? btn("unlock", "Entsperren", "🔓", ButtonStyle.Success) : btn("lock", "Sperren", "🔒"),
          s.hidden ? btn("show", "Anzeigen", "👁️", ButtonStyle.Success) : btn("hide", "Verstecken", "🙈"),
          btn("timer", "Lern-Timer", "⏱️", ButtonStyle.Primary), btn("owner", "Übergeben", "👑")),
        new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("room:limit").setPlaceholder("👥 Plätze begrenzen …")
          .addOptions(LIMITS.map(n => ({ label: n ? `${n} Plätze` : "Unbegrenzt", value: String(n), default: n === (s.limit || 0) })))),
        new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId("room:invite").setPlaceholder("➕ Jemanden einladen …").setMaxValues(5)),
        new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId("room:kick").setPlaceholder("🚪 Jemanden rauswerfen …"))
      ] };
  }

  /** Panel aktualisieren oder (fresh) neu posten */
  async function refresh(ch, fresh) {
    const s = st(ch.id), old = s.panel ? await ch.messages.fetch(s.panel).catch(() => null) : null;
    if (old && !fresh) return old.edit(panel(ch));
    s.panel = (await ch.send(panel(ch))).id; save();
    if (old) await old.delete().catch(() => {});
  }

  /** Sprachkanal mit den Rechten der Kategorie anlegen, gehört dann ownerId */
  async function make(guild, parent, name, ownerId, extra = {}, guests = null) {
    const closed = guests ? [config.roles.member, config.roles.bots] : []; // privater Raum: diese Rollen sehen ihn nicht
    const ch = await guild.channels.create({
      name: `📚 ${name}`.slice(0, 90), type: ChannelType.GuildVoice, parent: parent?.id, ...extra,
      permissionOverwrites: [
        ...parent ? parent.permissionOverwrites.cache.map(o => closed.includes(o.id)
          ? { id: o.id, type: o.type, allow: o.allow.remove(P.ViewChannel, P.Connect), deny: o.deny.add(P.ViewChannel, P.Connect) }
          : { id: o.id, type: o.type, allow: o.allow, deny: o.deny }) : [],
        ...(guests || []).filter(id => id !== ownerId).map(id => ({ id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect] })),
        { id: ownerId, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.Speak, P.Stream, P.MoveMembers, P.MuteMembers, P.PrioritySpeaker] },
        // Bot steht schon in den Rechten der Kategorie
        ...parent?.permissionOverwrites.cache.has(client.user.id) ? [] : [{ id: client.user.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.SendMessages, P.ManageChannels, P.MoveMembers, P.ManageRoles] }]
      ], reason: "Lernraum"
    }).catch(e => { errors.log("Lernraum erstellen", e); return null; });
    if (ch) { rooms[ch.id] = ownerId; save(); }
    return ch;
  }

  async function create(member, lobby) {
    const ch = await make(member.guild, lobby.parent, `Lernraum ${member.displayName}`, member.id, { bitrate: lobby.bitrate });
    if (!ch) return;
    // Schon wieder weg? Dann Raum nicht leer stehen lassen
    if (!await member.voice.setChannel(ch).then(() => true, () => false)) { forget(ch.id); return void await ch.delete("Ersteller ist nicht mehr da").catch(() => {}); }
    await refresh(ch).catch(e => errors.log("Lernraum-Panel", e));
    return ch;
  }

  /** Raum für einen Lerntermin: nur für guests (und das Team) sichtbar, bleibt bis keep stehen, auch wenn (noch) niemand drin ist */
  async function openRoom(name, ownerId, keep, guests) {
    const guild = await client.guilds.fetch(config.guildId);
    const ch = await make(guild, guild.channels.cache.get(config.channels.catVoice), name, ownerId, {}, guests);
    if (!ch) return null;
    Object.assign(st(ch.id), { keep, locked: true, hidden: true }); save();
    await refresh(ch).catch(e => errors.log("Lernraum-Panel", e));
    return ch;
  }

  /** Nachträglicher Teilnehmer → true, wenn der Raum noch da ist und er jetzt rein darf */
  async function admit(roomId, userId) {
    const ch = rooms[roomId] && await util.channel(client, roomId);
    if (!ch) return false;
    await ch.permissionOverwrites.edit(userId, { ViewChannel: true, Connect: true }, { type: OverwriteType.Member });
    return true;
  }

  /** Teilnehmer hat sich ausgetragen: Raum wieder ausblenden (außer er gehört ihm) */
  async function revoke(roomId, userId) {
    const ch = rooms[roomId] && rooms[roomId] !== userId && await util.channel(client, roomId);
    if (ch) await ch.permissionOverwrites.delete(userId).catch(() => {});
  }

  /** Termin gelöscht oder abgesagt: leeren Raum sofort schließen, sonst sobald der Letzte geht */
  async function release(roomId) {
    if (!rooms[roomId]) return;
    delete st(roomId).keep; save();
    await sweep();
  }

  const waiting = (id, now = Date.now()) => (state[id]?.keep || 0) > now;

  /** Leere Räume löschen, deren Wartezeit vorbei ist */
  async function sweep(now = Date.now()) {
    for (const id of Object.keys(rooms)) {
      if (waiting(id, now)) continue;
      const ch = await client.channels.fetch(id).catch(e => e.code === 10003 ? null : undefined);
      if (ch === undefined) continue; // Discord gerade nicht erreichbar
      if (!ch || ch.members.size === 0) { forget(id); await ch?.delete("Lernraum leer").catch(() => {}); }
    }
  }

  // ---------------------------------------------------------------- Aktionen (für Panel und /voice) → Text für die Antwort

  /** Rechte über die Student-Rolle ändern (ihr Verbinden-Recht würde eine Sperre nur für @everyone aushebeln) */
  function everyone(ch, perms) {
    const member = config.roles.member;
    return ch.permissionOverwrites.edit(ranks.isId(member) && ch.guild.roles.cache.has(member) ? member : ch.guild.id, perms);
  }

  const actions = {
    async name(ch, text) {
      const name = String(text).replace(/\s+/g, " ").trim();
      if (!name) return "❌ Der Name ist leer.";
      const last = (renames.get(ch.id) || []).filter(t => Date.now() - t < 10 * 60e3);
      if (last.length >= 2) return `⏳ Discord erlaubt nur 2 Umbenennungen in 10 Minuten. Wieder möglich <t:${Math.ceil((last[0] + 10 * 60e3) / 1000)}:R>.`;
      renames.set(ch.id, [...last, Date.now()]);
      await ch.setName(`📚 ${name}`.slice(0, 90));
      return "✅ Umbenannt.";
    },
    async limit(ch, n) { await ch.setUserLimit(n); st(ch.id).limit = n; return n ? `✅ Maximal ${n} Plätze.` : "✅ Kein Limit mehr."; },
    async lock(ch) { await everyone(ch, { Connect: false }); st(ch.id).locked = true; return "🔒 Gesperrt – nur noch Eingeladene kommen rein."; },
    async unlock(ch) { await everyone(ch, { Connect: true }); st(ch.id).locked = false; return "🔓 Wieder offen."; },
    async hide(ch) {
      // Wer gerade drin ist, soll den Raum weiter sehen
      for (const m of ch.members.values()) if (!m.user.bot && m.id !== rooms[ch.id]) await ch.permissionOverwrites.edit(m.id, { ViewChannel: true, Connect: true });
      await everyone(ch, { ViewChannel: false }); st(ch.id).hidden = true;
      return "🙈 Versteckt – nur Eingeladene, alle im Raum und das Team sehen ihn.";
    },
    async show(ch) { await everyone(ch, { ViewChannel: true }); st(ch.id).hidden = false; return "👁️ Wieder sichtbar."; },
    async invite(ch, target) {
      if (!target || target.user.bot) return "❌ Mitglied nicht gefunden.";
      if (!await known(target)) return `❌ ${target} hat die Regeln noch nicht akzeptiert oder wurde abgelehnt.`;
      await ch.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true });
      return `✅ ${target} darf jetzt rein.`;
    },
    async kick(ch, target) {
      if (!target) return "❌ Mitglied nicht gefunden.";
      if (target.id === rooms[ch.id]) return "❌ Der Besitzer kann nicht rausgeworfen werden.";
      if (target.id === client.user.id) return "Mich? 😄";
      if (await ranks.atLeast(target, "mod")) return "❌ Teammitglieder kannst du nicht rauswerfen.";
      await ch.permissionOverwrites.edit(target.id, { Connect: false });
      if (target.voice?.channelId === ch.id) await target.voice.disconnect("Aus Lernraum geworfen").catch(() => {});
      return `👋 ${target} ist raus und gesperrt.`;
    },
    async owner(ch, target) {
      if (!target || target.user.bot) return "❌ Mitglied nicht gefunden.";
      if (!await known(target)) return `❌ ${target} hat die Regeln noch nicht akzeptiert oder wurde abgelehnt.`;
      const old = rooms[ch.id];
      if (old === target.id) return "Der Raum gehört dieser Person schon.";
      await ch.permissionOverwrites.edit(old, { ViewChannel: true, Connect: true, MoveMembers: null, MuteMembers: null, PrioritySpeaker: null }).catch(() => {}); // darf drin bleiben
      await ch.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true, Speak: true, Stream: true, MoveMembers: true, MuteMembers: true, PrioritySpeaker: true });
      rooms[ch.id] = target.id;
      return `👑 ${target} ist jetzt Besitzer.`;
    }
  };
  const known = async m => m.roles.cache.has(config.roles.member) || ranks.atLeast(m, "mod");

  async function act(ch, name, value) {
    const text = await actions[name](ch, value).catch(e => `❌ ${e.message}`);
    save();
    return text;
  }

  // ---------------------------------------------------------------- Bedienung

  async function handle(i) {
    const mine = i.customId?.startsWith("room:");
    if (!mine && !(i.isChatInputCommand() && i.commandName === "voice")) return false;
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    const ch = mine ? i.channel : i.member.voice?.channel, owner = ch && rooms[ch.id];
    if (!owner) return reply(mine ? "❌ Diesen Lernraum gibt es nicht mehr." : "❌ Du musst in deinem eigenen Lernraum sein.");
    const what = mine ? i.customId.split(":")[1] : i.options.getSubcommand();
    // Besitzer weg? Dann darf übernehmen, wer im Raum sitzt
    const takeOver = owner !== i.user.id && !ch.members.has(owner) && ch.members.has(i.user.id);
    if (owner !== i.user.id && !await ranks.atLeast(i.member, "mod") && !(takeOver && ["owner", "newowner"].includes(what))) {
      return reply(`❌ Der Raum gehört <@${owner}>.${takeOver ? " Er ist nicht mehr da – mit **👑 Übergeben** kannst du ihn übernehmen." : ""}`);
    }

    if (!mine) {
      if (what === "uebergeben" && takeOver && i.options.getMember("mitglied")?.id !== i.user.id && !await ranks.atLeast(i.member, "mod")) return reply("❌ Du kannst den Raum nur selbst übernehmen.");
      const [name, value] = { panel: [], name: ["name", i.options.getString("name")], limit: ["limit", i.options.getInteger("anzahl")], sperren: ["lock"], entsperren: ["unlock"],
        einladen: ["invite", i.options.getMember("mitglied")], rauswerfen: ["kick", i.options.getMember("mitglied")], uebergeben: ["owner", i.options.getMember("mitglied")] }[what];
      await i.deferReply({ flags: 64 });
      const text = name ? await act(ch, name, value) : "✅ Panel ist im Chat deines Lernraums.";
      await refresh(ch, !name).catch(e => errors.log("Lernraum-Panel", e));
      return i.editReply({ content: text, allowedMentions: { parse: [] } });
    }

    if (what === "name" && i.isButton()) {
      await i.showModal(new ModalBuilder().setCustomId("room:name").setTitle("Lernraum umbenennen").addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId("name").setLabel("Neuer Name").setPlaceholder("z. B. Datenbanken üben").setStyle(TextInputStyle.Short).setMaxLength(40).setRequired(true))));
      return true;
    }
    if (what === "timer") return ctx.modules.uni.startTimer(i);
    if (what === "owner") {
      if (takeOver) { await i.deferUpdate(); const text = await act(ch, "owner", i.member); await i.editReply(panel(ch)); return i.followUp({ content: text, flags: 64, allowedMentions: { parse: [] } }); }
      return i.reply({ content: "Wer soll den Raum bekommen?", flags: 64, components: [new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId("room:newowner").setPlaceholder("👑 Neuer Besitzer …"))] });
    }
    await i.deferUpdate();
    const member = async id => i.guild.members.fetch(id).catch(() => null);
    if (what === "newowner") {
      if (takeOver && i.values[0] !== i.user.id && !await ranks.atLeast(i.member, "mod")) return i.editReply({ content: "❌ Du kannst den Raum nur selbst übernehmen.", components: [] });
      const text = await act(ch, "owner", await member(i.values[0]));
      await refresh(ch).catch(e => errors.log("Lernraum-Panel", e));
      return i.editReply({ content: text, components: [], allowedMentions: { parse: [] } });
    }
    const texts = [];
    if (what === "invite") for (const id of i.values) texts.push(await act(ch, "invite", await member(id)));
    else if (what === "kick") texts.push(await act(ch, "kick", await member(i.values[0])));
    else if (what === "limit") texts.push(await act(ch, "limit", Number(i.values[0])));
    else if (what === "name") texts.push(await act(ch, "name", i.fields.getTextInputValue("name")));
    else if (["lock", "unlock", "hide", "show"].includes(what)) texts.push(await act(ch, what));
    await i.editReply(panel(ch));
    await i.followUp({ content: texts.join("\n") || "❌ Unbekannte Einstellung.", flags: 64, allowedMentions: { parse: [] } });
    return true;
  }

  return {
    commands, handle, create, openRoom, admit, revoke, release, sweep,
    events: {
      [Events.VoiceStateUpdate]: async (before, after) => {
        if (after.channelId && after.channelId === config.channels.tempVoiceCreate && before.channelId !== after.channelId && after.member && !after.member.user.bot) await create(after.member, after.channel);
        if (before.channelId && rooms[before.channelId] && before.channel && before.channel.members.size === 0 && !waiting(before.channelId)) {
          const ch = before.channel;
          forget(ch.id);
          await ch.delete("Lernraum leer").catch(() => {});
        }
      },
      [Events.ChannelDelete]: ch => { if (rooms[ch.id]) forget(ch.id); }
    },
    ready() {
      const run = () => sweep().catch(e => errors.log("Lernräume", e));
      setInterval(run, 60e3);
      return run();
    }
  };
};
