// Führt /setup mit echtem discord.js gegen eine nachgebaute Discord-API aus (kein Token, kein echter Server nötig).
"use strict";
const http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const { Client, GatewayIntentBits, PermissionFlagsBits: P, Partials } = require("discord.js");

const G = "900000000000000001", BOT = "900000000000000002", OWNER = "900000000000000003", BOTROLE = "900000000000000004";
let next = 0; const id = () => String(910000000000000000n + BigInt(++next));
const roles = [{ id: G, name: "@everyone", permissions: String(P.ViewChannel | P.SendMessages | P.MentionEveryone | P.Connect | P.Speak), position: 0 },
  { id: BOTROLE, name: "Bot", permissions: "8", position: 1, managed: true }].map(r => ({ color: 0, colors: { primary_color: 0 }, hoist: false, mentionable: false, managed: false, flags: 0, ...r }));
const channels = [], messages = new Map(), errors = [], sent = [], calls = {};
const user = (i, bot) => ({ id: i, username: "u" + i.slice(-2), discriminator: "0", avatar: null, bot });
const members = new Map([[BOT, [BOTROLE]], [OWNER, []]]);
const member = i => ({ user: user(i, i === BOT), roles: members.get(i), joined_at: new Date().toISOString(), deaf: false, mute: false, flags: 0 });
const guild = { id: G, name: "Test", owner_id: OWNER, features: [], icon: null, verification_level: 0, explicit_content_filter: 0, default_message_notifications: 0,
  preferred_locale: "en-US", premium_tier: 0, nsfw_level: 0, mfa_level: 0, afk_timeout: 300, system_channel_flags: 0, emojis: [], stickers: [], roles };

let query = new URLSearchParams();
function route(m, p, b) {
  let x;
  if (p === `/guilds/${G}/roles`) {
    if (m === "GET") return roles;
    if (m === "POST") { roles.forEach(r => { if (r.position) r.position++; }); const r = { ...roles[1], id: id(), managed: false, position: 1, name: b.name, permissions: b.permissions || "0", hoist: !!b.hoist, colors: b.colors || {}, color: b.colors?.primary_color || 0 }; roles.push(r); return r; }
    for (const c of b) roles.find(r => r.id === c.id).position = c.position; return roles;
  }
  if ((x = p.match(/^\/guilds\/\d+\/roles\/(\d+)$/)) && m === "PATCH") return Object.assign(roles.find(r => r.id === x[1]), { permissions: b.permissions });
  if ((x = p.match(/^\/guilds\/\d+\/roles\/(\d+)$/)) && m === "DELETE") { const n = roles.findIndex(r => r.id === x[1]); assert(n > 0 && !roles[n].managed); roles.splice(n, 1); return null; }
  if (p === `/guilds/${G}/channels`) {
    if (m === "GET") return channels;
    if (m === "PATCH") { for (const c of b) channels.find(k => k.id === c.id).position = c.position; return null; }
    if (b.parent_id && !channels.some(c => c.id === b.parent_id)) throw Error("parent fehlt");
    if (!b.name || b.name.length > 100) throw Error("Name");
    for (const o of b.permission_overwrites) if (!members.has(o.id) && !roles.some(r => r.id === o.id)) throw Error("Overwrite " + o.id);
    const c = { ...b, id: id(), guild_id: G, position: channels.length, permission_overwrites: b.permission_overwrites.map(o => ({ ...o, allow: String(o.allow), deny: String(o.deny) })) }; channels.push(c); return c;
  }
  if (p === `/guilds/${G}`) {
    if (m === "PATCH") { if (b.features?.includes("COMMUNITY")) { assert(b.rules_channel_id && b.public_updates_channel_id && b.verification_level >= 1 && b.explicit_content_filter === 2); }
      Object.assign(guild, b, b.icon ? { icon: "abc" } : {}); }
    return guild;
  }
  if ((x = p.match(/^\/guilds\/\d+\/members\/(\d+|@me)$/))) return m === "GET" ? member(x[1]) : (b.roles && members.set(x[1], b.roles), member(x[1]));
  if (p === "/users/@me") return { ...user(BOT, true), avatar: "abc" };
  if ((x = p.match(/^\/channels\/(\d+)\/messages(?:\/(\d+))?$/))) {
    if (m === "POST") { sent.push(b); const e = b.embeds || []; for (const k of e) assert((k.description || "").length <= 4096); const n = { id: id(), channel_id: x[1], author: user(BOT, true), content: b.content || "", embeds: e, components: b.components, attachments: [], mentions: [], mention_roles: [], timestamp: new Date().toISOString(), type: 0 }; messages.set(n.id, n); return n; }
    if (!x[2]) return [...messages.values()].filter(k => k.channel_id === x[1] && (!query.get("before") || BigInt(k.id) < BigInt(query.get("before")))).sort((a, b) => BigInt(b.id) > BigInt(a.id) ? 1 : -1).slice(0, Number(query.get("limit") || 50));
    if (m === "DELETE") { messages.delete(x[2]); return null; }
    const n = messages.get(x[2]); if (n && n.channel_id !== x[1]) return undefined; if (n && m === "PATCH") Object.assign(n, { embeds: b.embeds, components: b.components }); return n;
  }
  if ((x = p.match(/^\/channels\/(\d+)$/)) && m === "DELETE") {
    if ([guild.rules_channel_id, guild.public_updates_channel_id].includes(x[1])) throw Error("Pflichtkanal der Community");
    const n = channels.findIndex(c => c.id === x[1]); if (n < 0) return undefined; return channels.splice(n, 1)[0]; }
  if ((x = p.match(/^\/channels\/(\d+)$/))) { const c = channels.find(k => k.id === x[1]); if (m === "PATCH") { if (b.type === 5) assert(guild.features.includes("COMMUNITY")); Object.assign(c, b); if (b.permission_overwrites) c.permission_overwrites = b.permission_overwrites.map(o => ({ ...o, allow: String(o.allow), deny: String(o.deny) })); } return c; }
  if ((x = p.match(/^\/guilds\/\d+\/members\/(\d+)\/roles\/(\d+)$/)) && m === "PUT") { members.set(x[1], [...members.get(x[1]), x[2]]); return null; }
  if ((x = p.match(/^\/guilds\/\d+\/members\/(\d+)\/roles\/(\d+)$/)) && m === "DELETE") { members.set(x[1], members.get(x[1]).filter(r => r !== x[2])); return null; }
  if ((x = p.match(/^\/channels\/(\d+)\/permissions\/(\d+)$/)) && m === "PUT") {
    const c = channels.find(k => k.id === x[1]); c.permission_overwrites = [...c.permission_overwrites.filter(o => o.id !== x[2]), { id: x[2], type: b.type, allow: String(b.allow), deny: String(b.deny) }]; return null; }
  if ((x = p.match(/^\/channels\/(\d+)\/messages\/(\d+)\/threads$/))) return { id: x[2], guild_id: G, parent_id: x[1], owner_id: BOT, type: 11, name: b.name, thread_metadata: { archived: false, locked: false, auto_archive_duration: 10080, archive_timestamp: new Date().toISOString() } };
  if ((x = p.match(/^\/channels\/(\d+)\/messages\/bulk-delete$/))) { assert(b.messages.length >= 2 && b.messages.length <= 100); b.messages.forEach(k => messages.delete(k)); return null; }
  if ((x = p.match(/^\/channels\/(\d+)\/permissions\/(\d+)$/)) && m === "DELETE") { const c = channels.find(k => k.id === x[1]); c.permission_overwrites = c.permission_overwrites.filter(o => o.id !== x[2]); return null; }
  if (p === "/users/@me/channels") return { id: id(), type: 1, recipients: [user(b.recipient_id)] };
  throw Error(`Route fehlt: ${m} ${p}`);
}

