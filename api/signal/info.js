'use strict';

const { getRoomInfo, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled } = applyCorsAndParse(req, res);
  if (handled) return;

  const code = String(req.query?.roomCode || '').trim().toUpperCase();
  const info = await getRoomInfo(code);
  if (!info) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  return res.status(200).json({ ok: true, ...info });
};
