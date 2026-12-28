// Eigene Sprachkanäle: Wer „➕ Lernraum erstellen“ betritt, bekommt einen eigenen Kanal (wird gelöscht, sobald er leer ist).
// Der Besitzer steuert ihn mit /voice (Name, Limit, sperren, einladen, rauswerfen, übergeben).
// Den Kanal „➕ Lernraum erstellen“ legt /setup an.
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, Events } = require("discord.js");

module.exports = ({ client, config, store, util }) => {
  const ranks = require("../ranks")(config);
  const rooms = store.get("tempVoice", {}); // channelId → ownerId
  const save = () => store.set("tempVoice", rooms);

  const commands = [
    new SlashCommandBuilder().setName("voice").setDescription("Deinen eigenen Sprachkanal steuern").setDMPermission(false)
      .addSubcommand(s => s.setName("name").setDescription("Umbenennen").addStringOption(o => o.setName("name").setDescription("Neuer Name").setRequired(true).setMaxLength(40)))
      .addSubcommand(s => s.setName("limit").setDescription("Platzbegrenzung (0 = keine)").addIntegerOption(o => o.setName("anzahl").setDescription("0–99").setRequired(true).setMinValue(0).setMaxValue(99)))
      .addSubcommand(s => s.setName("sperren").setDescription("Nur noch Eingeladene können rein"))
      .addSubcommand(s => s.setName("entsperren").setDescription("Wieder für alle offen"))
      .addSubcommand(s => s.setName("einladen").setDescription("Jemanden reinlassen (auch wenn gesperrt)").addUserOption(o => o.setName("mitglied").setDescription("Wer?").setRequired(true)))
      .addSubcommand(s => s.setName("rauswerfen").setDescription("Jemanden rauswerfen und aussperren").addUserOption(o => o.setName("mitglied").setDescription("Wer?").setRequired(true)))
      .addSubcommand(s => s.setName("uebergeben").setDescription("Kanal an jemand anderen übergeben").addUserOption(o => o.setName("mitglied").setDescription("Wer?").setRequired(true)))
  ];

  async function create(member, lobby) {
    const name = `📚 Lernraum ${member.displayName}`.slice(0, 90);
    const ch = await member.guild.channels.create({
      name, type: ChannelType.GuildVoice, parent: lobby.parentId, bitrate: lobby.bitrate,
      permissionOverwrites: [
        ...lobby.parent ? lobby.parent.permissionOverwrites.cache.map(o => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })) : [],
        { id: member.id, allow: [P.ViewChannel, P.Connect, P.Speak, P.Stream, P.ManageChannels, P.MoveMembers, P.MuteMembers, P.PrioritySpeaker] },
        { id: client.user.id, allow: [P.ViewChannel, P.Connect, P.ManageChannels, P.MoveMembers, P.ManageRoles] }
      ], reason: `Eigener Kanal für ${member.user.tag}`
    }).catch(e => { console.warn("Eigener Sprachkanal:", e.message); return null; });
    if (!ch) return;
    rooms[ch.id] = member.id;
    save();
    await member.voice.setChannel(ch).catch(() => {});
    await ch.send({ embeds: [util.embed("📚 Dein eigener Lernraum", [
      `${member}, das ist dein Kanal. Steuern mit **/voice**:`,
      "`/voice name` · `/voice limit` · `/voice sperren` · `/voice entsperren`",
      "`/voice einladen` · `/voice rauswerfen` · `/voice uebergeben`",
      "> Der Kanal verschwindet, sobald er leer ist."].join("\n"))], allowedMentions: { users: [member.id] } }).catch(() => {});
  }

  /** Auf-/zusperren über die Student-Rolle (ihr Verbinden-Recht würde eine Sperre nur für @everyone aushebeln) */
  function setOpen(ch, open) {
    const member = config.roles.member;
    const id = ranks.isId(member) && ch.guild.roles.cache.has(member) ? member : ch.guild.id;
    return ch.permissionOverwrites.edit(id, { Connect: open });
  }

  async function handle(i) {
    if (!i.isChatInputCommand()) return false;
    if (i.commandName !== "voice") return false;
    const ch = i.member.voice?.channel;
    const owner = ch ? rooms[ch.id] : null;
    if (!ch || !owner) return i.reply({ content: "❌ Du musst in deinem eigenen Sprachkanal sein.", flags: 64 });
    const isMod = await ranks.atLeast(i.member, "mod");
    if (owner !== i.user.id && !isMod) {
      // Besitzer weg? Dann darf man übernehmen
      if (!ch.members.has(owner) && i.options.getSubcommand() === "uebergeben" && i.options.getUser("mitglied").id === i.user.id) { /* weiter */ }
      else return i.reply({ content: `❌ Der Kanal gehört <@${owner}>.`, flags: 64, allowedMentions: { parse: [] } });
    }
    const sub = i.options.getSubcommand();
    const target = i.options.getMember?.("mitglied") || null;
    const done = text => i.reply({ content: text, flags: 64, allowedMentions: { parse: [] } });
    try {
      switch (sub) {
        case "name": await ch.setName(`📚 ${i.options.getString("name")}`.slice(0, 90)); return done("✅ Umbenannt. (Discord erlaubt 2 Umbenennungen pro 10 Minuten.)");
        case "limit": await ch.setUserLimit(i.options.getInteger("anzahl")); return done("✅ Limit gesetzt.");
        case "sperren": await setOpen(ch, false); return done("🔒 Gesperrt – nur noch Eingeladene kommen rein.");
        case "entsperren": await setOpen(ch, true); return done("🔓 Wieder offen.");
        case "einladen":
          if (!target) return done("Mitglied nicht gefunden.");
          if (!target.roles.cache.has(config.roles.member) && !await ranks.atLeast(target, "mod")) return done("❌ Diese Person ist noch nicht freigeschaltet.");
          await ch.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true });
          return done(`✅ ${target} darf jetzt rein.`);
        case "rauswerfen":
          if (!target) return done("Mitglied nicht gefunden.");
          if (target.id === owner) return done("Dich selbst? 😄");
          await ch.permissionOverwrites.edit(target.id, { Connect: false });
          if (target.voice?.channelId === ch.id) await target.voice.disconnect("Aus eigenem Kanal geworfen").catch(() => {});
          return done(`👋 ${target} ist raus und gesperrt.`);
        case "uebergeben":
          if (!target || target.user.bot) return done("Mitglied nicht gefunden.");
          if (!target.roles.cache.has(config.roles.member) && !await ranks.atLeast(target, "mod")) return done("❌ Diese Person ist noch nicht freigeschaltet.");
          await ch.permissionOverwrites.delete(owner).catch(() => {});
          await ch.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true, Speak: true, ManageChannels: true, MoveMembers: true, MuteMembers: true });
          rooms[ch.id] = target.id; save();
          return done(`✅ ${target} ist jetzt Besitzer.`);
      }
    } catch (e) { return done(`❌ ${e.message}`); }
    return false;
  }

  return {
    commands, handle,
    events: {
      [Events.VoiceStateUpdate]: async (before, after) => {
        if (after.channelId && after.channelId === config.channels.tempVoiceCreate && after.member && !after.member.user.bot) await create(after.member, after.channel);
        if (before.channelId && rooms[before.channelId] && before.channel && before.channel.members.size === 0) {
          delete rooms[before.channelId]; save();
          await before.channel.delete("Eigener Kanal leer").catch(() => {});
        }
      },
      [Events.ChannelDelete]: ch => { if (rooms[ch.id]) { delete rooms[ch.id]; save(); } }
    },
    async ready() {
      for (const id of Object.keys(rooms)) {
        const ch = await client.channels.fetch(id).catch(() => null);
        if (!ch || ch.members?.size === 0) { await ch?.delete("Eigener Kanal leer").catch(() => {}); delete rooms[id]; }
      }
      save();
    }
  };
};
