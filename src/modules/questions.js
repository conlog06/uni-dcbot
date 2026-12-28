// Fragen-Kanal: Aus jeder Frage wird ein Thread mit „Gelöst“-Knopf. Dazu Modul-Vorschläge beim Tippen von /klausur.
"use strict";
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, Events } = require("discord.js");
const { MODULES } = require("../layout");

module.exports = ({ config }) => {
  const ranks = require("../ranks")(config);

  async function handle(i) {
    if (i.isAutocomplete?.()) {
      const typed = String(i.options.getFocused()).toLowerCase();
      await i.respond(MODULES.filter(m => m.toLowerCase().includes(typed)).slice(0, 25).map(m => ({ name: m, value: m })));
      return true;
    }
    if (!i.isButton() || !i.customId.startsWith("frage:")) return false;
    const author = i.customId.split(":")[1];
    if (i.user.id !== author && !await ranks.atLeast(i.member, "mod")) return i.reply({ content: "❌ Das kann nur, wer gefragt hat (oder das Team).", flags: 64 });
    await i.update({ content: `✅ Gelöst – markiert von ${i.user}. Wer noch etwas ergänzen will, kann einfach weiterschreiben.`, components: [], allowedMentions: { parse: [] } });
    if (!i.channel.name.startsWith("✅")) await i.channel.setName(`✅ ${i.channel.name}`.slice(0, 100)).catch(() => {});
    await i.channel.setArchived(true).catch(() => {});
    return true;
  }

  async function onMessage(msg) {
    // Antworten auf andere Nachrichten sind keine neue Frage
    if (!msg.guild || msg.author.bot || msg.reference || msg.channelId !== config.channels.questions) return;
    const title = msg.cleanContent.replace(/\s+/g, " ").trim().slice(0, 80) || `Frage von ${msg.member?.displayName || msg.author.username}`;
    const thread = await msg.startThread({ name: title, autoArchiveDuration: 10080 }).catch(() => null); // z. B. vom Auto-Mod gelöscht
    if (!thread) return;
    await thread.send({ content: "Antworten bitte hier im Thread. Ist die Frage geklärt, klick auf **Gelöst**.",
      components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`frage:${msg.author.id}`).setLabel("Gelöst").setEmoji("✅").setStyle(ButtonStyle.Success))] });
  }

  return { handle, events: { [Events.MessageCreate]: onMessage } };
};
