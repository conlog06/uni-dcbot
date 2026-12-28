// Sicherheit: Raid-Schutz (viele neue Accounts in kurzer Zeit → Server dicht) und Spam-Filter
// (Massen-Erwähnungen, gleiche Nachricht immer wieder – Einladungen/Links/Spam-Tempo macht der Auto-Mod). Team ist ausgenommen.
// /lockdown an|aus (ab Moderator)  ·  Einstellungen: "security": { "raidJoins": 8, "raidSeconds": 30, "lockMinutes": 15, "maxMentions": 5 }
"use strict";
const { SlashCommandBuilder, GuildVerificationLevel, Events } = require("discord.js");

module.exports = ({ client, config, store, util }) => {
  const ranks = require("../ranks")(config);
  const cfg = () => ({ raidJoins: 8, raidSeconds: 30, lockMinutes: 15, maxMentions: 5, ...(config.security || {}) });
  const joins = [];
  const recent = new Map(); // userId → [{ text, at }]
  let lock = store.get("lockdown", null); // { until, level }

  const commands = [
    new SlashCommandBuilder().setName("lockdown").setDescription("Server bei Raid dichtmachen / wieder öffnen (ab Moderator)").setDMPermission(false)
      .addStringOption(o => o.setName("status").setDescription("an oder aus").setRequired(true)
        .addChoices({ name: "an", value: "on" }, { name: "aus", value: "off" }))
  ];

  const logChannel = () => util.channel(client, config.channels.modLog || config.channels.staffAlerts);

  async function setLock(guild, on, why) {
    if (on && lock) return;
    if (!on && !lock) return;
    if (on) {
      lock = { until: Date.now() + cfg().lockMinutes * 60_000, level: guild.verificationLevel };
      await guild.setVerificationLevel(GuildVerificationLevel.VeryHigh, "Raid-Schutz").catch(() => {});
      await guild.disableInvites?.(true).catch(() => {});
    } else {
      await guild.setVerificationLevel(lock.level ?? GuildVerificationLevel.Low, "Raid-Schutz beendet").catch(() => {});
      await guild.disableInvites?.(false).catch(() => {});
      lock = null;
    }
    store.set("lockdown", lock);
    const ch = await logChannel();
    if (ch) await ch.send({ embeds: [util.embed(on ? "🚨 Lockdown aktiv" : "✅ Lockdown beendet", on
      ? `${why}\nEinladungen pausiert, Verifizierungsstufe auf „Sehr hoch“. Endet automatisch <t:${Math.floor(lock.until / 1000)}:R> – oder \`/lockdown aus\`.`
      : why).setColor(on ? 0xe74c3c : 0x2ecc71)] }).catch(() => {});
  }

  async function punish(msg, why, minutes) {
    await msg.delete().catch(() => {});
    if (minutes && msg.member?.moderatable) await msg.member.timeout(minutes * 60_000, `Spam-Filter: ${why}`).catch(() => {});
    const w = await msg.channel.send({ content: `${msg.author}, ${why}${minutes ? ` – ${minutes} Min. Timeout.` : ""}`, allowedMentions: { users: [msg.author.id] } }).catch(() => null);
    if (w) setTimeout(() => w.delete().catch(() => {}), 10_000);
    const ch = await logChannel();
    if (ch) await ch.send({ embeds: [util.embed("🛡️ Spam-Filter", `${msg.author} in ${msg.channel}: ${why}${minutes ? ` (${minutes} Min. Timeout)` : ""}\n\`\`\`${util.clean(msg.content).slice(0, 500)}\`\`\``)],
      allowedMentions: { parse: [] } }).catch(() => {});
  }

  async function onMessage(msg) {
    if (msg.author.bot || !msg.guild || !msg.member) return;
    if (await ranks.atLeast(msg.member, "mod")) return;
    const c = cfg();
    const text = msg.content;
    // Massen-Erwähnungen
    if (msg.mentions.users.size + msg.mentions.roles.size >= c.maxMentions || msg.mentions.everyone) {
      return punish(msg, "bitte keine Massen-Erwähnungen", 10);
    }
    // gleiche Nachricht 4× in 20 Sekunden
    const list = (recent.get(msg.author.id) || []).filter(x => Date.now() - x.at < 20_000);
    list.push({ text: text.toLowerCase().trim(), at: Date.now(), id: msg.id, channel: msg.channel });
    recent.set(msg.author.id, list);
    if (text.length > 3 && list.filter(x => x.text === text.toLowerCase().trim()).length >= 4) {
      for (const x of list) if (x.id !== msg.id) await x.channel.messages.delete(x.id).catch(() => {});
      recent.delete(msg.author.id);
      return punish(msg, "bitte nicht spammen", 5);
    }
  }

  async function onJoin(member) {
    const c = cfg();
    const now = Date.now();
    joins.push({ at: now, young: now - member.user.createdTimestamp < 7 * 86400e3 });
    while (joins.length && now - joins[0].at > c.raidSeconds * 1000) joins.shift();
    if (joins.length >= c.raidJoins) {
      await setLock(member.guild, true, `**${joins.length} Beitritte in ${c.raidSeconds} Sekunden** (${joins.filter(j => j.young).length} Accounts jünger als 7 Tage).`);
    }
  }

  async function handle(i) {
    if (!i.isChatInputCommand() || i.commandName !== "lockdown") return false;
    if (!await ranks.atLeast(i.member, "mod")) return i.reply({ content: "❌ Erst ab Moderator.", flags: 64 });
    const on = i.options.getString("status") === "on";
    await setLock(i.guild, on, on ? `Manuell von ${i.user}.` : `Beendet von ${i.user}.`);
    return i.reply({ content: on ? "🚨 Lockdown an." : "✅ Lockdown aus.", flags: 64 });
  }

  return {
    commands, handle,
    events: { [Events.MessageCreate]: onMessage, [Events.GuildMemberAdd]: onJoin },
    ready() {
      setInterval(async () => {
        if (lock && lock.until <= Date.now()) {
          const guild = await client.guilds.fetch(config.guildId).catch(() => null);
          if (guild) await setLock(guild, false, "Automatisch nach Ablauf beendet.");
        }
      }, 60_000);
    }
  };
};
