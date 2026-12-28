// Backup: /backup erstellen sichert Rollen, Kategorien, Kanäle und Rechte als JSON (Datei in die DM + gespeichert).
// /backup wiederherstellen legt fehlende Rollen/Kanäle neu an und setzt Rechte & Reihenfolge zurück – nach Bestätigung.
// Nichts wird gelöscht. Automatisch: täglich ein Backup (die letzten 7 bleiben). Nur Administratoren.
"use strict";
const fs = require("fs");
const path = require("path");
const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, OverwriteType } = require("discord.js");

const DIR = path.join(__dirname, "..", "..", "backups");

module.exports = ({ client, config, util }) => {
  const commands = [
    new SlashCommandBuilder().setName("backup").setDescription("Server-Backup (Rollen, Kanäle, Rechte) – nur Admins")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
      .addSubcommand(s => s.setName("erstellen").setDescription("Jetzt sichern"))
      .addSubcommand(s => s.setName("liste").setDescription("Gespeicherte Backups"))
      .addSubcommand(s => s.setName("wiederherstellen").setDescription("Fehlendes wiederherstellen (löscht nichts)")
        .addStringOption(o => o.setName("datei").setDescription("Name aus /backup liste (leer = neuestes)"))
        .addAttachmentOption(o => o.setName("upload").setDescription("…oder eine Backup-Datei hochladen")))
  ];

  async function snapshot(guild) {
    await guild.roles.fetch();
    await guild.channels.fetch();
    const roles = guild.roles.cache.filter(r => !r.managed).sort((a, b) => b.position - a.position).map(r => ({
      id: r.id, name: r.name, color: r.colors?.primaryColor ?? r.color, color2: r.colors?.secondaryColor ?? null, hoist: r.hoist, mentionable: r.mentionable,
      permissions: r.permissions.bitfield.toString(), position: r.position, everyone: r.id === guild.id, icon: r.unicodeEmoji || null
    }));
    const roleName = id => guild.roles.cache.get(id)?.name;
    const channels = guild.channels.cache.filter(c => !c.isThread()).sort((a, b) => a.rawPosition - b.rawPosition).map(c => ({
      id: c.id, name: c.name, type: c.type, parent: c.parent?.name || null, position: c.rawPosition, topic: c.topic || null, nsfw: !!c.nsfw,
      userLimit: c.userLimit || 0, rateLimit: c.rateLimitPerUser || 0,
      overwrites: c.permissionOverwrites.cache.filter(o => o.type === OverwriteType.Role).map(o => ({
        role: o.id === guild.id ? "@everyone" : roleName(o.id), allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })).filter(o => o.role)
    }));
    return { guild: guild.name, at: Date.now(), roles, channels };
  }

  function saveFile(data) {
    fs.mkdirSync(DIR, { recursive: true });
    const name = `backup-${new Date(data.at).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
    fs.writeFileSync(path.join(DIR, name), JSON.stringify(data, null, 1));
    const files = fs.readdirSync(DIR).filter(f => f.endsWith(".json")).sort();
    while (files.length > 7) fs.unlinkSync(path.join(DIR, files.shift()));
    return name;
  }

  async function restore(guild, data) {
    const log = [];
    await guild.roles.fetch();
    await guild.channels.fetch();
    // Rollen
    const byName = new Map(guild.roles.cache.map(r => [r.name, r]));
    for (const r of [...data.roles].reverse()) {
      if (r.everyone) {
        await guild.roles.everyone.setPermissions(BigInt(r.permissions)).catch(() => {});
        continue;
      }
      if (byName.has(r.name)) continue;
      const role = await guild.roles.create({ name: r.name, colors: { primaryColor: r.color || 0, ...(r.color2 ? { secondaryColor: r.color2 } : {}) },
        hoist: r.hoist, mentionable: r.mentionable, permissions: BigInt(r.permissions), reason: "Backup wiederherstellen" })
        .catch(() => guild.roles.create({ name: r.name, colors: { primaryColor: r.color || 0 }, hoist: r.hoist, permissions: BigInt(r.permissions) }).catch(() => null));
      if (role) { byName.set(r.name, role); log.push(`🎭 Rolle neu: ${r.name}`); }
    }
    // Reihenfolge der Rollen (soweit der Bot darf)
    const me = await guild.members.fetchMe();
    const order = data.roles.filter(r => !r.everyone).map(r => byName.get(r.name)).filter(r => r && r.editable && r.position < me.roles.highest.position);
    const slots = order.map(r => r.position).sort((a, b) => b - a);
    await guild.roles.setPositions(order.map((r, k) => ({ role: r.id, position: slots[k] }))).catch(() => {});

    // Kanäle
    const overwrites = c => c.overwrites.map(o => ({ id: o.role === "@everyone" ? guild.id : byName.get(o.role)?.id, allow: BigInt(o.allow), deny: BigInt(o.deny) })).filter(o => o.id);
    const find = (name, type) => guild.channels.cache.find(c => c.name === name && c.type === type);
    for (const c of data.channels.filter(x => x.type === ChannelType.GuildCategory)) {
      let ch = find(c.name, c.type);
      if (!ch) { ch = await guild.channels.create({ name: c.name, type: c.type, permissionOverwrites: overwrites(c) }).catch(() => null); if (ch) log.push(`📁 Kategorie neu: ${c.name}`); }
      else await ch.permissionOverwrites.set(overwrites(c)).catch(() => {});
    }
    await guild.channels.fetch();
    for (const c of data.channels.filter(x => x.type !== ChannelType.GuildCategory)) {
      const parent = c.parent ? find(c.parent, ChannelType.GuildCategory) : null;
      let ch = find(c.name, c.type);
      if (!ch) {
        ch = await guild.channels.create({ name: c.name, type: c.type, parent: parent?.id, topic: c.topic || undefined, nsfw: c.nsfw,
          userLimit: c.userLimit || undefined, rateLimitPerUser: c.rateLimit || undefined, permissionOverwrites: overwrites(c) }).catch(() => null);
        if (ch) log.push(`${c.type === ChannelType.GuildVoice ? "🔊" : "#"} Kanal neu: ${c.name}`);
      } else await ch.permissionOverwrites.set(overwrites(c)).catch(() => {});
    }
    return log;
  }

  const pending = new Map(); // userId → data

  async function handle(i) {
    if (i.isButton() && (i.customId === "backup:restore" || i.customId === "backup:cancel")) {
      const data = pending.get(i.user.id);
      pending.delete(i.user.id);
      if (i.customId === "backup:cancel" || !data) return i.update({ content: "Abgebrochen.", components: [], embeds: [] });
      await i.update({ content: "⏳ Stelle wieder her … das kann ein paar Minuten dauern.", components: [], embeds: [] });
      const log = await restore(i.guild, data);
      return i.editReply({ content: null, embeds: [util.embed("♻️ Backup wiederhergestellt",
        (log.length ? log.join("\n") : "Alles war schon da – nur Rechte und Reihenfolge wurden zurückgesetzt.").slice(0, 4000))] });
    }
    if (!i.isChatInputCommand() || i.commandName !== "backup") return false;
    if (!i.memberPermissions?.has(P.Administrator)) return i.reply({ content: "❌ Nur Administratoren.", flags: 64 });
    const sub = i.options.getSubcommand();
    if (sub === "erstellen") {
      await i.deferReply({ flags: 64 });
      const data = await snapshot(i.guild);
      const name = saveFile(data);
      const file = new AttachmentBuilder(Buffer.from(JSON.stringify(data, null, 1)), { name });
      await i.user.send({ content: `💾 Backup von **${i.guild.name}** (${data.roles.length} Rollen, ${data.channels.length} Kanäle) – gut aufbewahren!`, files: [file] }).catch(() => {});
      return i.editReply(`💾 Backup **${name}** gespeichert: ${data.roles.length} Rollen, ${data.channels.length} Kanäle. Eine Kopie ist in deinen DMs.`);
    }
    if (sub === "liste") {
      const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith(".json")).sort().reverse() : [];
      return i.reply({ content: files.length ? files.map(f => `• \`${f}\``).join("\n") : "Noch keine Backups.", flags: 64 });
    }
    // wiederherstellen
    let data;
    const up = i.options.getAttachment("upload");
    try {
      if (up) data = await (await fetch(up.url)).json();
      else {
        const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith(".json")).sort() : [];
        const name = i.options.getString("datei") || files.at(-1);
        if (!name || !files.includes(name)) return i.reply({ content: "Backup nicht gefunden – siehe `/backup liste`.", flags: 64 });
        data = JSON.parse(fs.readFileSync(path.join(DIR, name), "utf8"));
      }
      if (!Array.isArray(data.roles) || !Array.isArray(data.channels)) throw new Error("kein Backup");
    } catch { return i.reply({ content: "❌ Das ist keine gültige Backup-Datei.", flags: 64 }); }
    pending.set(i.user.id, data);
    return i.reply({ flags: 64, embeds: [util.embed("♻️ Backup wiederherstellen?", [
      `Stand: <t:${Math.floor(data.at / 1000)}:f> · ${data.roles.length} Rollen · ${data.channels.length} Kanäle`, "",
      "• Fehlende Rollen, Kategorien und Kanäle werden **neu angelegt**",
      "• Rechte der Kanäle und die Rollen-Reihenfolge werden auf den Stand des Backups **zurückgesetzt**",
      "• Es wird **nichts gelöscht** – auch keine Nachrichten (die sind nicht im Backup)"].join("\n"))],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("backup:restore").setLabel("Wiederherstellen").setEmoji("♻️").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("backup:cancel").setLabel("Abbrechen").setStyle(ButtonStyle.Secondary))] });
  }

  return {
    commands, handle, snapshot, saveFile,
    ready() {
      // tägliches Auto-Backup
      const auto = async () => {
        const guild = client.guilds.cache.get(config.guildId);
        if (!guild) return;
        const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith(".json")).sort() : [];
        const last = files.length ? fs.statSync(path.join(DIR, files.at(-1))).mtimeMs : 0;
        if (Date.now() - last > 23 * 3600e3) saveFile(await snapshot(guild));
      };
      setTimeout(() => auto().catch(() => {}), 60_000);
      setInterval(() => auto().catch(() => {}), 3600e3);
    }
  };
};
