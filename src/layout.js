// Aufbau des Servers: Rollen, Kategorien und Kanäle, die /setup anlegt. Hier kannst du alles umbenennen oder ergänzen.
"use strict";
const { PermissionFlagsBits: P } = require("discord.js");

// Reihenfolge = Reihenfolge in der Rollenliste (höchste zuerst). key → config.roles.…
const ROLES = [
  { key: "ranks.owner", name: "👑 Owner", color: "#F1C40F", hoist: true, permissions: [P.Administrator] },
  { key: "ranks.admin", name: "🛡️ Admin", color: "#FF7A1A", hoist: true, permissions: [P.Administrator] },
  { key: "ranks.moderator", name: "⚔️ Moderator", color: "#2ECC71", hoist: true, permissions: [
    P.KickMembers, P.BanMembers, P.ModerateMembers, P.ManageMessages, P.ManageThreads, P.ManageNicknames,
    P.MuteMembers, P.DeafenMembers, P.MoveMembers, P.ManageEvents, P.ViewAuditLog] },
  { key: "bots", name: "🤖 Bot", color: "#5865F2", hoist: true, permissions: [] }, // bekommt jeder Bot automatisch
  { key: "member", name: "🎓 Student", color: "#3B82F6", hoist: true, permissions: [] } // nach „Regeln akzeptieren“, Owner/Admins können ablehnen
];

// Vorschläge beim Eintragen von Klausuren (freier Text geht auch)
const MODULES = ["Datenbanken", "Grundlagen der BWL", "Grundlagen und Konzepte höherer Programmiersprachen", "Rechnungswesen"];

// access:
//   public   alle sehen & lesen (auch ohne Freischaltung)     write   Studenten lesen & schreiben     voice   Studenten reden
//   log      Studenten lesen, nur der Bot schreibt            admin   nur Admins                      modlog  Moderator+ liest, nur der Bot schreibt
//   stats    alle sehen, niemand kann rein (Live-Anzeige)
const LAYOUT = [
  { key: "catStats", name: "📊 ÜBERBLICK", access: "stats", channels: [
    { key: "counters.exam", counter: "exam" },
    { key: "counters.members", counter: "members" }
  ] },
  { key: "catStart", name: "📌 START", access: "public", channels: [
    { key: "rules", name: "📜・regeln", topic: "Regeln akzeptieren, dann siehst du alle Kanäle" },
    { key: "news", name: "📢・ankündigungen", topic: "Wichtiges rund um Uni und Server", announcement: true }
  ] },
  { key: "catUni", name: "🎓 UNI", access: "write", channels: [
    { key: "chat", name: "💬・uni-chat", topic: "Alles rund um Wirtschaftsinformatik" },
    { key: "exams", name: "📅・klausuren", access: "log", topic: "Eintragen: /klausur eintragen oder /klausur import" },
    { key: "meetingsPanel", name: "➕・termin-erstellen", access: "log", topic: "Lerntermin anlegen: auf „Termin erstellen“ klicken" },
    { key: "meetings", name: "📆・lerntermine", access: "log", topic: "Hier teilnehmen – 5 Minuten vorher öffnet sich der Lernraum" }
  ] },
  // Ein Kanal pro Fach für alles: Fragen, Unterlagen, Links
  { key: "catSubjects", name: "📚 FÄCHER", access: "write", channels: [
    { key: "subject.db", name: "💾・datenbanken", topic: "Fragen, Unterlagen, Links – alles zu Datenbanken" },
    { key: "subject.bwl", name: "📊・bwl", topic: "Fragen, Unterlagen, Links – alles zu Grundlagen der BWL" },
    { key: "subject.prog", name: "☕・programmieren", topic: "Fragen, Unterlagen, Links – alles zum Programmieren" },
    { key: "subject.rewe", name: "🧮・rechnungswesen", topic: "Fragen, Unterlagen, Links – alles zu Rechnungswesen" }
  ] },
  { key: "catVoice", name: "🔊 LERNRÄUME", access: "voice", channels: [
    { key: "tempVoiceCreate", name: "➕ Lernraum erstellen", voice: true },
    { key: "voice1", name: "📚 Lernraum 1", voice: true },
    { key: "voice2", name: "📚 Lernraum 2", voice: true }
  ] },
  { key: "catTeam", name: "🔒 TEAM", access: "admin", channels: [
    { key: "approvals", name: "🛂・anfragen", topic: "Wer ist neu? Nur Owner und Admins können ablehnen" },
    { key: "modLog", name: "🛡️・mod-log", access: "modlog" }
  ] }
];

module.exports = { ROLES, MODULES, LAYOUT };
