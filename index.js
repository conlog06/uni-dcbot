// Uni-Bot
// Start: node index.js  (Konfiguration: config.json – nur das Token ist Pflicht, den Rest macht /setup)
"use strict";
const fs = require("fs");
const path = require("path");
const { Client, GatewayIntentBits, Partials, Events, REST, Routes, ActivityType } = require("discord.js");

const CONFIG = path.join(__dirname, "config.json");
if (!fs.existsSync(CONFIG)) {
  fs.copyFileSync(path.join(__dirname, "config.example.json"), CONFIG);
  console.log("config.json wurde angelegt.");
}
const config = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
const token = process.env.DISCORD_TOKEN || config.token;
if (!token || token.includes("HIER")) {
  console.error("Kein Bot-Token: Trag es in config.json bei \"token\" ein und starte neu.");
  process.exit(1);
}
config.channels = config.channels || {};
config.roles = { ranks: {}, ...(config.roles || {}) };

const store = require("./src/store");
const util = require("./src/util")(config);
const ranks = require("./src/ranks")(config);

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,          // Willkommen, Rollen → im Developer-Portal "Server Members Intent" einschalten
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,        // Auto-Mod, Fragen-Threads → "Message Content Intent" einschalten
    GatewayIntentBits.GuildVoiceStates       // eigene Lernräume
  ],
  partials: [Partials.Channel, Partials.GuildMember, Partials.Message, Partials.User]
});

// „access“ muss zuerst kommen: Es sperrt Befehle für alle, die noch nicht freigeschaltet sind
const MODULES = ["access", "server", "moderation", "community", "questions", "selfroles", "tempvoice", "security", "warnings", "uni", "serverlog", "counters", "backup"];

(async () => {
  await store.init(config); // MySQL oder data.json laden, bevor die Module starten
  const errors = require("./src/errorlog")(client, config, util);
  const ctx = { client, config, store, util, errors, stats: require("./src/stats")(store), modules: {} };
  for (const name of MODULES) ctx.modules[name] = require("./src/modules/" + name)(ctx);
  const modules = Object.values(ctx.modules);

  // ---------------------------------------------------------------- Start

  let started = false;
  async function start() {
    if (started) return;
    // Server-ID muss man nicht eintragen: Der Bot nimmt den Server, auf dem er ist
    if (!client.guilds.cache.has(config.guildId)) {
      const guild = client.guilds.cache.first();
      if (!guild) {
        console.log(`Noch auf keinem Server. Einladen: https://discord.com/oauth2/authorize?client_id=${client.user.id}&permissions=8&scope=bot%20applications.commands`);
        return;
      }
      ranks.save([["guildId", guild.id]]);
    }
    started = true;
    console.log(`Server: ${client.guilds.cache.get(config.guildId).name}`);
    const commands = modules.flatMap(m => m.commands || []).map(c => c.toJSON());
    try {
      await new REST({ version: "10" }).setToken(token).put(Routes.applicationGuildCommands(client.user.id, config.guildId), { body: commands });
      console.log(`${commands.length} Slash-Befehle registriert.`);
    } catch (e) {
      console.error("Befehle konnten nicht registriert werden:", e.message);
    }
    if (!config.channels.rules) console.log("Jetzt in Discord /setup ausführen – dann legt der Bot alle Rollen und Channels an.");
    for (const m of modules) if (m.ready) {
      try { await m.ready(); } catch (e) { errors.log("Start eines Moduls", e); }
    }
  }

  client.once(Events.ClientReady, async () => {
    console.log(`Eingeloggt als ${client.user.tag}`);
    client.user.setActivity(config.brand.activity || config.brand.name, { type: ActivityType.Watching });
    await start();
  });
  client.on(Events.GuildCreate, () => start().catch(e => errors.log("Start", e)));

  // ---------------------------------------------------------------- Interaktionen verteilen

  client.on(Events.InteractionCreate, async interaction => {
    if (interaction.guildId && interaction.guildId !== config.guildId) return;
    try {
      for (const m of modules) if (m.handle && await m.handle(interaction)) return;
    } catch (e) {
      errors.log(`Interaktion ${interaction.commandName || interaction.customId || ""}`.trim(), e);
      const msg = { content: "❌ Da ist etwas schiefgelaufen.", flags: 64 };
      try {
        if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
        else if (interaction.isRepliable()) await interaction.reply(msg);
      } catch { /* egal */ }
    }
  });

  for (const m of modules) for (const [event, fn] of Object.entries(m.events || {})) {
    client.on(event, (...args) => Promise.resolve().then(() => fn(...args)).catch(e => errors.log(`Ereignis ${event}`, e)));
  }

  process.on("unhandledRejection", e => errors.log("Unbehandelter Fehler", e));
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => { await store.close().catch(() => {}); process.exit(0); });

  client.login(token).catch(e => {
    console.error(/disallowed intents/i.test(e.message)
      ? "Im Developer-Portal unter „Bot“ fehlen „Server Members Intent“ und „Message Content Intent“ – einschalten, speichern, neu starten."
      : `Login fehlgeschlagen: ${e.message}`);
    process.exit(1);
  });
})();
