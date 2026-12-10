'use strict';

const { MAX_PLAYERS_PER_ROOM, getRoom, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled } = applyCorsAndParse(req, res);
  if (handled) return;

  const code = String(req.query?.roomCode || '').trim().toUpperCase();
  const rm = await getRoom(code);
  if (!rm) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  return res.status(200).json({
    ok: true,
    roomCode: code,
    hostPeerId: rm.hostPeerId,
    playerCount: Object.keys(rm.peers || {}).length,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    modeConfig: rm.modeConfig || null
  });
};
