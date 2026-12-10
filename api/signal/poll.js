'use strict';

const { getRoom, saveRoom, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled } = applyCorsAndParse(req, res);
  if (handled) return;

  const code = String(req.query?.roomCode || '').trim().toUpperCase();
  const peerId = String(req.query?.peerId || '').trim();
  if (!code || !peerId) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  const rm = await getRoom(code);
  if (!rm) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  rm.lastSeen ||= {};
  rm.lastSeen[peerId] = Date.now();
  rm.queues ||= {};
  const msgs = Array.isArray(rm.queues[peerId]) ? rm.queues[peerId].slice() : [];
  rm.queues[peerId] = [];

  if (msgs.length > 0) {
    await saveRoom(code, rm);
  }

  return res.status(200).json({
    ok: true,
    messages: msgs,
    hostPeerId: rm.hostPeerId,
    modeConfig: rm.modeConfig || null
  });
};
