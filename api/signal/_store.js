'use strict';

const MAX_PLAYERS_PER_ROOM = 12;
const ROOM_TTL_SEC = 3600;
const KEY_PREFIX = 'wwt_room:';

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

function metaKey(code) { return `${KEY_PREFIX}${code}:meta`; }
function peersKey(code) { return `${KEY_PREFIX}${code}:peers`; }
function queueKey(code, peerId) { return `${KEY_PREFIX}${code}:q:${peerId}`; }

function getMemRooms() {
  if (!globalThis.__wwtVercelRooms) {
    globalThis.__wwtVercelRooms = new Map();
  }
  return globalThis.__wwtVercelRooms;
}

function pruneMemRooms() {
  const rooms = getMemRooms();
  const now = Date.now();
  for (const [code, rm] of rooms.entries()) {
    if (now - (rm.updatedMs || 0) > ROOM_TTL_SEC * 1000) {
      rooms.delete(code);
    }
  }
}

async function kvCmd(cfg, ...args) {
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(args)
  });
  if (!res.ok) throw new Error(`KV_HTTP_${res.status}`);
  const data = await res.json();
  if (data && data.error) throw new Error(data.error);
  return data ? data.result : null;
}

async function kvPipeline(cfg, commands) {
  if (!commands.length) return [];
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });
  if (!res.ok) throw new Error(`KV_PIPE_HTTP_${res.status}`);
  const arr = await res.json();
  if (!Array.isArray(arr)) throw new Error('KV_PIPE_INVALID');
  return arr.map(item => {
    if (item && item.error) throw new Error(item.error);
    return item ? item.result : null;
  });
}

function parseMeta(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return null; }
}

function parsePeersHash(raw) {
  const out = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const k = String(raw[i]);
      try { out[k] = JSON.parse(raw[i + 1]); } catch {}
    }
    return out;
  }
  if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'string') {
        try { out[k] = JSON.parse(v); } catch {}
      } else if (v && typeof v === 'object') {
        out[k] = v;
      }
    }
  }
  return out;
}

function generateRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function electNextHost(peersMap, excludePeerId = null) {
  const list = Object.values(peersMap || {}).filter(p => p && p.peerId !== excludePeerId);
  if (list.length === 0) return null;
  list.sort((a, b) => (Number(a.slot) - Number(b.slot)) || String(a.peerId).localeCompare(String(b.peerId)));
  return list[0].peerId;
}

function enqueueMemMessage(rm, toPeerId, msg) {
  rm.queues ||= {};
  if (!Array.isArray(rm.queues[toPeerId])) rm.queues[toPeerId] = [];
  rm.queues[toPeerId].push(msg);
  if (rm.queues[toPeerId].length > 120) {
    rm.queues[toPeerId].splice(0, rm.queues[toPeerId].length - 120);
  }
}

async function createRoom({ preferredCode = '', hostPeerId, modeConfig, hostPeer }) {
  const cfg = getKvConfig();
  const cleanPref = String(preferredCode || '').trim().toUpperCase();
  const hasExplicit = cleanPref.length >= 4 && cleanPref.length <= 10 && /^[A-Z0-9]+$/.test(cleanPref);
  const now = Date.now();

  if (cfg) {
    let code = hasExplicit ? cleanPref : generateRoomCode();
    const meta = {
      roomCode: code,
      hostPeerId,
      modeConfig,
      updatedMs: now
    };
    if (!hasExplicit) {
      for (let i = 0; i < 8; i++) {
        meta.roomCode = code;
        const ok = await kvCmd(cfg, 'SET', metaKey(code), JSON.stringify(meta), 'EX', ROOM_TTL_SEC, 'NX');
        if (ok === 'OK') break;
        code = generateRoomCode();
      }
    } else {
      await kvCmd(cfg, 'SET', metaKey(code), JSON.stringify(meta), 'EX', ROOM_TTL_SEC);
    }

    await kvPipeline(cfg, [
      ['DEL', peersKey(code)],
      ['HSET', peersKey(code), hostPeerId, JSON.stringify(hostPeer)],
      ['EXPIRE', peersKey(code), ROOM_TTL_SEC]
    ]);
    return { roomCode: code, meta };
  }

  pruneMemRooms();
  const rooms = getMemRooms();
  let code = hasExplicit ? cleanPref : generateRoomCode();
  if (!hasExplicit) {
    for (let i = 0; i < 8; i++) {
      if (!rooms.has(code)) break;
      code = generateRoomCode();
    }
  }
  const rm = {
    roomCode: code,
    hostPeerId,
    modeConfig,
    peers: { [hostPeerId]: hostPeer },
    queues: {},
    updatedMs: now
  };
  rooms.set(code, rm);
  return { roomCode: code, meta: rm };
}

