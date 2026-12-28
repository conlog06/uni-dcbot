// Rollen zum Selbstwählen: /rollen-panel postet Auswahlmenüs für Studiengang, Semester und Benachrichtigungen.
// Die Rollen legt der Bot beim ersten Posten selbst an. Eigene Liste: "selfRoles": { "Gruppe": [["Name","Emoji"], …] }
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, StringSelectMenuBuilder } = require("discord.js");

const DEFAULT = {
  "🎓 Studiengang": [["Wirtschaftsinformatik", "💻"], ["BWL", "📊"], ["Informatik", "⌨️"], ["Wirtschaftsingenieurwesen", "⚙️"], ["Anderer Studiengang", "🎓"]],
  "📆 Semester": [["1. Semester", "1️⃣"], ["2. Semester", "2️⃣"], ["3. Semester", "3️⃣"], ["4. Semester", "4️⃣"], ["5. Semester", "5️⃣"], ["6. Semester", "6️⃣"], ["7. Semester", "7️⃣"]],
  "🔔 Benachrichtigungen": [["Klausuren", "📅"], ["News", "📢"], ["Lernrunden", "⏱️"]]
};
const SINGLE = ["🎓 Studiengang", "📆 Semester"]; // nur eine Auswahl möglich

module.exports = ({ config, store, util }) => {
  const ids = store.get("selfRoles", {}); // "Gruppe|Name" → roleId
  const groups = () => config.selfRoles && Object.keys(config.selfRoles).length ? config.selfRoles : DEFAULT;

  const commands = [
    new SlashCommandBuilder().setName("rollen-panel").setDescription("Panel für Rollen zum Selbstwählen posten (nur Admins)")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
  ];

  async function ensureRoles(guild) {
    await guild.roles.fetch();
    for (const [g, list] of Object.entries(groups())) {
      for (const [name, emoji] of list) {
        const key = `${g}|${name}`;
        if (ids[key] && guild.roles.cache.has(ids[key])) continue;
        const full = `${emoji} ${name}`;
        const role = guild.roles.cache.find(r => r.name === full) || await guild.roles.create({ name: full, mentionable: g.includes("Benachrichtigung"), reason: "Rolle zum Selbstwählen" }).catch(() => null);
        if (role) ids[key] = role.id;
      }
    }
    store.set("selfRoles", ids);
  }

  function panel() {
    const rows = Object.entries(groups()).slice(0, 5).map(([g, list], n) => new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`self:${n}`).setPlaceholder(g).setMinValues(0).setMaxValues(SINGLE.includes(g) ? 1 : list.length)
        .addOptions(list.map(([name, emoji]) => ({ label: name, value: name, emoji })))));
    const e = util.embed("🎭 Wähle deine Rollen", [
      "Studiengang, Semester und worüber du informiert werden willst.",
      "", ...Object.entries(groups()).map(([g, list]) => `**${g}**\n${list.map(([n, em]) => `${em} ${n}`).join(" · ")}`),
      "", "> Auswahl ändern = einfach neu auswählen. Alles abwählen entfernt die Rollen der Gruppe.",
      "> **📅 Klausuren** hast du von Anfang an. Wähl es mit aus, wenn du die Erinnerungen behalten willst."].join("\n"));
    return { embeds: [e], components: rows };
  }

  async function handle(i) {
    if (i.isChatInputCommand() && i.commandName === "rollen-panel") {
      await i.deferReply({ flags: 64 });
      await ensureRoles(i.guild);
      await i.channel.send(panel());
      return i.editReply("✅ Rollen-Panel gepostet. Die Rollen wurden angelegt – News kannst du jetzt gezielt pingen.");
    }
    if (i.isStringSelectMenu() && i.customId.startsWith("self:")) {
      const [g, list] = Object.entries(groups())[Number(i.customId.split(":")[1])] || [];
      if (!g) return i.reply({ content: "Dieses Panel ist veraltet.", flags: 64 });
      const chosen = new Set(i.values);
      const add = [], remove = [];
      for (const [name] of list) {
        const id = ids[`${g}|${name}`];
        if (!id) continue;
        if (chosen.has(name) && !i.member.roles.cache.has(id)) add.push(id);
        if (!chosen.has(name) && i.member.roles.cache.has(id)) remove.push(id);
      }
      if (add.length) await i.member.roles.add(add, "Selbst gewählt").catch(() => {});
      if (remove.length) await i.member.roles.remove(remove, "Selbst abgewählt").catch(() => {});
      return i.reply({ content: `✅ ${g}: ${[...chosen].join(", ") || "keine"}`, flags: 64 });
    }
    return false;
  }

  /** Rollen-ID einer Benachrichtigung (z. B. „Klausuren“) oder null */
  const notify = name => ids[`🔔 Benachrichtigungen|${name}`] || null;

  return { commands, handle, ensureRoles, panel, notify };
};
