'use strict';

const { getRoom, saveRoom, enqueueMessage, applyCorsAndParse } = require('./_store');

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

  const rm = await getRoom(code);
  if (!rm) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  enqueueMessage(rm, toId, { kind, fromId, payload: body.payload });
  await saveRoom(code, rm);
  return res.status(200).json({ ok: true });
};