async function getRoomInfo(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;
  const cfg = getKvConfig();

  if (cfg) {
    const [metaRaw, countRaw] = await kvPipeline(cfg, [
      ['GET', metaKey(code)],
      ['HLEN', peersKey(code)]
    ]);
    const meta = parseMeta(metaRaw);
    if (!meta) return null;
    return {
      roomCode: code,
      hostPeerId: meta.hostPeerId,
      playerCount: Number(countRaw) || 0,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      modeConfig: meta.modeConfig || null
    };
  }

  pruneMemRooms();
  const rm = getMemRooms().get(code);
  if (!rm) return null;
  return {
    roomCode: code,
    hostPeerId: rm.hostPeerId,
    playerCount: Object.keys(rm.peers || {}).length,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    modeConfig: rm.modeConfig || null
  };
}

async function joinRoomPeer(rawCode, { peerId, callsign, colorId }) {
  const code = String(rawCode || '').trim().toUpperCase();
  const cfg = getKvConfig();
  const now = Date.now();

  if (cfg) {
    const [metaRaw, peersRaw] = await kvPipeline(cfg, [
      ['GET', metaKey(code)],
      ['HGETALL', peersKey(code)]
    ]);
    const meta = parseMeta(metaRaw);
    if (!meta) return { ok: false, status: 404, error: 'ROOM_NOT_FOUND' };

    const peers = parsePeersHash(peersRaw);
    const peerCount = Object.keys(peers).length;
    if (!peers[peerId] && peerCount >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, status: 409, error: 'ROOM_FULL' };
    }

    const usedSlots = new Set(Object.values(peers).map(p => Number(p.slot)));
    let slot = 0;
    for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) {
      if (!usedSlots.has(i)) { slot = i; break; }
    }

    const peerObj = {
      peerId,
      callsign: String(callsign || `TANK-${slot + 1}`).slice(0, 18),
      colorId: colorId !== undefined && colorId !== null ? Number(colorId) : slot,
      slot,
      lastSeenMs: now
    };

    const joinNotice = JSON.stringify({
      kind: 'peer-join',
      fromId: peerId,
      payload: peerObj
    });

    const qHost = queueKey(code, meta.hostPeerId);
    await kvPipeline(cfg, [
      ['HSET', peersKey(code), peerId, JSON.stringify(peerObj)],
      ['EXPIRE', peersKey(code), ROOM_TTL_SEC],
      ['EXPIRE', metaKey(code), ROOM_TTL_SEC],
      ['RPUSH', qHost, joinNotice],
      ['LTRIM', qHost, -120, -1],
      ['EXPIRE', qHost, ROOM_TTL_SEC]
    ]);

    return {
      ok: true,
      roomCode: code,
      hostPeerId: meta.hostPeerId,
      slot,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      modeConfig: meta.modeConfig || null
    };
  }

  pruneMemRooms();
  const rm = getMemRooms().get(code);
  if (!rm) return { ok: false, status: 404, error: 'ROOM_NOT_FOUND' };

  const peerCount = Object.keys(rm.peers || {}).length;
  if (!rm.peers[peerId] && peerCount >= MAX_PLAYERS_PER_ROOM) {
    return { ok: false, status: 409, error: 'ROOM_FULL' };
  }

  const usedSlots = new Set(Object.values(rm.peers || {}).map(p => Number(p.slot)));
  let slot = 0;
  for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) {
    if (!usedSlots.has(i)) { slot = i; break; }
  }

  rm.peers[peerId] = {
    peerId,
    callsign: String(callsign || `TANK-${slot + 1}`).slice(0, 18),
    colorId: colorId !== undefined && colorId !== null ? Number(colorId) : slot,
    slot,
    lastSeenMs: now
  };
  rm.updatedMs = now;

  enqueueMemMessage(rm, rm.hostPeerId, {
    kind: 'peer-join',
    fromId: peerId,
    payload: rm.peers[peerId]
  });

  return {
    ok: true,
    roomCode: code,
    hostPeerId: rm.hostPeerId,
    slot,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    modeConfig: rm.modeConfig || null
  };
}

