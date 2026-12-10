'use strict';

const { MAX_PLAYERS_PER_ROOM, getKvConfig, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled } = applyCorsAndParse(req, res);
  if (handled) return;

  const hasKv = Boolean(getKvConfig());
  return res.status(200).json({
    ok: true,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    ws: false,
    platform: 'vercel-serverless',
    storageMode: hasKv ? 'kv' : 'memory'
  });
};
