// Zugang: „Regeln akzeptieren“ stellt nur eine Anfrage. Freischalten können ausschließlich der Owner und Administratoren.
// Anfragen landen in channels.approvals · Von Hand: /student freischalten|entfernen|offen
// Bis dahin sieht man nur den Start-Bereich und kann keine Befehle benutzen.
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, Events } = require("discord.js");

const WAIT = 24 * 3600e3; // so lange nach einer Ablehnung keine neue Anfrage

module.exports = ctx => {
  const { client, config, store, util } = ctx;
  const ranks = require("../ranks")(config);
  const requests = store.get("joinRequests", {}); // userId → { name, course, note, at, channel, message } oder { rejected: Zeitpunkt }
  const save = () => store.set("joinRequests", requests);
  const isAdmin = i => i.guild.ownerId === i.user.id || !!i.memberPermissions?.has(P.Administrator);
  const isStudent = m => ranks.isId(config.roles.member) && !!m?.roles?.cache.has(config.roles.member);

  const who = o => o.setName("mitglied").setDescription("Wer?").setRequired(true);
  const commands = [
    new SlashCommandBuilder().setName("student").setDescription("Zugang zum Server verwalten (nur Owner/Admins)")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
      .addSubcommand(s => s.setName("freischalten").setDescription("Jemanden ohne Anfrage freischalten").addUserOption(who))
      .addSubcommand(s => s.setName("entfernen").setDescription("Zugang wieder nehmen").addUserOption(who))
      .addSubcommand(s => s.setName("offen").setDescription("Offene Anfragen anzeigen"))
  ];

  function card(id, r, result) {
    const e = util.embed(result ? result.title : "🛂 Neue Anfrage", [
      `<@${id}> möchte auf den Server.`, "",
      `**Name:** ${util.clean(r.name)}`, `**Studiengang & Semester:** ${util.clean(r.course)}`, r.note ? `**Kennt hier:** ${util.clean(r.note)}` : "",
      r.created ? `**Discord-Account:** erstellt <t:${Math.floor(r.created / 1000)}:R>${r.at - r.created < 7 * 86400e3 ? " ⚠️ **sehr neu**" : ""}` : "",
      result ? `\n${result.text}` : "\n> Die Angaben sind nicht geprüft. Schalte nur frei, wen du kennst."].filter((x, n) => x || n === 1).join("\n"));
    if (result) e.setColor(result.color);
    return { embeds: [e], allowedMentions: { parse: [] }, components: result ? [] : [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`join:ok:${id}`).setLabel("Freischalten").setEmoji("✅").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`join:no:${id}`).setLabel("Ablehnen").setEmoji("✖️").setStyle(ButtonStyle.Danger))] };
  }

  const RESULT = {
    ok: by => ({ title: "✅ Freigeschaltet", text: `Bestätigt von ${by}`, color: 0x2ecc71 }),
    no: by => ({ title: "✖️ Abgelehnt", text: `Abgelehnt von ${by}`, color: 0xe74c3c }),
    left: () => ({ title: "👋 Erledigt", text: "Hat den Server verlassen.", color: 0x777777 })
  };

  /** Anfrage-Nachricht auf „erledigt“ setzen */
  async function close(id, r, result) {
    if (!r?.message) return;
    const ch = await util.channel(client, r.channel);
    const msg = ch && await ch.messages.fetch(r.message).catch(() => null);
    if (msg) await msg.edit(card(id, r, result)).catch(() => {});
  }

  /** Rolle geben → true, wenn es geklappt hat */
  async function admit(member, by) {
    const remind = ctx.modules.selfroles.notify("Klausuren"); // Klausur-Erinnerungen sind anfangs an, abwählbar im Rollen-Kanal
    const add = remind && member.guild.roles.cache.has(remind) ? [config.roles.member, remind] : [config.roles.member];
    if (!await member.roles.add(add, `Freigeschaltet von ${by.tag}`).then(() => true, () => false)) return false;
    await member.send(`✅ Du bist auf **${member.guild.name}** freigeschaltet.${config.channels.selfRoles ? ` Studiengang und Semester wählst du in <#${config.channels.selfRoles}>.` : ""}`).catch(() => {});
    return true;
  }

  async function handle(i) {
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    const known = isStudent(i.member) || isAdmin(i) || await ranks.atLeast(i.member, "mod");

    // Nicht freigeschaltet → keine Befehle (dieses Modul läuft vor allen anderen)
    if (!known && i.isAutocomplete?.()) { await i.respond([]); return true; }
    if (!known && i.isChatInputCommand()) { await reply("❌ Du bist noch nicht freigeschaltet."); return true; }

    if (i.isButton() && i.customId === "rules:accept") {
      if (!ranks.isId(config.roles.member)) return reply("❌ Die Rolle 🎓 Student fehlt – ein Admin muss `/setup` ausführen.");
      if (isStudent(i.member)) return reply("Du bist schon freigeschaltet. ✅");
      const r = requests[i.user.id];
      if (r?.message) return reply("⏳ Deine Anfrage ist schon da. Ein Admin schaut sie sich an.");
      if (r?.rejected && Date.now() - r.rejected < WAIT) return reply(`❌ Deine Anfrage wurde abgelehnt. Neu versuchen kannst du es <t:${Math.floor((r.rejected + WAIT) / 1000)}:R>.`);
      const field = (id, label, hint, required = true) => new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(hint).setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(required));
      await i.showModal(new ModalBuilder().setCustomId("join:form").setTitle("Zugang anfragen").addComponents(
        field("name", "Wie heißt du?", "Vor- und Nachname"), field("course", "Studiengang und Semester", "z. B. Wirtschaftsinformatik, 1. Semester"),
        field("note", "Wen kennst du hier?", "Hilft beim Freischalten", false)));
      return true;
    }

    if (i.isModalSubmit() && i.customId === "join:form") {
      if (isStudent(i.member)) return reply("Du bist schon freigeschaltet. ✅");
      if (requests[i.user.id]?.message) return reply("⏳ Deine Anfrage ist schon da.");
      const ch = await util.channel(client, config.channels.approvals);
      if (!ch) return reply("❌ Der Kanal für Anfragen fehlt – ein Admin muss `/setup` nochmal ausführen.");
      const get = k => String(i.fields.getTextInputValue(k) || "").trim();
      const r = { name: get("name"), course: get("course"), note: get("note"), at: Date.now(), created: i.user.createdTimestamp, channel: ch.id };
      const roles = [config.roles.ranks.owner, config.roles.ranks.admin].filter(id => ranks.isId(id) && i.guild.roles.cache.has(id));
      const msg = await ch.send({ ...card(i.user.id, r), content: roles.map(id => `<@&${id}>`).join(" ") || undefined, allowedMentions: { roles } });
      requests[i.user.id] = { ...r, message: msg.id }; save();
      return reply("📨 Deine Anfrage ist raus. Sobald ein Admin sie bestätigt, siehst du alle Kanäle.");
    }

    if (i.isButton() && /^join:(ok|no):/.test(i.customId)) {
      if (!isAdmin(i)) return reply("❌ Das dürfen nur der Owner und Admins.");
      const [, what, id] = i.customId.split(":"), r = requests[id];
      if (!r?.message) return reply("Diese Anfrage ist schon erledigt.");
      const member = await i.guild.members.fetch(id).catch(() => null);
      if (!member) { delete requests[id]; save(); await i.update(card(id, r, RESULT.left())); return true; }
      if (what === "ok") {
        if (!await admit(member, i.user)) return reply("❌ Ich konnte die Rolle nicht geben – meine Rolle muss über 🎓 Student stehen.");
        delete requests[id];
      } else {
        requests[id] = { rejected: Date.now() };
        await member.send(`✖️ Deine Anfrage auf **${i.guild.name}** wurde abgelehnt.`).catch(() => {});
      }
      save();
      await i.update(card(id, r, RESULT[what](i.user)));
      return true;
    }

    if (!i.isChatInputCommand() || i.commandName !== "student") return false;
    if (!isAdmin(i)) return reply("❌ Das dürfen nur der Owner und Admins.");
    const sub = i.options.getSubcommand();
    if (sub === "offen") {
      const open = Object.entries(requests).filter(([, r]) => r.message);
      return reply((open.length ? `🛂 **Offene Anfragen (${open.length})**\n${open.map(([id, r]) => `<@${id}> – ${util.clean(r.name)}, ${util.clean(r.course)} · https://discord.com/channels/${i.guildId}/${r.channel}/${r.message}`).join("\n")}` : "Keine offenen Anfragen.").slice(0, 1900));
    }
    if (!ranks.isId(config.roles.member)) return reply("❌ Zuerst `/setup` ausführen.");
    const target = i.options.getMember("mitglied");
    if (!target) return reply("❌ Diese Person ist nicht auf dem Server.");
    if (target.user.bot) return reply("❌ Bots bekommen automatisch die Rolle 🤖 Bot.");
    if (sub === "entfernen") {
      if (!isStudent(target)) return reply("Diese Person ist nicht freigeschaltet.");
      const ok = await target.roles.remove(config.roles.member, `von ${i.user.tag}`).then(() => true, () => false);
      if (ok && target.voice?.channelId) await target.voice.disconnect("Zugang entfernt").catch(() => {});
      return reply(ok ? `👋 ${target} sieht nur noch den Start-Bereich.` : "❌ Ich konnte die Rolle nicht entfernen.");
    }
    if (isStudent(target)) return reply("Diese Person ist schon freigeschaltet.");
    if (!await admit(target, i.user)) return reply("❌ Ich konnte die Rolle nicht geben – meine Rolle muss über 🎓 Student stehen.");
    const r = requests[target.id];
    delete requests[target.id]; save();
    await close(target.id, r, RESULT.ok(i.user));
    return reply(`✅ ${target} ist freigeschaltet.`);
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
