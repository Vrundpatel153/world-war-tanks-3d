'use strict';

const { pushRoomSignal, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const code = String(body.roomCode || '').trim().toUpperCase();
  const fromId = String(body.fromId || '').trim();
  const toId = String(body.toId || '').trim();
  const kind = String(body.kind || '').trim();
  if (!code || !fromId || !toId || !kind) {
    return res.status(400).json({ ok: false, error: 'INVALID_SIGNAL' });
  }

  const delivered = await pushRoomSignal(code, toId, { kind, fromId, payload: body.payload });
  if (!delivered) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  return res.status(200).json({ ok: true });
};
