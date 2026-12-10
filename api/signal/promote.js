'use strict';

const { promoteRoomHost, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const code = String(body.roomCode || '').trim().toUpperCase();
  const candidateId = String(body.peerId || '').trim();
  const promoted = await promoteRoomHost(code, candidateId);
  if (!promoted) {
    return res.status(404).json({ ok: false, error: 'ROOM_OR_PEER_NOT_FOUND' });
  }

  return res.status(200).json({ ok: true, ...promoted });
};
