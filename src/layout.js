// Aufbau des Servers: Rollen, Kategorien und Kanäle, die /setup anlegt. Hier kannst du alles umbenennen oder ergänzen.
// Die Fächer stehen nicht hier, sondern werden in Discord mit /fach verwaltet (Startwerte: SUBJECTS unten).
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

// Fächer beim ersten /setup, danach mit /fach ändern
const SUBJECTS = [
  { id: "bwl", name: "BWL", emoji: "📊" },
  { id: "datenbanken", name: "Datenbanken", emoji: "💾" },
  { id: "programmieren", name: "Programmieren", emoji: "☕" },
  { id: "rechnungswesen", name: "Rechnungswesen", emoji: "🧮" }
];

// access:
//   public   alle sehen & lesen (auch ohne Freischaltung)     read     Studenten lesen, Moderator+ schreibt
//   write    Studenten lesen & schreiben                           voice    Studenten reden
//   log      Studenten lesen, nur der Bot schreibt                 silent   Studenten können rein, niemand spricht
//   listen   wie silent, auch ohne Bildschirm teilen               stats    alle sehen, niemand kann rein
//   mod / admin   nur Moderator+ / Admin+                          modlog   Moderator+ liest, nur der Bot schreibt
const START = [
  { key: "catStats", name: "📊 ÜBERBLICK", access: "stats", channels: [
    { key: "counters.members", counter: "members" },
    { key: "counters.exam", counter: "exam" }
  ] },
  { key: "catStart", name: "📌 START", access: "public", channels: [
    { key: "welcome", name: "👋・willkommen", topic: "Schön, dass du da bist!" },
    { key: "rules", name: "📜・regeln", topic: "Regeln akzeptieren, dann schaltet dich ein Admin frei" },
    { key: "news", name: "📢・ankündigungen", topic: "Wichtiges rund um Uni und Server", announcement: true },
    { key: "guide", name: "🧭・so-gehts", access: "log", topic: "Was der Bot kann" },
    { key: "selfRoles", name: "🎭・rollen", access: "log", topic: "Studiengang, Semester und Benachrichtigungen" }
  ] },
  { key: "catCampus", name: "🎓 CAMPUS", access: "write", channels: [
    { key: "chat", name: "💬・uni-chat", topic: "Alles rund um die Uni" },
    { key: "intro", name: "🙋・vorstellung", topic: "Studiengang, Semester, wo arbeitest du?", slowmode: 60 },
    { key: "timetable", name: "🗓️・stundenplan", topic: "Stundenpläne, Raumänderungen, Ausfälle" },
    { key: "campus", name: "🍕・mensa-und-campus", topic: "Mensa, Parken, Bus und Bahn, Treffen" },
    { key: "polls", name: "🗳️・umfragen", topic: "Abstimmung starten mit /umfrage" },
    { key: "offtopic", name: "😂・off-topic" }
  ] },
  { key: "catLearn", name: "📚 LERNEN", access: "write", channels: [
    { key: "exams", name: "📅・klausuren", access: "log", topic: "Klausuren, Testate und Abgaben – Eintragen: /klausur import oder /klausur eintragen" },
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
  ] }
];

const END = [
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

/** Eine Kategorie pro Fach. Archivierte Fächer bleiben lesbar. */
const subjectCategory = s => ({ key: `subjects.${s.id}.category`, name: `${s.archived ? "📦" : s.emoji} ${s.name.toUpperCase()}`, access: s.archived ? "read" : "write", channels: [
  { key: `subjects.${s.id}.chat`, name: `💬・${s.id}-chat`, topic: `Alles zu ${s.name}` },
  { key: `subjects.${s.id}.questions`, name: `❓・${s.id}-fragen`, topic: "Frage einfach reinschreiben – der Bot macht einen Thread daraus" },
  { key: `subjects.${s.id}.files`, name: `📎・${s.id}-unterlagen`, topic: "Eigene Zusammenfassungen, Lernzettel und Links" }
] });

/** Kompletter Aufbau: Start, aktive Fächer, archivierte Fächer, Team */
const layout = subjects => [...START, ...subjects.filter(s => !s.archived).map(subjectCategory), ...subjects.filter(s => s.archived).map(subjectCategory), ...END];

module.exports = { ROLES, SUBJECTS, layout, subjectCategory };
