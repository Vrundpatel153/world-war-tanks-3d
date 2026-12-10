'use strict';

const { getRoom, saveRoom, enqueueMessage, applyCorsAndParse } = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const code = String(body.roomCode || '').trim().toUpperCase();
  const candidateId = String(body.peerId || '').trim();
  const rm = await getRoom(code);
  if (!rm || !rm.peers || !rm.peers[candidateId]) {
    return res.status(404).json({ ok: false, error: 'ROOM_OR_PEER_NOT_FOUND' });
  }

  const oldHost = rm.hostPeerId;
  rm.hostPeerId = candidateId;
  for (const pid of Object.keys(rm.peers)) {
    if (pid !== candidateId) {
      enqueueMessage(rm, pid, {
        kind: 'host-migrated',
        fromId: candidateId,
        payload: { newHostId: candidateId, oldHostId: oldHost, roomCode: code }
      });
    }
  }

  await saveRoom(code, rm);
  return res.status(200).json({ ok: true, hostPeerId: candidateId, roomCode: code });
};
