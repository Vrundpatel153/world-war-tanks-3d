'use strict';

const { joinRoomPeer, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const code = String(body.roomCode || '').trim().toUpperCase();
  const peerId = String(body.peerId || '').trim();
  if (!code || !peerId) return res.status(400).json({ ok: false, error: 'MISSING_ROOM_OR_PEER' });

  const result = await joinRoomPeer(code, {
    peerId,
    callsign: body.callsign,
    colorId: body.colorId
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({ ok: false, error: result.error });
  }
  return res.status(200).json(result);
};
