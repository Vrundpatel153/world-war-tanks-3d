'use strict';

const {
  getRoom,
  saveRoom,
  deleteRoom,
  electNextHost,
  enqueueMessage,
  applyCorsAndParse
} = require('./_store');

module.exports = async function handler(req, res) {
  const { handled, body } = applyCorsAndParse(req, res);
  if (handled) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });

  const code = String(body.roomCode || '').trim().toUpperCase();
  const peerId = String(body.peerId || '').trim();
  const rm = await getRoom(code);

  if (rm && peerId && rm.peers) {
    delete rm.peers[peerId];
    if (rm.queues) delete rm.queues[peerId];

    const remaining = Object.keys(rm.peers);
    if (remaining.length === 0) {
      await deleteRoom(code);
    } else if (peerId === rm.hostPeerId) {
      const nextHost = electNextHost(rm, peerId);
      if (!nextHost) {
        await deleteRoom(code);
      } else {
        rm.hostPeerId = nextHost;
        for (const pid of remaining) {
          enqueueMessage(rm, pid, {
            kind: 'host-migrated',
            fromId: peerId,
            payload: { newHostId: nextHost, oldHostId: peerId, roomCode: code }
          });
        }
        await saveRoom(code, rm);
      }
    } else {
      enqueueMessage(rm, rm.hostPeerId, { kind: 'peer-leave', fromId: peerId, payload: null });
      await saveRoom(code, rm);
    }
  }

  return res.status(200).json({ ok: true });
};
