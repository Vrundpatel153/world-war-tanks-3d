'use strict';

const { pollRoomQueue, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled } = applyCorsAndParse(req, res);
  if (handled) return;

  const code = String(req.query?.roomCode || '').trim().toUpperCase();
  const peerId = String(req.query?.peerId || '').trim();
  if (!code || !peerId) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  const state = await pollRoomQueue(code, peerId);
  if (!state) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  return res.status(200).json({
    ok: true,
    messages: state.messages,
    hostPeerId: state.hostPeerId,
    modeConfig: state.modeConfig || null
  });
};