const srv = http.createServer((q, s) => { const d = []; q.on("data", c => d.push(c)); q.on("end", () => {
  const p = q.url.replace(/^\/v\d+/, "").split("?")[0]; query = new URLSearchParams(q.url.split("?")[1]); let out, code = 200;
  calls[q.method + " " + p.replace(/\d{10,}/g, "x")] = (calls[q.method + " " + p.replace(/\d{10,}/g, "x")] || 0) + 1;
  try { const raw = Buffer.concat(d).toString(); let b = {}; if (raw) b = JSON.parse(raw.startsWith("--") ? raw.match(/name="payload_json"[\s\S]*?\r\n\r\n([\s\S]*?)\r\n--/)[1] : raw); out = route(q.method, p, b); if (out === undefined) { code = 404; out = { code: 10008, message: "Unknown" }; } }
  catch (e) { errors.push(`${q.method} ${p}: ${e.message}`); code = 400; out = { code: 50035, message: e.message }; }
  s.writeHead(out === null ? 204 : code, out === null ? {} : { "content-type": "application/json" }); s.end(out === null ? "" : JSON.stringify(out)); }); });

(async () => {
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  // Kopie im Temp-Ordner, damit config.json/data.json des echten Bots unberührt bleiben
  const root = path.join(__dirname, ".."), dir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-"));
  for (const f of ["src", "assets"]) fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"), "junction");
  fs.copyFileSync(path.join(root, "config.example.json"), path.join(dir, "config.json"));
  fs.writeFileSync(path.join(dir, "src", "exams.js"), "module.exports = [];"); // eigene Termine würden die Prüfungen unten stören
  const config = JSON.parse(fs.readFileSync(path.join(dir, "config.json"))); config.guildId = G;

  const client = new Client({ intents: [GatewayIntentBits.Guilds], partials: [Partials.Channel], rest: { api: `http://127.0.0.1:${srv.address().port}` } });
  client.rest.setToken("x"); client.token = "x";
  const { ClientUser } = require("discord.js");
  client.user = new ClientUser(client, user(BOT, true)); client.users.cache.set(BOT, client.user);
  const g = client.guilds._add({ ...guild, roles: [...roles], channels: [], members: [member(BOT), member(OWNER)], member_count: 2, voice_states: [], presences: [], threads: [] });

  const store = require(dir + "/src/store"), util = require(dir + "/src/util")(config);
  const ctx = { client, config, store, util, errors: { log: (w, e) => errors.push(w + e) }, stats: require(dir + "/src/stats")(store), modules: {} };
  const names = eval(fs.readFileSync(path.join(root, "index.js"), "utf8").match(/const MODULES = (\[[\s\S]*?\]);/)[1]);
  for (const n of names) ctx.modules[n] = require(`${dir}/src/modules/${n}`)(ctx);

  util.members = async () => g.members.cache; // echter Bot lädt sie übers Gateway
  const cmds = Object.values(ctx.modules).flatMap(m => m.commands || []).map(c => c.toJSON());
  assert.equal(new Set(cmds.map(c => c.name)).size, cmds.length, "doppelter Befehl");

  // Neuer Server mit den Standard-Kanälen von Discord
  const std = (name, type, parent_id = null) => { const c = { id: id(), guild_id: G, name, type, parent_id, position: channels.length, permission_overwrites: [] }; channels.push(c); return c; };
  const say = (c, u) => { const m = { id: id(), channel_id: c.id, author: u, content: "Hallo", embeds: [], components: [], attachments: [], mentions: [], mention_roles: [], timestamp: new Date().toISOString(), type: 0 }; messages.set(m.id, m); return m.id; };
  const drop = c => { channels.splice(channels.indexOf(c), 1); g.channels.cache.delete(c.id); };
  const c1 = std("Textkanäle", 4), t1 = std("allgemein", 0, c1.id), c2 = std("Sprachkanäle", 4), v1 = std("Allgemein", 2, c2.id);
  const m1 = say(t1, user(BOT, true));
  const log1 = await ctx.modules.server.run(g);
  messages.delete(m1);
  assert([c1, t1, c2, v1].every(c => log1.gone.has(c.id) && !channels.includes(c)), "Standard-Kanäle weg");
  for (const c of [c1, t1, c2, v1]) g.channels.cache.delete(c.id);
  // Schon benutzt → bleibt samt Kategorie, eigene Kanäle sowieso
  const c3 = std("Text Channels", 4), t3 = std("general", 0, c3.id), own = std("meine-notizen", 0), m3 = say(t3, user(OWNER, false));
  const log0 = await ctx.modules.server.run(g);
  assert(log0.gone.size === 0 && [c3, t3, own].every(c => channels.includes(c)) && log0.some(l => l.includes(t3.id)));
  messages.delete(m3); [c3, t3, own].forEach(drop);
  const count = [roles.length, channels.length, messages.size];
  const log2 = await ctx.modules.server.run(g);
  assert.deepEqual([roles.length, channels.length, messages.size], count, "zweiter Lauf darf nichts doppelt anlegen");
  assert.deepEqual(errors, []);
  assert(![...log1, ...log2].some(l => l.includes("⚠️")), log1.concat(log2).join("\n"));

  // ---- Rechte: wer sieht/schreibt was?
  const R = config.roles, C = config.channels;
  const as = (...rs) => { const i = id(); members.set(i, rs); return g.members._add(member(i)); };
  const can = (m, key, p) => g.channels.cache.get(key.split(".").reduce((o, k) => o[k], C)).permissionsFor(m).has([P.ViewChannel, p]);
  const who = { neu: as(), student: as(R.member), mod: as(R.ranks.moderator), admin: as(R.ranks.admin) };
  const all = "neu student mod admin", in_ = "student mod admin";
  const expect = [ // Kanal, Recht, wer darf
    ["rules", P.ViewChannel, all], ["rules", P.SendMessages, "admin"], ["news", P.SendMessages, "admin"],
    ["chat", P.ViewChannel, in_], ["chat", P.SendMessages, in_], ["exams", P.ViewChannel, in_], ["exams", P.SendMessages, "admin"],
    ["meetings", P.ViewChannel, in_], ["meetings", P.UseApplicationCommands, in_], ["meetings", P.SendMessages, "admin"], ["meetingsPanel", P.ViewChannel, in_], ["meetingsPanel", P.SendMessages, "admin"],
    ["subject.bwl", P.SendMessages, in_], ["subject.db", P.AttachFiles, in_], ["subject.prog", P.CreatePublicThreads, in_], ["subject.rewe", P.ViewChannel, in_],
    ["counters.exam", P.ViewChannel, all], ["counters.members", P.Connect, "admin"], ["tempVoiceCreate", P.Connect, in_],
    ["voice1", P.Speak, in_], ["voice2", P.Connect, in_],
    ["approvals", P.ViewChannel, "admin"], ["modLog", P.ViewChannel, "mod admin"], ["modLog", P.SendMessages, "admin"]
  ];
  for (const [ch, p, ok] of expect) {
    const list = Object.keys(who).filter(k => can(who[k], ch, p)).join(" ");
    assert.equal(list, ok, `${ch} ${p}`);
  }
  assert(!g.roles.everyone.permissions.has(P.MentionEveryone));
  assert(members.get(OWNER).includes(R.ranks.owner));
  const order = require(dir + "/src/layout").ROLES.map(r => roles.find(x => x.name === r.name).position);
  assert(order.every((v, n) => !n || v < order[n - 1]), "Rollen-Reihenfolge " + order);
  assert.equal(JSON.parse(fs.readFileSync(dir + "/config.json")).channels.rules, C.rules, "IDs gespeichert");

  // ---- Bedienung: Befehle, Knöpfe und Formulare über dieselben Handler wie im echten Bot
  const slow = new Set();
  async function act(m, props) {
    const out = [];
    // Discord wartet nur 3 Sekunden: Vor der ersten Antwort darf der Bot keine Anfrage an Discord schicken
    const total = () => Object.values(calls).reduce((a, b) => a + b, 0), before = total();
    let acked = false;
    const ack = () => { if (!acked && total() - before > 0) slow.add(`${props.commandName || props.customId} ${props.opts?.sub || ""} (${total() - before})`); acked = true; };
    const answer = async x => { ack(); out.push(typeof x === "string" ? x : x?.content || JSON.stringify(x?.embeds?.map(e => e.toJSON?.() || e) || "")); return { resource: { message: { id: id() } } }; };
    const i = { id: "i1", user: m.user, member: m, guild: g, guildId: G, client, memberPermissions: m.permissions, channelId: C.chat, channel: g.channels.cache.get(C.chat), locale: "de",
      reply: answer, editReply: answer, followUp: answer, update: answer, deferReply: async () => ack(), deferUpdate: async () => ack(), showModal: async () => { ack(); out.push("modal"); },
      isChatInputCommand: () => !!props.commandName, isButton: () => props.kind === "button", isStringSelectMenu: () => props.kind === "menu", isUserSelectMenu: () => props.kind === "users", isModalSubmit: () => props.kind === "modal", isAutocomplete: () => props.kind === "auto", respond: async l => out.push(l.map(x => x.name).join(",") || "leer"),
      fields: { getTextInputValue: k => props.input[k] }, ...props };
    const o = props.opts || {};
    i.options = { getSubcommand: () => o.sub, getFocused: full => full ? { name: o.field, value: o.typed } : o.typed, getString: k => o[k] ?? null, getInteger: k => o[k] ?? null, getUser: k => o[k]?.user ?? null, getMember: k => o[k] ?? null, getRole: () => null, getChannel: k => o[k] ?? null, getBoolean: k => o[k] ?? null, getAttachment: k => o[k] ?? null };
    for (const mod of Object.values(ctx.modules)) if (mod.handle && await mod.handle(i)) return out.join(" | ");
    throw Error("nicht behandelt: " + (props.commandName || props.customId));
  }
  // Zugang: Rolle sofort nach den Regeln, Owner/Admin können nachträglich ablehnen
  const studentRole = m => members.get(m.id).includes(R.member);
  const press = (m, id) => act(m, { kind: "button", customId: id }), send = m => press(m, "rules:accept");
  for (const c of ["umfrage", "hilfe", "klausur", "student"]) assert.match(await act(who.neu, { commandName: c, opts: { sub: "liste", frage: "x" } }), /zuerst die Regeln/);
  assert.match(await send(who.neu), /du bist drin/);
  assert(studentRole(who.neu) && [...messages.values()].some(m => m.channel_id === C.chat && m.content.includes(who.neu.id)), "Rolle und Begrüßung sofort");
  assert(sent.at(-1).content.includes(R.ranks.admin) && [...messages.values()].at(-1).channel_id === C.approvals);
  for (const m of [who.neu, who.student, who.mod]) assert.match(await press(m, `join:no:${who.neu.id}`), /nur der Owner und Admins/);
  assert.match(await act(who.mod, { commandName: "student", opts: { sub: "entfernen", mitglied: who.neu } }), /nur der Owner und Admins/);
  assert.match(await press(who.admin, `join:ok:${who.neu.id}`), /Bestätigt/); assert(studentRole(who.neu));
  assert.match(await press(who.admin, `join:no:${who.neu.id}`), /schon erledigt/);
  // Ablehnen: Rolle weg, neuer Klick auf die Regeln hilft nicht · Owner (ohne Admin-Rolle) darf auch
  const random = as(); await send(random); assert(studentRole(random));
  assert.match(await press(g.members.cache.get(OWNER), `join:no:${random.id}`), /Abgelehnt/);
  assert(!studentRole(random)); assert.match(await send(random), /abgelehnt/); assert(!studentRole(random));
  assert.match(await act(who.admin, { commandName: "student", opts: { sub: "freischalten", mitglied: random } }), /ist freigeschaltet/); assert(studentRole(random));
  assert.match(await act(who.admin, { commandName: "student", opts: { sub: "entfernen", mitglied: random } }), /nur noch den Start/);
  assert(!studentRole(random)); assert.match(await send(random), /abgelehnt/);
  // Neuer Bot: Bot-Rolle, keine Willkommensnachricht, sieht die Community-Kanäle
  assert(members.get(BOT).includes(R.bots));
  const nb = id(); members.set(nb, []);
  const before = messages.size, neuerBot = g.members._add({ ...member(nb), user: user(nb, true) });
  await ctx.modules.community.events.guildMemberAdd(neuerBot);
  assert(members.get(nb).includes(R.bots) && messages.size === before);
  assert(g.channels.cache.get(C.chat).permissionsFor(R.bots).has(P.ViewChannel) && !g.channels.cache.get(C.approvals).permissionsFor(R.bots).has(P.ViewChannel));
 // Klausurplan, Erinnerung, Timer
  const uni = ctx.modules.uni, inTimer = { channelId: C.chat, channel: g.channels.cache.get(C.chat) }, gast = as();
  assert.match(await act(gast, { commandName: "klausur", opts: { sub: "eintragen", name: "X", datum: "01.01.2099" } }), /zuerst die Regeln/);
  const T0 = Date.UTC(2026, 11, 27, 14);
  assert.equal(uni.parseDate("21.01.", "09:30", T0), Date.UTC(2027, 0, 21, 8, 30));  // Winterzeit, nächstes Jahr
  assert.equal(uni.parseDate("01.07.2027", "09:30"), Date.UTC(2027, 6, 1, 7, 30));   // Sommerzeit
  for (const bad of [["31.02.2027"], ["abc"], ["01.01.2027", "25:00"]]) assert.equal(uni.parseDate(...bad), null);
  assert.equal(uni.daysUntil(Date.UTC(2027, 0, 1, 23, 30), Date.UTC(2027, 0, 1, 22, 30)), 1); // 0:30 Uhr ist schon der nächste Tag
  assert.match(await act(who.student, { commandName: "klausur", opts: { sub: "eintragen", name: "Datenbanken", datum: "21.01.2099", uhrzeit: "09:30", raum: "A 1" } }), /eingetragen/);
  const lastIn = c => [...messages.values()].filter(m => m.channel_id === c).at(-1);
  assert.match(lastIn(C.exams).embeds[0].description, /Datenbanken/);
  // Import: Text und Foto (nachgezeichnete Tabelle mit Linien)
  const { parseRows, scan } = require(dir + "/src/examscan");
  const want = [{ date: "05.01.2099", time: "08:30", end: "09:30", course: "BWP", room: "C331-C332" }, { date: "05.01.2099", time: "10:00", end: "11:30", course: "PWI", room: "C331-C332" }];
  const planText = "Datum Wochentag Zeitraum Studiengang Raum\n05.01.2099\tMontag\t08:30 - 09:30\tBWP\tC331-C332\n05.01.2099 | Montag | 10:00 – 11:30 Uhr | PWI | C331 - C332";
  assert.deepEqual(parseRows(planText), want);
  assert.deepEqual(parseRows("kein Termin\n99.99.2099"), []);
  assert.match(await act(who.student, { commandName: "klausur", opts: { sub: "import", fach: "BWL" } }), /modal/);
  assert.match(await act(who.student, { kind: "modal", customId: "uni:text", input: { plan: planText } }), /⬜.*BWP.*⬜.*PWI/);
  await act(who.student, { kind: "menu", customId: "uni:pick:i1", values: ["1"] });
  assert.match(await act(who.student, { kind: "button", customId: "uni:import:i1" }), /1 Termin für/);
  assert.match(lastIn(C.exams).embeds[0].description, /BWL[\s\S]*bis 11:30 Uhr[\s\S]*C331-C332[\s\S]*PWI/);
  let cv = null; try { cv = require("@napi-rs/canvas"); require("tesseract.js"); } catch { /* optional */ }
  if (cv) {
    const c = cv.createCanvas(1600, 260), x = c.getContext("2d");
    x.fillStyle = "#d8d8d4"; x.fillRect(0, 0, 1600, 260); x.fillStyle = x.strokeStyle = "#222"; x.lineWidth = 3; x.font = "36px CTMedium"; x.rotate(0.004);
    const cols = [30, 290, 540, 860, 1260, 1570];
    [["Datum", "Wochentag", "Zeitraum", "Studiengang", "Raum"], ...want.map(r => [r.date, "Montag", `${r.time} - ${r.end}`, r.course, r.room])].forEach((row, n) =>
      row.forEach((s, k) => { x.strokeRect(cols[k], 30 + n * 60, cols[k + 1] - cols[k], 60); x.fillText(s, cols[k] + 14, 73 + n * 60); }));
    const img = c.toBuffer("image/png");
    assert.deepEqual((await scan(img)).rows, want);
    const pic = { url: `data:image/png;base64,${img.toString("base64")}`, contentType: "image/png", size: img.length };
    assert.match(await act(who.student, { commandName: "klausur", opts: { sub: "import", fach: "BWL", bild: pic, studiengang: "pwi" } }), /✅.*PWI/);
    assert.match(await act(who.student, { kind: "button", customId: "uni:import:i1" }), /0 Termine.*stand schon drin/);
    assert.match(await act(who.student, { commandName: "klausur", opts: { sub: "import", fach: "BWL", bild: pic, studiengang: "XYZ" } }), /Keine Zeile/);
  }
  for (const [no, e] of Object.entries(store.get("exams").items)) if (e.name === "BWL") delete store.get("exams").items[no];
  const examDay = Date.UTC(2099, 0, 21, 8, 30), n0 = messages.size;
  await uni.remind(examDay - 7 * 86400e3); await uni.remind(examDay - 7 * 86400e3);
  assert.equal(messages.size, n0 + 1, "Erinnerung genau einmal"); assert.match(lastIn(C.chat).embeds[0].title, /in 7 Tagen/);
  assert(sent.at(-1).content.includes(R.member), "Erinnerung pingt die Studenten");
  assert.match(await act(as(R.member), { commandName: "klausur", opts: { sub: "entfernen", nummer: 1 } }), /nur, wer/);
  assert.match(await act(who.student, { commandName: "lernen", opts: { sub: "start", fokus: 25, pause: 5, runden: 2 }, ...inTimer }), /läuft/);
  let at = Date.now();
  for (const min of [25, 5, 25]) { at += min * 60e3 + 1000; await uni.tickTimers(at); }
  assert.equal(Object.keys(store.get("studyTimers")).length, 0);
  assert.equal(store.get("studyMinutes")[who.student.id].total, 50);
  assert.match(await act(who.student, { commandName: "lernen", opts: { sub: "stand" } }), /50 Min/);
  assert.equal(await act(who.admin, { kind: "auto", opts: { typed: "bwl" } }), "Grundlagen der BWL");
  // Schutz: Mod kann keinen Admin stummschalten, Student darf gar nichts
  assert.match(await act(who.mod, { commandName: "timeout", opts: { mitglied: who.admin, dauer: "10m", grund: "x" } }), /über dir/);
  assert.match(await act(who.student, { commandName: "ban", opts: { mitglied: who.mod, grund: "x" } }), /fehlt/);
  assert.match(await act(who.student, { commandName: "dwarn", opts: { mitglied: who.mod, grund: "x" } }), /Moderator/);
  assert.match(await act(who.mod, { commandName: "timeout", opts: { mitglied: who.student, dauer: "10m", grund: "x" } }), /stummgeschaltet/);
  assert.match(await act(who.mod, { commandName: "dwarn", opts: { mitglied: who.student, grund: "x" } }), /verwarnt/);
  // Live-Anzeige und eigener Lernraum (sperren sperrt Studenten wirklich aus)
  const cn = ctx.modules.counters.names; assert.match(cn.exam(g), /^📅 In \d+ Tagen: Datenbanken$/); assert.match(cn.members(g), /Mitglieder: \d/);
  store.get("tempVoice", {})[C.voice1] = who.student.id;
  const room = g.channels.cache.get(C.voice1), gast2 = as(); Object.defineProperty(who.student, "voice", { value: { channel: room } });
  const open = () => channels.find(c => c.id === C.voice1).permission_overwrites.some(o => o.id === R.member && BigInt(o.allow) & P.Connect);
  const voice = (sub, more = {}) => act(who.student, { commandName: "voice", opts: { sub, ...more } });
  assert(open()); await voice("sperren"); assert(!open()); await voice("entsperren"); assert(open());
  assert.match(await voice("einladen", { mitglied: gast2 }), /Regeln noch nicht akzeptiert/);
  delete store.get("tempVoice")[C.voice1]; delete store.get("tempVoiceState")[C.voice1];
  // Lernraum erstellen → Panel im Raum, alles per Knopf
  const tv = ctx.modules.tempvoice, host = as(R.member), friend = as(R.member), third = as(R.member);
  await tv.create(host, g.channels.cache.get(C.tempVoiceCreate));
  const rid = Object.keys(store.get("tempVoice"))[0], raw = () => channels.find(c => c.id === rid), rc = g.channels.cache.get(rid);
  assert(raw().parent_id === C.catVoice && new Set(raw().permission_overwrites.map(o => o.id)).size === raw().permission_overwrites.length, "keine doppelten Rechte");
  const pane = () => lastIn(rid).embeds[0].description; assert.match(pane(), /offen für alle/); assert.equal(lastIn(rid).components.length, 4);
  const inside = new Map(); inside.filter = f => [...inside.values()].filter(f); Object.defineProperty(rc, "members", { value: inside }); inside.set(host.id, host);
  const ui = (m, what, more = { kind: "button" }) => act(m, { customId: `room:${what}`, channel: rc, channelId: rid, ...more });
  const perm = (who, bit) => { const o = raw().permission_overwrites.find(x => x.id === who); return BigInt(o?.allow || 0) & bit ? true : BigInt(o?.deny || 0) & bit ? false : null; };
  assert.match(await ui(friend, "lock"), /gehört/); assert.equal(perm(R.member, P.Connect), true);
  assert.match(await ui(host, "lock"), /🔒 Gesperrt/); assert.equal(perm(R.member, P.Connect), false);
  assert.match(await ui(host, "invite", { kind: "users", values: [friend.id, gast2.id] }), /darf jetzt rein[\s\S]*Regeln noch nicht akzeptiert/);
  assert(perm(friend.id, P.Connect) === true && perm(gast2.id, P.Connect) === null);
  assert.match(await ui(host, "kick", { kind: "users", values: [friend.id] }), /raus und gesperrt/); assert.equal(perm(friend.id, P.Connect), false);
  assert.match(await ui(host, "kick", { kind: "users", values: [who.mod.id] }), /Teammitglieder/);
  assert.match(await ui(host, "unlock"), /Wieder offen/); inside.set(third.id, third);
  assert.match(await ui(host, "hide"), /Versteckt/); assert(perm(R.member, P.ViewChannel) === false && perm(third.id, P.ViewChannel) === true);
  assert.match(await ui(host, "show"), /sichtbar/); assert.equal(perm(R.member, P.ViewChannel), true);
  assert.match(await ui(host, "limit", { kind: "menu", values: ["5"] }), /Maximal 5/); assert.equal(raw().user_limit, 5);
  assert.equal(await ui(host, "name"), "modal");
  const rename = n => ui(host, "name", { kind: "modal", input: { name: n } });
  assert.match(await rename("Datenbanken"), /Umbenannt/); assert.equal(raw().name, "📚 Datenbanken");
  await rename("BWL"); assert.match(await rename("Rewe"), /nur 2 Umbenennungen/); assert.equal(raw().name, "📚 BWL");
  assert.match(await ui(host, "timer"), /Timer läuft/); assert.match(await ui(host, "timer"), /schon ein Timer/);
  for (const [k, t] of Object.entries(store.get("studyTimers"))) if (t.channel === rid) delete store.get("studyTimers")[k];
  // Besitzer weg: nur wer im Raum sitzt, kann übernehmen
  inside.delete(host.id); assert.match(await ui(friend, "owner"), /gehört/); assert.match(await ui(third, "lock"), /übernehmen/);
  assert.match(await ui(third, "owner"), /jetzt Besitzer/); assert.equal(store.get("tempVoice")[rid], third.id); assert.match(await ui(host, "lock"), /gehört/);
  assert.match(await ui(third, "newowner", { kind: "users", values: [host.id] }), /jetzt Besitzer/); assert.equal(store.get("tempVoice")[rid], host.id);
  tv.events.channelDelete({ id: rid }); assert(!store.get("tempVoice")[rid] && !store.get("tempVoiceState")[rid]);
  channels.splice(channels.indexOf(raw()), 1); g.channels.cache.delete(rid);
  // Lerntermine: anlegen, teilnehmen, Raum 5 Minuten vorher, danach aufräumen
  const mt = ctx.modules.meetings, tm = (m, o, more = {}) => act(m, { commandName: "termine", opts: o, ...more });
  const berlinDay = add => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", day: "2-digit" }).format(new Date(mt.when(add, "18:30")));
  assert.match(berlinDay("morgen"), /18:30/); assert(Math.abs(mt.when("morgen", "18") - mt.when("heute", "18") - 86400e3) <= 3600e3); assert.equal(mt.when("quatsch", "18:30"), null);
  assert.match(await tm(who.student, { sub: "hinzufuegen", thema: "X", datum: "heute", uhrzeit: "0:00" }), /schon vorbei/);
  assert.match(await tm(who.student, { sub: "hinzufuegen", thema: "X", datum: "31.02.", uhrzeit: "10:00" }), /Datum wie/);
  assert.match(await tm(who.student, { sub: "hinzufuegen", thema: "SQL üben", datum: "morgen", uhrzeit: "18:30", info: "Joins" }, { channelId: C.exams, channel: g.channels.cache.get(C.exams) }), /Termin steht/);
  const [mno, meet] = Object.entries(store.get("meetings").items)[0], tp = (m, w) => press(m, `termin:${w}:${mno}`);
  assert(meet.channel === C.meetings && messages.get(meet.message).embeds[0].title.includes("SQL üben"), "im Termin-Kanal");
  // Panel: genau eins, im eigenen Kanal, Termin per Formular
  const panels = () => [...messages.values()].filter(m => m.embeds[0]?.title.includes("Zusammen lernen"));
  const panelLast = () => panels().length === 1 && panels()[0].channel_id === C.meetingsPanel; assert(panelLast());
  assert.equal(await press(who.student, "termine:new"), "modal"); assert.match(await press(as(), "termine:new"), /zuerst die Regeln/);
  const formular = input => act(who.student, { kind: "modal", customId: "termine:form", input });
  assert.match(await formular({ thema: "Rewe", datum: "irgendwann", uhrzeit: "18:00" }), /Datum wie/);
  assert.match(await formular({ thema: "Rewe", datum: "morgen", uhrzeit: "18 Uhr", info: "" }), /Termin steht/); assert(panelLast());
  assert.match(await press(who.student, "termine:list"), /SQL üben[\s\S]*Rewe|Rewe[\s\S]*SQL üben/); assert.match(await press(who.mod, "termine:mine"), /keinem Termin/);
  const [rno, rt] = Object.entries(store.get("meetings").items).at(-1); assert.equal(rt.topic, "Rewe"); await press(who.student, `termin:cancel:${rno}`);
  const pal = as(R.member), stranger = as();
  assert.match(await tp(stranger, "join"), /zuerst die Regeln/); await tp(pal, "join"); assert.deepEqual(meet.users, [who.student.id, pal.id]);
  await tp(pal, "join"); assert.equal(meet.users.length, 1); await tp(pal, "join");
  assert.match(await tp(pal, "cancel"), /nur, wer den Termin/); assert.match(await tm(pal, { sub: "liste" }), /SQL üben[\s\S]*2 dabei/);
  const voiceCount = () => channels.filter(c => c.type === 2).length, v0 = voiceCount();
  await mt.tick(meet.at - 6 * 60e3); assert.equal(voiceCount(), v0, "nicht zu früh");
  await mt.tick(meet.at - 5 * 60e3); await mt.tick(meet.at - 4 * 60e3); assert.equal(voiceCount(), v0 + 1, "genau ein Raum");
  const mroom = channels.find(c => c.id === meet.room);
  assert(mroom.name === "📚 SQL üben" && mroom.parent_id === C.catVoice && store.get("tempVoice")[meet.room] === who.student.id);
  assert(sent.some(m => m.content?.includes(`<#${meet.room}>`) && m.content.includes(pal.id) && m.allowed_mentions.users.includes(pal.id)), "Teilnehmer erwähnt");
  // Auch laufende Termine stehen in den Listen
  assert.match(await press(who.student, "termine:mine"), new RegExp(`SQL üben[\\s\\S]*Läuft[\\s\\S]*${meet.room}`));
  assert.match(await press(who.mod, "termine:list"), /SQL üben[\s\S]*Noch teilnehmen/); assert.match(await tm(pal, { sub: "liste" }), /Läuft/);
  // Nur Teilnehmer sehen den Raum, Nachzügler per Knopf
  const mv = m => g.channels.cache.get(meet.room).permissionsFor(m).has([P.ViewChannel, P.Connect]), other = as(R.member);
  assert(mv(who.student) && mv(pal) && !mv(other) && !mv(stranger) && mv(who.mod));
  assert.match(await tp(stranger, "join"), /zuerst die Regeln/); assert.match(await tp(other, "join"), /Du bist dabei/); g.channels.cache.get(meet.room)._patch(mroom);
  assert(mv(other) && meet.users.includes(other.id));
  await tv.sweep(meet.at + 29 * 60e3); assert(channels.includes(mroom), "leerer Raum wartet");
  await tv.sweep(meet.at + 31 * 60e3); assert(!channels.includes(mroom), "danach weg"); g.channels.cache.delete(meet.room);
  const its = store.get("meetings").items, left = t => [t.message, ...(t.pings || []).map(p => p[1])].filter(k => messages.has(k)).length;
  assert.equal(left(meet), 2); await mt.tick(meet.at + 32 * 60e3); assert(!its[mno] && left(meet) === 0, "vorbei: Termin und Erwähnung gelöscht");
  // Absagen, niemand dabei, Bot war zu lange aus → kein Raum
  const plan2 = async () => { await tm(who.student, { sub: "hinzufuegen", thema: "BWL", datum: "morgen", uhrzeit: "10:00" }); return Object.entries(store.get("meetings").items).at(-1); };
  let [n2, m2] = await plan2(); m2.users.push(pal.id); assert.match(await tm(who.student, { sub: "absagen", nummer: n2 }), /abgesagt/); assert(sent.at(-1).content.includes(pal.id) && panelLast());
  await mt.tick(m2.cancelledAt + 29 * 60e3); assert.equal(left(m2), 2, "Absage bleibt kurz stehen"); await mt.tick(m2.cancelledAt + 30 * 60e3); assert(!its[n2] && left(m2) === 0); [n2, m2] = await plan2(); m2.users = []; await mt.tick(m2.at - 60e3); assert(!its[n2] && left(m2) === 0);
  [n2, m2] = await plan2(); await mt.tick(m2.at + 20 * 60e3); assert(!its[n2] && voiceCount() === v0);
  // „Meine Termine“: absagen bzw. austragen, auch wenn der Termin läuft
  const pick = (m, no) => act(m, { kind: "menu", customId: "termine:cancel", values: [no] });
  [n2, m2] = await plan2(); await press(pal, `termin:join:${n2}`); await mt.tick(m2.at - 60e3); assert(m2.status === "room" && voiceCount() === v0 + 1);
  const hasPal = () => channels.find(c => c.id === m2.room).permission_overwrites.some(o => o.id === pal.id); assert(hasPal());
  assert.match(await pick(pal, n2), /nicht mehr dabei/); assert(!hasPal() && !m2.users.includes(pal.id) && m2.status === "room");
  await press(pal, `termin:join:${n2}`); assert(hasPal());
  assert.match(await pick(who.student, n2), /ist abgesagt/); assert(m2.status === "cancelled" && voiceCount() === v0 && sent.at(-1).content.includes(pal.id)); g.channels.cache.delete(m2.room);
  await mt.tick(m2.cancelledAt + 29 * 60e3); assert(its[n2]); await mt.tick(m2.cancelledAt + 30 * 60e3); assert(!its[n2] && left(m2) === 0);
  assert.match(await pick(who.student, n2), /nicht mehr offen/);
  // /termine delete: nur Admins/Mods, auch laufende samt leerem Raum
  [n2, m2] = await plan2();
  const suggest = (m, sub) => act(m, { kind: "auto", opts: { sub, field: "nummer", typed: "bwl" } });
  assert.match(await suggest(who.mod, "delete"), new RegExp(`Nr. ${n2}: BWL`)); assert.equal(await suggest(pal, "delete"), "leer"); assert.equal(await suggest(pal, "absagen"), "leer"); assert.match(await suggest(who.student, "absagen"), /BWL/);
  assert.match(await tm(who.student, { sub: "delete", nummer: n2 }), /Nur Admins und Moderatoren/); assert(its[n2]);
  await mt.tick(m2.at - 60e3); assert(m2.room && voiceCount() === v0 + 1);
  assert.match(await tm(who.mod, { sub: "delete", nummer: n2 }), /ist gelöscht/); assert(!its[n2] && left(m2) === 0 && voiceCount() === v0); g.channels.cache.delete(m2.room);
  assert.match(await tm(who.admin, { sub: "delete", nummer: 999 }), /gibt es nicht/);
  await tm(who.student, { sub: "hinzufuegen", thema: "Umzug", datum: "morgen", uhrzeit: "10:00" });
  // Autodelete
  const { SnowflakeUtil } = require("discord.js"), ad = ctx.modules.autodelete, auto = (m, o) => act(m, { commandName: "autodelete", opts: o });
  const bwl = g.channels.cache.get(C.subject.bwl), H = 3600e3, N = Date.now();
  let step = 0; const put = (age, more = {}) => { const k = String(SnowflakeUtil.generate({ timestamp: N - age, increment: BigInt(++step) }));
    messages.set(k, { id: k, channel_id: bwl.id, author: user(who.student.id, false), content: "x", embeds: [], components: [], attachments: [], mentions: [], mention_roles: [], pinned: false, timestamp: new Date(N - age).toISOString(), type: 0, ...more }); return k; };
  assert.match(await auto(who.mod, { sub: "an", zeit: "1h", kanal: bwl }), /Nur Admins/);
  for (const z of ["abc", "0m", "31d", "5x"]) assert.match(await auto(who.admin, { sub: "an", zeit: z, kanal: bwl }), /Zeit wie/);
  assert.match(await auto(who.admin, { sub: "an", zeit: "1h", kanal: g.channels.cache.get(C.exams) }), /verwaltet der Bot selbst/);
  const before1 = put(5 * H);
  assert.match(await auto(who.admin, { sub: "an", zeit: "2h", kanal: bwl }), /nach \*\*2 Stunden\*\*\. Was vor/);
  const later1 = put(-10 * 60e3), later2 = put(-20 * 60e3), late = put(-2 * H), pin = put(-10 * 60e3, { pinned: true });
  await ad.tick(N + 1 * H); assert(messages.has(later1), "nicht zu früh");
  await ad.tick(N + 2.5 * H); assert(!messages.has(later1) && !messages.has(later2) && [before1, late, pin].every(k => messages.has(k)));
  assert.match(await auto(who.admin, { sub: "liste" }), /2 Stunden/);
  // auch alte, einzelne sehr alte, laufende Umfrage bleibt, kein Eintrag im Mod-Log
  const ancient = put(20 * 86400e3), pollId = put(6 * H); store.get("polls")[pollId] = { ended: false };
  assert.match(await auto(who.admin, { sub: "an", zeit: "1h", kanal: bwl, auch_alte: true }), /auch die alten/);
  await ad.tick(N + 60e3); assert(!messages.has(before1) && !messages.has(ancient) && [pollId, pin, late].every(k => messages.has(k)));
  const logged = messages.size; await ctx.modules.serverlog.events.messageDelete({ id: ancient, guild: g, author: who.student.user, channel: bwl, content: "x", attachments: new Map() }); assert.equal(messages.size, logged);
  assert.match(await auto(who.admin, { sub: "aus", kanal: bwl }), /nichts mehr/); await ad.tick(N + 9 * H); assert(messages.has(late));
  delete store.get("polls")[pollId]; [pollId, pin, late].forEach(k => messages.delete(k));
  assert.match(await act(who.student, { commandName: "umfrage", opts: { frage: "Lerntreffen?", optionen: "Mo;Di" } }), /gestartet/);
  for (const c of ["hilfe", "serverinfo", "userinfo", "setup"]) await act(who.admin, { commandName: c });

  // Umstieg von einer früheren Version: leere alte Bot-Kanäle weg, benutzte bleiben, verschobene ziehen um
  const oc = std("🎓 CAMPUS", 4), o1 = std("🍕・mensa-und-campus", 0, oc.id), o2 = std("📎・unterlagen", 0, oc.id), oa = std("👑・admin-chat", 0, oc.id);
  const m4 = say(o2, user(OWNER, false)), chatCh = channels.find(c => c.id === C.chat), uniCat = chatCh.parent_id;
  Object.assign(C, { catCampus: oc.id, campus: o1.id, files: o2.id, adminChat: oa.id }); chatCh.parent_id = oc.id; g.channels.cache.get(C.chat)._patch(chatCh);
  guild.public_updates_channel_id = oa.id; g._patch({ ...guild, roles: undefined });
  const logU = await ctx.modules.server.run(g);
  assert(!channels.includes(o1) && !channels.includes(oa) && channels.includes(o2) && channels.includes(oc), "nur leere alte Kanäle weg");
  assert(chatCh.parent_id === uniCat && C.campus === undefined && C.files === o2.id && logU.some(l => l.includes(o2.id)));
  for (const c of [o1, oa]) g.channels.cache.delete(c.id);
  messages.delete(m4); [oc, o2].forEach(drop); delete C.files; delete C.catCampus;

  // Rollen: normales /setup löscht nur alte Bot-Rollen, der Neuaufbau alle alten
  const mk = name => { const r = { ...roles[1], id: id(), managed: false, permissions: "0", position: 1, name }; roles.push(r); return r; };
  const botOld = mk("1️⃣ 1. Semester"), mine = mk("Meine Rolle"), foreign = Object.assign(mk("Musikbot"), { managed: true });
  store.set("selfRoles", { "📆 Semester|1. Semester": botOld.id });
  await ctx.modules.server.run(g);
  assert(!roles.includes(botOld) && roles.includes(mine) && roles.includes(foreign));

  // Vorgegebene Termine: einmalig, gelöschte kommen nicht wieder
  const plan = require(path.join(root, "src", "exams.js"));
  for (const e of plan) assert(uni.parseDate(e.date, e.time) && e.end > e.time, e.name);
  const items = store.get("exams").items, had = Object.keys(items).length, extra = [{ name: "Seed", date: "04.01.2098", time: "11:30", end: "12:30", room: "C 331" }];
  uni.seed(extra); uni.seed(extra); assert.equal(Object.keys(items).length, had + 1);
  delete items[Object.keys(items).at(-1)]; uni.seed(extra); assert.equal(Object.keys(items).length, had);

  // ---- Alles löschen & neu
  const boss = who.admin, oldIds = channels.map(c => c.id), wipeForm = t => act(boss, { kind: "modal", customId: "setup:wipe", input: { confirm: t } });
  const waiting = as(); await send(waiting);
  assert.match(await act(who.student, { kind: "modal", customId: "setup:wipe", input: { confirm: "LÖSCHEN" } }), /Nur Administratoren/);
  assert.equal(await act(boss, { kind: "button", customId: "setup:wipe" }), "modal");
  assert.match(await wipeForm("nein"), /nichts gelöscht/);
  assert.deepEqual(channels.map(c => c.id), oldIds, "ohne Bestätigung bleibt alles");
  await wipeForm("löschen");
  assert(!channels.some(c => oldIds.includes(c.id)), "alle alten Kanäle weg");
  assert(!roles.includes(mine) && roles.includes(foreign) && require(dir + "/src/layout").ROLES.every(r => roles.some(x => x.name === r.name)), "nur alte Rollen weg");
  const now = c => channels.some(k => k.id === c);
  assert.equal(channels.length, count[1]);
  assert([C.rules, C.approvals, C.exams, C.subject.bwl].every(now) && guild.rules_channel_id === C.rules);
  assert.match(lastIn(C.approvals).embeds[0].description, new RegExp(`${oldIds.length} alte`));
  assert(!lastIn(C.approvals).embeds[0].description.includes("⚠️"), lastIn(C.approvals).embeds[0].description);
  assert([...messages.values()].some(m => m.channel_id === C.approvals && m.embeds[0]?.description.includes(waiting.id)), "offene Anfrage ist mit umgezogen");
  assert.match(lastIn(C.exams).embeds[0].description, /Datenbanken/);
  assert([...messages.values()].some(m => m.channel_id === C.meetings && m.embeds[0]?.title.includes("Umzug")) && panels().length === 1, "offener Termin zieht mit um");

  assert.deepEqual([...slow], [], "zu spät geantwortet");

  // ---- Willkommens-Bild
  const card = require(dir + "/src/welcomecard");
  assert.deepEqual(errors, []);
  if (card.available()) { const png = await card.render({ name: "Constantin", avatarUrl: "http://127.0.0.1:1", number: 1, server: config.brand.name, color: config.brand.color }); assert(png.length > 5000); if (process.env.CARD) fs.writeFileSync(process.env.CARD, png); }

  console.log(log1.join("\n") + `\n--- 2. Lauf ---\n${log2.join("\n")}\n✅ ${cmds.length} Befehle, ${count[0] - 2} Rollen, ${count[1]} Kanäle & Kategorien, ${expect.length} Rechte-Prüfungen und Bedienung ok`);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
})().catch(e => { console.error("❌", e, errors); process.exit(1); });
