'use strict';

const { MAX_PLAYERS_PER_ROOM, createRoom, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const peerId = String(body.peerId || '').trim();
  if (!peerId) return res.status(400).json({ ok: false, error: 'MISSING_PEER_ID' });

  const modeConfig = (body.modeConfig && typeof body.modeConfig === 'object')
    ? body.modeConfig
    : { modeType: 'mp_classic_ffa', arenaTheme: 'alpha', matchDurationSec: 180, killTarget: 20 };

  const hostPeer = {
    peerId,
    callsign: String(body.callsign || 'COMMANDER').slice(0, 18),
    colorId: Number(body.colorId) || 0,
    slot: 0,
    lastSeenMs: Date.now()
  };

  const { roomCode } = await createRoom({
    preferredCode: body.roomCode,
    hostPeerId: peerId,
    modeConfig,
    hostPeer
  });

  return res.status(200).json({
    ok: true,
    roomCode,
    hostPeerId: peerId,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    modeConfig
  });
};
