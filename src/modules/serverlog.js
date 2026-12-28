// Server-Log: Beitritte, Austritte, gelöschte und bearbeitete Nachrichten → channels.modLog (nur Moderator+ sieht ihn)
"use strict";
const { Events } = require("discord.js");

module.exports = ({ client, config, util }) => {
  async function log(title, text, color, thumb) {
    const ch = await util.channel(client, config.channels.modLog);
    if (ch) await ch.send({ embeds: [util.embed(title, text.slice(0, 4000)).setColor(color).setThumbnail(thumb || null)], allowedMentions: { parse: [] } }).catch(() => {});
  }
  const ours = guild => guild?.id === config.guildId;
  const quote = s => util.clean(s || "(kein Text)").slice(0, 1500);

  return {
    events: {
      [Events.GuildMemberAdd]: m => {
        if (!ours(m.guild)) return;
        const young = Date.now() - m.user.createdTimestamp < 7 * 86400e3;
        return log("📥 Beigetreten", `${m} (${m.user.tag})\nAccount erstellt <t:${Math.floor(m.user.createdTimestamp / 1000)}:R>${young ? " ⚠️ **sehr neu**" : ""}`, 0x2ecc71, m.user.displayAvatarURL());
      },
      [Events.GuildMemberRemove]: m => ours(m.guild) && log("📤 Verlassen", `${m.user} (${m.user.tag})${m.joinedTimestamp ? `\nWar dabei seit <t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : ""}`, 0x95a5a6, m.user.displayAvatarURL()),
      [Events.MessageDelete]: msg => {
        if (util.quiet.delete(msg.id)) return; // von /autodelete
        if (!ours(msg.guild) || msg.partial || msg.author?.bot) return;
        return log("🗑️ Nachricht gelöscht", `Von ${msg.author} in ${msg.channel}\n\n${quote(msg.content)}${msg.attachments.size ? `\n📎 ${msg.attachments.size} Anhang/Anhänge` : ""}`, 0xe74c3c);
      },
      [Events.MessageBulkDelete]: msgs => { for (const id of msgs.keys()) util.quiet.delete(id); },
      [Events.MessageUpdate]: (before, after) => {
        if (!ours(after.guild) || before.partial || after.author?.bot || before.content === after.content) return;
        return log("✏️ Nachricht bearbeitet", `Von ${after.author} in ${after.channel} – [zur Nachricht](${after.url})\n\n**Vorher:** ${quote(before.content)}\n\n**Nachher:** ${quote(after.content)}`, 0x3498db);
      }
    }
  };
};
