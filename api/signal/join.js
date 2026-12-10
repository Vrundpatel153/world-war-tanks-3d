'use strict';

const {
  MAX_PLAYERS_PER_ROOM,
  getRoom,
  saveRoom,
  enqueueMessage,
  applyCorsAndParse
} = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const code = String(body.roomCode || '').trim().toUpperCase();
  const peerId = String(body.peerId || '').trim();
  if (!code || !peerId) return res.status(400).json({ ok: false, error: 'MISSING_ROOM_OR_PEER' });

  const rm = await getRoom(code);
  if (!rm) return res.status(404).json({ ok: false, error: 'ROOM_NOT_FOUND' });

  const peerCount = Object.keys(rm.peers || {}).length;
  if (!rm.peers[peerId] && peerCount >= MAX_PLAYERS_PER_ROOM) {
    return res.status(409).json({ ok: false, error: 'ROOM_FULL' });
  }

  const usedSlots = new Set(Object.values(rm.peers || {}).map(p => Number(p.slot)));
  let slot = 0;
  for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) {
    if (!usedSlots.has(i)) { slot = i; break; }
  }

  rm.peers[peerId] = {
    peerId,
    callsign: String(body.callsign || `TANK-${slot + 1}`).slice(0, 18),
    colorId: body.colorId !== undefined && body.colorId !== null ? Number(body.colorId) : slot,
    slot
  };
  rm.lastSeen ||= {};
  rm.lastSeen[peerId] = Date.now();

  enqueueMessage(rm, rm.hostPeerId, {
    kind: 'peer-join',
    fromId: peerId,
    payload: rm.peers[peerId]
  });

  await saveRoom(code, rm);
  return res.status(200).json({
    ok: true,
    roomCode: code,
    hostPeerId: rm.hostPeerId,
    slot,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    modeConfig: rm.modeConfig || null
  });
};
