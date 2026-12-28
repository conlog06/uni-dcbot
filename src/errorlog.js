// Bot-Fehler zusätzlich in einen Discord-Kanal (channels.botLog) – gleiche Fehler max. 1× pro 10 Minuten.
"use strict";

module.exports = (client, config, util) => {
  const seen = new Map();
  const recent = [];

  async function log(where, e) {
    const msg = String(e?.stack || e?.message || e).split("\n").slice(0, 6).join("\n");
    console.error(`[${where}]`, e);
    recent.unshift({ at: Date.now(), where, msg: String(e?.message || e).slice(0, 200) });
    recent.length = Math.min(recent.length, 20);
    const key = where + (e?.message || e);
    if (Date.now() - (seen.get(key) || 0) < 10 * 60_000) return;
    seen.set(key, Date.now());
    if (!config.channels?.botLog || !client.isReady()) return;
    const ch = await util.channel(client, config.channels.botLog).catch(() => null);
    if (ch) await ch.send({ embeds: [util.embed(`🐞 Fehler: ${where}`.slice(0, 250), "```\n" + msg.slice(0, 3800) + "\n```").setColor(0xe74c3c)] }).catch(() => {});
  }

  return { log, recent };
};
