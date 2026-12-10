'use strict';

const { leaveRoomPeer, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const code = String(body.roomCode || '').trim().toUpperCase();
  const peerId = String(body.peerId || '').trim();
  await leaveRoomPeer(code, peerId);

  return res.status(200).json({ ok: true });
};
