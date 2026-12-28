// Team-Statistik: zählt Tickets, Support-Fälle usw. je Teammitglied und Woche
"use strict";

module.exports = store => {
  const data = store.get("teamStats", { weeks: {}, total: {} }); // weeks["2026-W51"][userId][kind] = n

  function week(d = new Date()) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const year = t.getUTCFullYear();
    const no = Math.ceil(((t - Date.UTC(year, 0, 1)) / 86400e3 + 1) / 7);
    return `${year}-W${String(no).padStart(2, "0")}`;
  }

  function add(userId, kind, n = 1) {
    if (!userId) return;
    const w = data.weeks[week()] = data.weeks[week()] || {};
    const u = w[userId] = w[userId] || {};
    u[kind] = (u[kind] || 0) + n;
    const t = data.total[userId] = data.total[userId] || {};
    t[kind] = (t[kind] || 0) + n;
    // nur die letzten 12 Wochen behalten
    const keys = Object.keys(data.weeks).sort();
    while (keys.length > 12) delete data.weeks[keys.shift()];
    store.set("teamStats", data);
  }

  return { add, week, get: (w = week()) => data.weeks[w] || {}, total: () => data.total };
};
