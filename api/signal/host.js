'use strict';

const {
  MAX_PLAYERS_PER_ROOM,
  getRoom,
  saveRoom,
  generateRoomCode,
  applyCorsAndParse
} = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const peerId = String(body.peerId || '').trim();
  const reqCode = String(body.roomCode || '').trim().toUpperCase();
  if (!peerId) return res.status(400).json({ ok: false, error: 'MISSING_PEER_ID' });

  let code = (reqCode.length >= 4 && reqCode.length <= 10 && /^[A-Z0-9]+$/.test(reqCode))
    ? reqCode
    : generateRoomCode();
  for (let i = 0; i < 8; i++) {
    if (!(await getRoom(code))) break;
    code = generateRoomCode();
  }

  const modeConfig = (body.modeConfig && typeof body.modeConfig === 'object')
    ? body.modeConfig
    : { modeType: 'mp_classic_ffa', arenaTheme: 'alpha', matchDurationSec: 180, killTarget: 20 };

  const room = {
    roomCode: code,
    hostPeerId: peerId,
    modeConfig,
    peers: {
      [peerId]: {
        peerId,
        callsign: String(body.callsign || 'COMMANDER').slice(0, 18),
        colorId: Number(body.colorId) || 0,
        slot: 0
      }
    },
    queues: {},
    lastSeen: { [peerId]: Date.now() },
    updatedMs: Date.now()
  };

  await saveRoom(code, room);
  return res.status(200).json({
    ok: true,
    roomCode: code,
    hostPeerId: peerId,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    modeConfig
  });
};
