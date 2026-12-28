// Fächer: /fach hinzufuegen|archivieren|liste. Jedes Fach bekommt eine Kategorie mit Chat, Fragen und Unterlagen.
// In den Fragen-Kanälen wird aus jeder Frage ein Thread mit „Gelöst“-Knopf.
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, ButtonBuilder, ButtonStyle, Events } = require("discord.js");
const { SUBJECTS } = require("../layout");

const MAX = 25;
const slug = s => s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

module.exports = ctx => {
  const { config, store, util } = ctx;
  const ranks = require("../ranks")(config);
  const list = store.get("subjects", SUBJECTS.map(s => ({ ...s }))); // [{ id, name, emoji, archived? }]
  const save = () => store.set("subjects", list);

  const commands = [
    new SlashCommandBuilder().setName("fach").setDescription("Fächer verwalten").setDMPermission(false)
      .addSubcommand(s => s.setName("hinzufuegen").setDescription("Neues Fach mit eigenen Kanälen (nur Admins)")
        .addStringOption(o => o.setName("name").setDescription("z. B. Mathematik").setRequired(true).setMaxLength(40))
        .addStringOption(o => o.setName("emoji").setDescription("z. B. 📐").setMaxLength(12)))
      .addSubcommand(s => s.setName("archivieren").setDescription("Fach ist vorbei: Kanäle nur noch lesbar, nichts wird gelöscht (nur Admins)")
        .addStringOption(o => o.setName("fach").setDescription("Welches?").setRequired(true).setAutocomplete(true)))
      .addSubcommand(s => s.setName("liste").setDescription("Alle Fächer"))
  ];

  const isQuestions = ch => list.some(s => !s.archived && config.channels.subjects?.[s.id]?.questions === ch);

  async function handle(i) {
    if (i.isAutocomplete?.()) {
      const typed = String(i.options.getFocused()).toLowerCase();
      await i.respond(list.filter(s => !s.archived && s.name.toLowerCase().includes(typed)).slice(0, 25).map(s => ({ name: s.name, value: s.name })));
      return true;
    }
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });

    if (i.isButton() && i.customId.startsWith("frage:")) {
      const author = i.customId.split(":")[1];
      if (i.user.id !== author && !await ranks.atLeast(i.member, "mod")) return reply("❌ Das kann nur, wer gefragt hat (oder das Team).");
      await i.update({ content: `✅ Gelöst – markiert von ${i.user}. Wer noch etwas ergänzen will, kann einfach weiterschreiben.`, components: [], allowedMentions: { parse: [] } });
      if (!i.channel.name.startsWith("✅")) await i.channel.setName(`✅ ${i.channel.name}`.slice(0, 100)).catch(() => {});
      await i.channel.setArchived(true).catch(() => {});
      return true;
    }
    if (!i.isChatInputCommand() || i.commandName !== "fach") return false;
    const sub = i.options.getSubcommand();
    if (sub === "liste") {
      const line = s => { const c = config.channels.subjects?.[s.id]?.chat; return `${s.emoji} **${util.clean(s.name)}**${c ? ` – <#${c}>` : ""}`; };
      const old = list.filter(s => s.archived);
      return i.reply({ flags: 64, embeds: [util.embed("📚 Fächer", (list.filter(s => !s.archived).map(line).join("\n") || "Noch keine.") + (old.length ? `\n\n**📦 Archiv**\n${old.map(line).join("\n")}` : ""))] });
    }
    if (!i.memberPermissions?.has(P.Administrator)) return reply("❌ Nur Admins.");
    if (!config.channels.rules) return reply("❌ Zuerst `/setup` ausführen.");
    const name = (i.options.getString("name") || i.options.getString("fach")).trim(), id = slug(name);
    let s = list.find(x => x.id === id);

    if (sub === "archivieren") {
      if (!s || s.archived) return reply("❌ Dieses Fach gibt es nicht. `/fach liste` zeigt alle.");
      s.archived = true;
    } else {
      const emoji = i.options.getString("emoji")?.trim();
      if (!id) return reply("❌ Der Name braucht Buchstaben oder Zahlen.");
      if (emoji && !/^\p{Extended_Pictographic}/u.test(emoji)) return reply("❌ Bitte ein normales Emoji wie 📐 (keine Server-Emojis).");
      if (s && !s.archived) return reply("❌ Dieses Fach gibt es schon.");
      if (!s && list.length >= MAX) return reply(`❌ Mehr als ${MAX} Fächer gehen nicht.`);
      if (s) { delete s.archived; if (emoji) s.emoji = emoji; }
      else list.push(s = { id, name, emoji: emoji || "📘" });
    }
    save();
    await i.deferReply({ flags: 64 });
    await ctx.modules.server.applySubject(i.guild, s);
    return i.editReply(s.archived ? `📦 **${util.clean(s.name)}** ist im Archiv: alle können noch lesen, nichts wurde gelöscht. Zurückholen mit \`/fach hinzufuegen\`.`
      : `✅ **${util.clean(s.name)}** ist da: <#${config.channels.subjects[s.id].chat}>`);
  }

  async function onMessage(msg) {
    // Antworten auf andere Nachrichten sind keine neue Frage
    if (!msg.guild || msg.author.bot || msg.reference || !isQuestions(msg.channelId)) return;
    const title = msg.cleanContent.replace(/\s+/g, " ").trim().slice(0, 80) || `Frage von ${msg.member?.displayName || msg.author.username}`;
    const thread = await msg.startThread({ name: title, autoArchiveDuration: 10080 }).catch(() => null); // z. B. vom Auto-Mod gelöscht
    if (!thread) return;
    await thread.send({ content: "Antworten bitte hier im Thread. Ist die Frage geklärt, klick auf **Gelöst**.",
      components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`frage:${msg.author.id}`).setLabel("Gelöst").setEmoji("✅").setStyle(ButtonStyle.Success))] });
  }

  return { commands, handle, list: () => list, events: { [Events.MessageCreate]: onMessage } };
};
