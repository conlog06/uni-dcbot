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
  { key: "member", name: "🎓 Student", color: "#3B82F6", hoist: true, permissions: [] } // erst nach Bestätigung durch Owner/Admin
];

// Vorschläge beim Eintragen von Klausuren (freier Text geht auch)
const MODULES = ["Datenbanken", "Grundlagen der BWL", "Grundlagen und Konzepte höherer Programmiersprachen", "Rechnungswesen"];

// access:
//   public   alle sehen & lesen (auch ohne Freischaltung)     read     Studenten lesen, Moderator+ schreibt
//   write    Studenten lesen & schreiben                           voice    Studenten reden
//   log      Studenten lesen, nur der Bot schreibt                 silent   Studenten können rein, niemand spricht
//   listen   wie silent, auch ohne Bildschirm teilen               stats    alle sehen, niemand kann rein
//   mod / admin   nur Moderator+ / Admin+                          modlog   Moderator+ liest, nur der Bot schreibt
const LAYOUT = [
  { key: "catStats", name: "📊 ÜBERBLICK", access: "stats", channels: [
    { key: "counters.members", counter: "members" },
    { key: "counters.exam", counter: "exam" }
  ] },
  { key: "catStart", name: "📌 START", access: "public", channels: [
    { key: "welcome", name: "👋・willkommen", topic: "Schön, dass du da bist!" },
    { key: "rules", name: "📜・regeln", topic: "Regeln akzeptieren, dann schaltet dich ein Admin frei" },
    { key: "news", name: "📢・ankündigungen", topic: "Wichtiges rund um Uni und Server", announcement: true },
    { key: "guide", name: "🧭・so-gehts", access: "log", topic: "Was der Bot kann" },
    { key: "selfRoles", name: "🎭・rollen", access: "log", topic: "Semester und Benachrichtigungen" }
  ] },
  { key: "catCampus", name: "🎓 CAMPUS", access: "write", channels: [
    { key: "chat", name: "💬・uni-chat", topic: "Alles rund um Wirtschaftsinformatik" },
    { key: "intro", name: "🙋・vorstellung", topic: "Semester, Betrieb, Hobbys?", slowmode: 60 },
    { key: "timetable", name: "🗓️・stundenplan", topic: "Stundenpläne, Raumänderungen, Ausfälle" },
    { key: "campus", name: "🍕・mensa-und-campus", topic: "Mensa, Parken, Bus und Bahn, Treffen" },
    { key: "polls", name: "🗳️・umfragen", topic: "Abstimmung starten mit /umfrage" },
    { key: "offtopic", name: "😂・off-topic" }
  ] },
  { key: "catLearn", name: "📚 LERNEN", access: "write", channels: [
    { key: "exams", name: "📅・klausuren", access: "log", topic: "Klausuren, Testate und Abgaben – Eintragen: /klausur import oder /klausur eintragen" },
    { key: "questions", name: "❓・fragen", topic: "Modul und Frage reinschreiben – der Bot macht einen Thread daraus" },
    { key: "files", name: "📎・unterlagen", topic: "Eigene Zusammenfassungen und Lernzettel – Modul dazuschreiben" },
    { key: "timer", name: "⏱️・lern-timer", topic: "Zusammen lernen: /lernen start · Rangliste: /lernen stand" },
    { key: "groups", name: "🤝・lerngruppen", topic: "Fach, Zeit, online oder vor Ort?" },
    { key: "links", name: "🔗・links-und-tools", topic: "Nützliche Seiten, Tools und Videos" }
  ] },
  { key: "catVoice", name: "🔊 LERNRÄUME", access: "voice", channels: [
    { key: "tempVoiceCreate", name: "➕ Lernraum erstellen", voice: true },
    { key: "voice1", name: "📚 Lernraum 1", voice: true },
    { key: "voice2", name: "📚 Lernraum 2", voice: true },
    { key: "silent", name: "🤫 Stilles Lernen", voice: true, access: "silent" },
    { key: "breakRoom", name: "☕ Pausenraum", voice: true },
    { key: "afk", name: "💤 AFK", voice: true, access: "listen" }
  ] },
  { key: "catTeam", name: "🔒 TEAM", access: "mod", channels: [
    { key: "approvals", name: "🛂・anfragen", access: "admin", topic: "Wer darf rein? Nur Owner und Admins können bestätigen" },
    { key: "teamChat", name: "💼・team-chat" },
    { key: "adminChat", name: "👑・admin-chat", access: "admin" },
    { key: "modLog", name: "🛡️・mod-log", access: "modlog" },
    { key: "serverLog", name: "🧾・server-log", access: "modlog" },
    { key: "botLog", name: "🐞・bot-log", access: "admin" },
    { key: "teamVoice", name: "🔒 Team-Talk", voice: true }
  ] }
];

module.exports = { ROLES, MODULES, LAYOUT };
