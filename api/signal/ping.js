'use strict';

const { MAX_PLAYERS_PER_ROOM, getKvConfig, kvCmd, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled } = applyCorsAndParse(req, res);
  if (handled) return;

  const cfg = getKvConfig();
  let redisOk = false;
  let redisLatencyMs = null;
  if (cfg && req.query?.verify === '1') {
    const t0 = Date.now();
    try {
      const pong = await kvCmd(cfg, 'PING');
      redisOk = pong === 'PONG';
      redisLatencyMs = Date.now() - t0;
    } catch {
      redisOk = false;
    }
  }

  return res.status(200).json({
    ok: true,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    ws: false,
    platform: 'vercel-serverless',
    storageMode: cfg ? 'kv' : 'memory',
    ...(cfg && req.query?.verify === '1' ? { redisOk, redisLatencyMs } : {})
  });
};
