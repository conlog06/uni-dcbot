// Zugang: „Regeln akzeptieren“ gibt sofort die Rolle 🎓 Student. Owner und Administratoren sehen jeden Neuen in
// channels.approvals und können ihn nachträglich ablehnen: Rolle weg, und er kommt erst wieder rein, wenn ihn ein Admin freischaltet.
// Von Hand: /student freischalten|entfernen|offen
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, ButtonBuilder, ButtonStyle, Events } = require("discord.js");

module.exports = ctx => {
  const { client, config, store, util } = ctx;
  const ranks = require("../ranks")(config);
  const requests = store.get("joinRequests", {}); // userId → { at, created, tag, channel, message } (noch nicht geprüft) oder { rejected: Zeitpunkt } (gesperrt)
  const save = () => store.set("joinRequests", requests);
  const isAdmin = i => i.guild.ownerId === i.user.id || !!i.memberPermissions?.has(P.Administrator);
  const isStudent = m => ranks.isId(config.roles.member) && !!m?.roles?.cache.has(config.roles.member);

  const who = o => o.setName("mitglied").setDescription("Wer?").setRequired(true);
  const commands = [
    new SlashCommandBuilder().setName("student").setDescription("Zugang zum Server verwalten (nur Owner/Admins)")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
      .addSubcommand(s => s.setName("freischalten").setDescription("Jemanden (wieder) reinlassen").addUserOption(who))
      .addSubcommand(s => s.setName("entfernen").setDescription("Zugang nehmen und sperren").addUserOption(who))
      .addSubcommand(s => s.setName("offen").setDescription("Wer ist neu und noch nicht geprüft?"))
  ];

  function card(id, r, result) {
    const e = util.embed(result ? result.title : "🛂 Neu dabei", [
      `<@${id}>${r.tag ? ` (${util.clean(r.tag)})` : ""} hat die Regeln akzeptiert.`,
      r.created ? `**Discord-Account:** erstellt <t:${Math.floor(r.created / 1000)}:R>${r.at - r.created < 7 * 86400e3 ? " ⚠️ **sehr neu**" : ""}` : "",
      result ? `\n${result.text}` : "\n> Hat die Rolle 🎓 Student schon. Kennst du die Person nicht, klick auf **Ablehnen**, dann ist sie wieder raus."].filter(Boolean).join("\n"));
    if (result) e.setColor(result.color);
    return { embeds: [e], allowedMentions: { parse: [] }, components: result ? [] : [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`join:ok:${id}`).setLabel("Passt").setEmoji("✅").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`join:no:${id}`).setLabel("Ablehnen").setEmoji("✖️").setStyle(ButtonStyle.Danger))] };
  }

  const RESULT = {
    ok: by => ({ title: "✅ Bestätigt", text: `Bestätigt von ${by}`, color: 0x2ecc71 }),
    no: by => ({ title: "✖️ Abgelehnt", text: `Abgelehnt von ${by}. Wieder reinlassen: \`/student freischalten\``, color: 0xe74c3c }),
    left: () => ({ title: "👋 Erledigt", text: "Hat den Server verlassen.", color: 0x777777 })
  };

  /** Anfrage-Nachricht auf „erledigt“ setzen */
  async function close(id, r, result) {
    if (!r?.message) return;
    const ch = await util.channel(client, r.channel);
    const msg = ch && await ch.messages.fetch(r.message).catch(() => null);
    if (msg) await msg.edit(card(id, r, result)).catch(() => {});
  }

  /** Rolle geben und im Chat begrüßen → true, wenn es geklappt hat */
  async function admit(member, why) {
    if (!await member.roles.add(config.roles.member, why).then(() => true, () => false)) return false;
    await ctx.modules.community.welcome(member).catch(e => ctx.errors.log("Willkommen", e));
    return true;
  }

  /** Rolle nehmen und sperren → true, wenn es geklappt hat */
  async function reject(member, by) {
    // Immer entfernen, nicht erst nachsehen: Der Zwischenspeicher kann die Rolle noch nicht kennen
    if (!await member.roles.remove(config.roles.member, `Abgelehnt von ${by.tag}`).then(() => true, () => false)) return false;
    requests[member.id] = { rejected: Date.now() }; save();
    if (member.voice?.channelId) await member.voice.disconnect("Kein Zugang").catch(() => {});
    return true;
  }

  async function handle(i) {
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    const known = isStudent(i.member) || isAdmin(i) || await ranks.atLeast(i.member, "mod");

    // Nicht freigeschaltet → keine Befehle (dieses Modul läuft vor allen anderen)
    if (!known && i.isAutocomplete?.()) { await i.respond([]); return true; }
    if (!known && i.isChatInputCommand()) { await reply("❌ Akzeptier zuerst die Regeln."); return true; }

    if (i.isButton() && i.customId === "rules:accept") {
      if (!ranks.isId(config.roles.member)) return reply("❌ Die Rolle 🎓 Student fehlt – ein Admin muss `/setup` ausführen.");
      if (isStudent(i.member)) return reply("Du bist schon freigeschaltet. ✅");
      const r = requests[i.user.id];
      if (r?.rejected) return reply("❌ Du wurdest abgelehnt. Wenn das ein Irrtum ist, melde dich bei einem Admin.");
      if (r?.busy) return reply("⏳ Einen Moment …"); // Doppelklick
      const done = await util.later(i);
      const ch = await util.channel(client, config.channels.approvals);
      if (!ch) return done("❌ Der Kanal für Anfragen fehlt – ein Admin muss `/setup` nochmal ausführen.");
      const req = requests[i.user.id] = { at: Date.now(), created: i.user.createdTimestamp, tag: i.user.tag, channel: ch.id, busy: true };
      try {
        if (!await admit(i.member, "Regeln akzeptiert")) { delete requests[i.user.id]; return done("❌ Ich konnte dir die Rolle nicht geben – bitte melde dich bei einem Admin."); }
        const roles = [config.roles.ranks.owner, config.roles.ranks.admin].filter(id => ranks.isId(id) && i.guild.roles.cache.has(id));
        const msg = await ch.send({ ...card(i.user.id, req), content: roles.map(id => `<@&${id}>`).join(" ") || undefined, allowedMentions: { roles } });
        req.message = msg.id;
      } finally { delete req.busy; if (!req.message) delete requests[i.user.id]; save(); }
      return done("✅ Danke, du bist drin! Mit `/hilfe` siehst du, was der Bot kann.");
    }

    if (i.isButton() && /^join:(ok|no):/.test(i.customId)) {
      if (!isAdmin(i)) return reply("❌ Das dürfen nur der Owner und Admins.");
      const [, what, id] = i.customId.split(":"), r = requests[id];
      if (!r?.message) return reply("Diese Anfrage ist schon erledigt.");
      await i.deferUpdate();
      const fail = content => i.followUp({ content, flags: 64 });
      const member = await i.guild.members.fetch(id).catch(() => null);
      if (!member) { delete requests[id]; save(); await i.editReply(card(id, r, RESULT.left())); return true; }
      if (what === "ok") {
        if (!isStudent(member) && !await admit(member, `Bestätigt von ${i.user.tag}`)) return fail("❌ Ich konnte die Rolle nicht geben – meine Rolle muss über 🎓 Student stehen.");
        delete requests[id]; save();
      } else {
        if (!await reject(member, i.user)) return fail("❌ Ich konnte die Rolle nicht entfernen – meine Rolle muss über 🎓 Student stehen.");
        await member.send(`✖️ Du hast keinen Zugang mehr zu **${i.guild.name}**. Wenn das ein Irrtum ist, melde dich bei einem Admin.`).catch(() => {});
      }
      await i.editReply(card(id, r, RESULT[what](i.user)));
      return true;
    }

    if (!i.isChatInputCommand() || i.commandName !== "student") return false;
    if (!isAdmin(i)) return reply("❌ Das dürfen nur der Owner und Admins.");
    const sub = i.options.getSubcommand();
    if (sub === "offen") {
      const open = Object.entries(requests).filter(([, r]) => r.message);
      return reply((open.length ? `🛂 **Noch nicht geprüft (${open.length})**\n${open.map(([id, r]) => `<@${id}> · https://discord.com/channels/${i.guildId}/${r.channel}/${r.message}`).join("\n")}` : "Alle geprüft.").slice(0, 1900));
    }
    if (!ranks.isId(config.roles.member)) return reply("❌ Zuerst `/setup` ausführen.");
    const target = i.options.getMember("mitglied");
    if (!target) return reply("❌ Diese Person ist nicht auf dem Server.");
    if (target.user.bot) return reply("❌ Bots bekommen automatisch die Rolle 🤖 Bot.");
    if (sub === "entfernen") {
      if (target.id === i.guild.ownerId) return reply("❌ Der Owner bleibt.");
      const open = requests[target.id], done = await util.later(i);
      if (!await reject(target, i.user)) return done("❌ Ich konnte die Rolle nicht entfernen – meine Rolle muss über 🎓 Student stehen.");
      await close(target.id, open, RESULT.no(i.user));
      return done(`👋 ${target} sieht nur noch den Start-Bereich und kommt nur mit \`/student freischalten\` wieder rein.`);
    }
    if (isStudent(target)) return reply("Diese Person ist schon freigeschaltet.");
    const done = await util.later(i);
    if (!await admit(target, `Freigeschaltet von ${i.user.tag}`)) return done("❌ Ich konnte die Rolle nicht geben – meine Rolle muss über 🎓 Student stehen.");
    const r = requests[target.id];
    delete requests[target.id]; save();
    await close(target.id, r, RESULT.ok(i.user));
    return done(`✅ ${target} ist freigeschaltet.`);
  }

  /** Offene Anfragen neu posten, wenn ihr Kanal ersetzt wurde (/setup → alles löschen) */
  async function repost() {
    const ch = await util.channel(client, config.channels.approvals);
    if (!ch) return;
    for (const [id, r] of Object.entries(requests)) {
      if (!r.message || r.channel === ch.id) continue;
      const msg = await ch.send(card(id, r));
      Object.assign(r, { channel: ch.id, message: msg.id }); save();
    }
  }

  return {
    commands, handle, isStudent, repost,
    events: {
      [Events.GuildMemberRemove]: async m => {
        const r = requests[m.id];
        if (m.guild.id !== config.guildId || !r?.message) return; // Ablehnungen bleiben gemerkt
        delete requests[m.id]; save();
        await close(m.id, r, RESULT.left());
      }
    }
  };
};