const PUSH_LUA = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('RPUSH', KEYS[2], ARGV[1])
redis.call('LTRIM', KEYS[2], -120, -1)
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[2]))
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
return 1
`;

async function pushRoomSignal(rawCode, toId, msg) {
  const code = String(rawCode || '').trim().toUpperCase();
  const cfg = getKvConfig();

  if (cfg) {
    const ok = await kvCmd(
      cfg,
      'EVAL',
      PUSH_LUA,
      '2',
      metaKey(code),
      queueKey(code, toId),
      JSON.stringify(msg),
      String(ROOM_TTL_SEC)
    );
    return Number(ok) === 1;
  }

  pruneMemRooms();
  const rm = getMemRooms().get(code);
  if (!rm) return false;
  rm.updatedMs = Date.now();
  enqueueMemMessage(rm, toId, msg);
  return true;
}

const POLL_LUA = `
local meta = redis.call('GET', KEYS[1])
if not meta then return nil end
local msgs = redis.call('LRANGE', KEYS[2], 0, -1)
if #msgs > 0 then
  redis.call('DEL', KEYS[2])
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return { meta, msgs }
`;

async function pollRoomQueue(rawCode, peerId) {
  const code = String(rawCode || '').trim().toUpperCase();
  const cfg = getKvConfig();

  if (cfg) {
    const res = await kvCmd(
      cfg,
      'EVAL',
      POLL_LUA,
      '2',
      metaKey(code),
      queueKey(code, peerId),
      String(ROOM_TTL_SEC)
    );
    if (!Array.isArray(res) || !res[0]) return null;
    const meta = parseMeta(res[0]);
    if (!meta) return null;
    const rawList = Array.isArray(res[1]) ? res[1] : [];
    const messages = [];
    for (const item of rawList) {
      if (typeof item === 'string') {
        try { messages.push(JSON.parse(item)); } catch {}
      } else if (item && typeof item === 'object') {
        messages.push(item);
      }
    }
    return {
      hostPeerId: meta.hostPeerId,
      modeConfig: meta.modeConfig || null,
      messages
    };
  }

  pruneMemRooms();
  const rm = getMemRooms().get(code);
  if (!rm) return null;
  rm.queues ||= {};
  const messages = Array.isArray(rm.queues[peerId]) ? rm.queues[peerId].slice() : [];
  rm.queues[peerId] = [];
  if (messages.length > 0) rm.updatedMs = Date.now();
  return {
    hostPeerId: rm.hostPeerId,
    modeConfig: rm.modeConfig || null,
    messages
  };
}

async function promoteRoomHost(rawCode, candidateId) {
  const code = String(rawCode || '').trim().toUpperCase();
  const cfg = getKvConfig();

  if (cfg) {
    const [metaRaw, peersRaw] = await kvPipeline(cfg, [
      ['GET', metaKey(code)],
      ['HGETALL', peersKey(code)]
    ]);
    const meta = parseMeta(metaRaw);
    const peers = parsePeersHash(peersRaw);
    if (!meta || !peers[candidateId]) return null;

    const oldHost = meta.hostPeerId;
    meta.hostPeerId = candidateId;
    meta.updatedMs = Date.now();

    const cmds = [['SET', metaKey(code), JSON.stringify(meta), 'EX', ROOM_TTL_SEC]];
    const notice = JSON.stringify({
      kind: 'host-migrated',
      fromId: candidateId,
      payload: { newHostId: candidateId, oldHostId: oldHost, roomCode: code }
    });
    for (const pid of Object.keys(peers)) {
      if (pid !== candidateId) {
        const qk = queueKey(code, pid);
        cmds.push(['RPUSH', qk, notice], ['LTRIM', qk, -120, -1], ['EXPIRE', qk, ROOM_TTL_SEC]);
      }
    }
    await kvPipeline(cfg, cmds);
    return { hostPeerId: candidateId, roomCode: code };
  }

  pruneMemRooms();
  const rm = getMemRooms().get(code);
  if (!rm || !rm.peers || !rm.peers[candidateId]) return null;
  const oldHost = rm.hostPeerId;
  rm.hostPeerId = candidateId;
  rm.updatedMs = Date.now();
  for (const pid of Object.keys(rm.peers)) {
    if (pid !== candidateId) {
      enqueueMemMessage(rm, pid, {
        kind: 'host-migrated',
        fromId: candidateId,
        payload: { newHostId: candidateId, oldHostId: oldHost, roomCode: code }
      });
    }
  }
  return { hostPeerId: candidateId, roomCode: code };
}

async function leaveRoomPeer(rawCode, peerId) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code || !peerId) return;
  const cfg = getKvConfig();

  if (cfg) {
    const [metaRaw, peersRaw] = await kvPipeline(cfg, [
      ['GET', metaKey(code)],
      ['HGETALL', peersKey(code)]
    ]);
    const meta = parseMeta(metaRaw);
    if (!meta) return;
    const peers = parsePeersHash(peersRaw);
    delete peers[peerId];

    const remaining = Object.keys(peers);
    if (remaining.length === 0) {
      await kvPipeline(cfg, [
        ['DEL', metaKey(code)],
        ['DEL', peersKey(code)],
        ['DEL', queueKey(code, peerId)]
      ]);
      return;
    }

    const cmds = [
      ['HDEL', peersKey(code), peerId],
      ['DEL', queueKey(code, peerId)]
    ];

    if (peerId === meta.hostPeerId) {
      const nextHost = electNextHost(peers, peerId);
      if (!nextHost) {
        await kvPipeline(cfg, [
          ['DEL', metaKey(code)],
          ['DEL', peersKey(code)],
          ['DEL', queueKey(code, peerId)]
        ]);
        return;
      }
      meta.hostPeerId = nextHost;
      meta.updatedMs = Date.now();
      cmds.push(['SET', metaKey(code), JSON.stringify(meta), 'EX', ROOM_TTL_SEC]);
      const notice = JSON.stringify({
        kind: 'host-migrated',
        fromId: peerId,
        payload: { newHostId: nextHost, oldHostId: peerId, roomCode: code }
      });
      for (const pid of remaining) {
        const qk = queueKey(code, pid);
        cmds.push(['RPUSH', qk, notice], ['LTRIM', qk, -120, -1], ['EXPIRE', qk, ROOM_TTL_SEC]);
      }
    } else {
      const qh = queueKey(code, meta.hostPeerId);
      const leaveNotice = JSON.stringify({ kind: 'peer-leave', fromId: peerId, payload: null });
      cmds.push(['RPUSH', qh, leaveNotice], ['LTRIM', qh, -120, -1], ['EXPIRE', qh, ROOM_TTL_SEC]);
    }

    await kvPipeline(cfg, cmds);
    return;
  }

  pruneMemRooms();
  const rm = getMemRooms().get(code);
  if (!rm || !rm.peers) return;
  delete rm.peers[peerId];
  if (rm.queues) delete rm.queues[peerId];

  const remaining = Object.keys(rm.peers);
  if (remaining.length === 0) {
    getMemRooms().delete(code);
    return;
  }
  rm.updatedMs = Date.now();
  if (peerId === rm.hostPeerId) {
    const nextHost = electNextHost(rm.peers, peerId);
    if (!nextHost) {
      getMemRooms().delete(code);
      return;
    }
    rm.hostPeerId = nextHost;
    for (const pid of remaining) {
      enqueueMemMessage(rm, pid, {
        kind: 'host-migrated',
        fromId: peerId,
        payload: { newHostId: nextHost, oldHostId: peerId, roomCode: code }
      });
    }
  } else {
    enqueueMemMessage(rm, rm.hostPeerId, { kind: 'peer-leave', fromId: peerId, payload: null });
  }
}

function applyCorsAndParse(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return { handled: true };
  }

  let body = {};
  if (req.method === 'POST') {
    if (typeof req.body === 'string') {
      try { body = JSON.parse(req.body || '{}'); } catch { body = {}; }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body;
    }
  }
  return { handled: false, body };
}

module.exports = {
  MAX_PLAYERS_PER_ROOM,
  getKvConfig,
  kvCmd,
  createRoom,
  getRoomInfo,
  joinRoomPeer,
  pushRoomSignal,
  pollRoomQueue,
  promoteRoomHost,
  leaveRoomPeer,
  applyCorsAndParse
};
