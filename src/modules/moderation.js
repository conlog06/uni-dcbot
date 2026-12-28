// Moderation & Infos: /ban /unban /kick /timeout /timeout-ende /ankuendigung /userinfo /serverinfo /hilfe
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require("discord.js");

module.exports = ({ client, config, util }) => {
  const cmd = (name, text, perm) => {
    const c = new SlashCommandBuilder().setName(name).setDescription(text).setDMPermission(false);
    return perm ? c.setDefaultMemberPermissions(perm) : c;
  };
  const who = o => o.setName("mitglied").setDescription("Wer?").setRequired(true);
  const why = o => o.setName("grund").setDescription("Grund").setRequired(true).setMaxLength(300);

  const commands = [
    cmd("ban", "Mitglied bannen", P.BanMembers).addUserOption(who).addStringOption(why)
      .addIntegerOption(o => o.setName("nachrichten").setDescription("Nachrichten der letzten X Tage löschen (0–7)").setMinValue(0).setMaxValue(7)),
    cmd("unban", "Bann aufheben", P.BanMembers).addStringOption(o => o.setName("id").setDescription("Discord-ID der Person").setRequired(true)),
    cmd("kick", "Mitglied kicken", P.KickMembers).addUserOption(who).addStringOption(why),
    cmd("timeout", "Mitglied stummschalten", P.ModerateMembers).addUserOption(who)
      .addStringOption(o => o.setName("dauer").setDescription("z. B. 10m, 2h, 1d (max. 28d)").setRequired(true)).addStringOption(why),
    cmd("timeout-ende", "Timeout aufheben", P.ModerateMembers).addUserOption(who),
    cmd("ankuendigung", "Ankündigung posten", P.Administrator)
      .addRoleOption(o => o.setName("ping").setDescription("Welche Rolle pingen? (leer = niemand)"))
      .addAttachmentOption(o => o.setName("bild").setDescription("Bild unter dem Text")),
    cmd("userinfo", "Infos zu einem Mitglied").addUserOption(o => o.setName("mitglied").setDescription("Wer? (leer = du)")),
    cmd("serverinfo", "Infos zum Server"),
    cmd("hilfe", "Was kann der Bot?")
  ];
  const NEED = { ban: P.BanMembers, unban: P.BanMembers, kick: P.KickMembers, timeout: P.ModerateMembers, "timeout-ende": P.ModerateMembers, ankuendigung: P.Administrator };
  const drafts = new Map(); // userId → { ping, image }

  async function log(text, color) {
    const ch = await util.channel(client, config.channels.modLog);
    if (ch) await ch.send({ embeds: [util.embed("🛡️ Moderation", text).setColor(color)], allowedMentions: { parse: [] } }).catch(() => {});
  }

  function duration(s) {
    const m = /^(\d+)\s*(m|h|d)$/i.exec(s.trim());
    return m ? Number(m[1]) * { m: 60e3, h: 3600e3, d: 86400e3 }[m[2].toLowerCase()] : null;
  }

  /** Darf i.member gegen target vorgehen? → Fehlermeldung oder null */
  function blocked(i, target) {
    if (target.id === i.user.id) return "Dich selbst? 😄";
    if (target.id === i.guild.ownerId) return "❌ Der Server-Owner ist geschützt.";
    if (i.user.id !== i.guild.ownerId && target.roles.highest.comparePositionTo(i.member.roles.highest) >= 0) return "❌ Die Person steht auf derselben Stufe oder über dir.";
    return null;
  }

  async function handle(i) {
    if (i.isModalSubmit() && i.customId === "news:post") {
      if (!i.memberPermissions?.has(P.Administrator)) return i.reply({ content: "❌ Nur Admins.", flags: 64 });
      const done = await util.later(i);
      const d = drafts.get(i.user.id) || {};
      drafts.delete(i.user.id);
      const ch = await util.channel(client, config.channels.news);
      if (!ch) return done("❌ Kein Ankündigungskanal – zuerst `/setup` ausführen.");
      const e = util.embed(i.fields.getTextInputValue("titel"), i.fields.getTextInputValue("text"));
      if (d.image) e.setImage(d.image);
      const all = d.ping === i.guildId;
      const msg = await ch.send({ content: d.ping ? (all ? "@everyone" : `<@&${d.ping}>`) : undefined, embeds: [e],
        allowedMentions: all ? { parse: ["everyone"] } : { roles: d.ping ? [d.ping] : [] } });
      return done(`✅ Gepostet: ${msg.url}`);
    }
    if (!i.isChatInputCommand() || !commands.some(c => c.name === i.commandName)) return false;
    const name = i.commandName;
    if (NEED[name] && !i.memberPermissions?.has(NEED[name])) return i.reply({ content: "❌ Dafür fehlt dir das Recht.", flags: 64 });
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });

    if (name === "ankuendigung") {
      drafts.set(i.user.id, { ping: i.options.getRole("ping")?.id, image: i.options.getAttachment("bild")?.url });
      await i.showModal(new ModalBuilder().setCustomId("news:post").setTitle("Ankündigung").addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("titel").setLabel("Titel").setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(true)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("text").setLabel("Text").setStyle(TextInputStyle.Paragraph).setMaxLength(3900).setRequired(true))));
      return true;
    }
    if (name === "hilfe") {
      return i.reply({ flags: 64, embeds: [util.embed(`🤖 ${config.brand.name}`, [
        "**📅 Klausuren** – `/klausur import` (Foto vom Plan) · `/klausur eintragen` · `/klausur liste`",
        "**📆 Lerntermine** – erstellen über das Panel oder mit `/termine hinzufuegen`",
        "**⏱️ Lernen** – `/lernen start` · `/lernen stopp` · `/lernen stand`",
        "**🔊 Eigener Lernraum** – „➕ Lernraum erstellen“ betreten und im Chat des Raums das Panel benutzen",
        "**🗳️ Abstimmen** – `/umfrage`",
        "**ℹ️ Infos** – `/userinfo` · `/serverinfo`"].join("\n"))] });
    }
    if (name === "serverinfo") {
      const g = i.guild, n = t => g.channels.cache.filter(c => t.includes(c.type)).size;
      return i.reply({ embeds: [util.embed(g.name).setThumbnail(g.iconURL({ size: 256 })).addFields(
        { name: "👥 Mitglieder", value: String(g.memberCount), inline: true }, { name: "💎 Boosts", value: String(g.premiumSubscriptionCount || 0), inline: true },
        { name: "👑 Owner", value: `<@${g.ownerId}>`, inline: true }, { name: "💬 Textkanäle", value: String(n([0, 5])), inline: true },
        { name: "🔊 Sprachkanäle", value: String(n([2])), inline: true }, { name: "📅 Erstellt", value: `<t:${Math.floor(g.createdTimestamp / 1000)}:D>`, inline: true })],
        allowedMentions: { parse: [] } });
    }
    if (name === "unban") {
      const id = i.options.getString("id").trim();
      if (!/^\d{15,}$/.test(id)) return reply("❌ Das ist keine Discord-ID.");
      const done = await util.later(i);
      const ok = await i.guild.members.unban(id, `von ${i.user.tag}`).then(() => true, () => false);
      if (ok) await log(`🔓 ${i.user} hat <@${id}> entbannt.`, 0x2ecc71);
      return done(ok ? `🔓 <@${id}> ist entbannt.` : "❌ Diese Person ist nicht gebannt.");
    }

    const user = i.options.getUser("mitglied") || i.user, target = i.options.getMember("mitglied") || (user.id === i.user.id ? i.member : null);
    if (name === "userinfo") {
      const e = util.embed(target?.displayName || user.username, `${user}`).setThumbnail(user.displayAvatarURL({ size: 256 })).addFields(
        { name: "Account erstellt", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
        { name: "Beigetreten", value: target?.joinedTimestamp ? `<t:${Math.floor(target.joinedTimestamp / 1000)}:R>` : "nicht auf dem Server", inline: true });
      if (target) e.addFields({ name: "Rollen", value: target.roles.cache.filter(r => r.id !== i.guildId).sort((a, b) => b.position - a.position).map(r => `${r}`).slice(0, 20).join(" ") || "–" });
      return i.reply({ embeds: [e], allowedMentions: { parse: [] } });
    }

    if (target) { const b = blocked(i, target); if (b) return reply(b); }
    if (!target && name !== "ban") return reply("❌ Diese Person ist nicht auf dem Server.");
    const reason = i.options.getString("grund") || "";
    const dm = text => user.send(text).catch(() => {});
    await i.deferReply({ flags: 64 });
    const done = content => i.editReply({ content, allowedMentions: { parse: [] } });
    if (name === "ban") {
      if (target && !target.bannable) return done("❌ Ich kann diese Person nicht bannen – meine Rolle muss höher stehen.");
      if (target) await dm(`🔨 Du wurdest auf **${i.guild.name}** gebannt. Grund: ${reason}`);
      await i.guild.members.ban(user.id, { reason: `${reason} (von ${i.user.tag})`, deleteMessageSeconds: (i.options.getInteger("nachrichten") || 0) * 86400 });
      await log(`🔨 ${i.user} hat ${user} (${user.id}) gebannt.\n> ${util.clean(reason)}`, 0xe74c3c);
      return done(`🔨 ${user} ist gebannt.`);
    }
    if (name === "kick") {
      if (!target.kickable) return done("❌ Ich kann diese Person nicht kicken – meine Rolle muss höher stehen.");
      await dm(`👢 Du wurdest von **${i.guild.name}** gekickt. Grund: ${reason}`);
      await target.kick(`${reason} (von ${i.user.tag})`);
      await log(`👢 ${i.user} hat ${user} (${user.id}) gekickt.\n> ${util.clean(reason)}`, 0xe67e22);
      return done(`👢 ${user} ist gekickt.`);
    }
    if (!target.moderatable) return done("❌ Ich kann diese Person nicht stummschalten – meine Rolle muss höher stehen.");
    if (name === "timeout-ende") {
      await target.timeout(null, `von ${i.user.tag}`);
      await log(`🔊 ${i.user} hat den Timeout von ${user} aufgehoben.`, 0x2ecc71);
      return done(`🔊 Timeout von ${user} aufgehoben.`);
    }
    const ms = duration(i.options.getString("dauer"));
    if (!ms || ms > 28 * 86400e3) return done("❌ Dauer wie `10m`, `2h` oder `1d` (max. 28 Tage).");
    await target.timeout(ms, `${reason} (von ${i.user.tag})`);
    const until = `<t:${Math.floor((Date.now() + ms) / 1000)}:R>`;
    await dm(`🔇 Du bist auf **${i.guild.name}** stummgeschaltet (endet ${until}). Grund: ${reason}`);
    await log(`🔇 ${i.user} hat ${user} stummgeschaltet, endet ${until}.\n> ${util.clean(reason)}`, 0xf1c40f);
    return done(`🔇 ${user} ist stummgeschaltet, endet ${until}.`);
  }

  return { commands, handle };
};
