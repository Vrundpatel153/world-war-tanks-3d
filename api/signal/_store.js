'use strict';

const MAX_PLAYERS_PER_ROOM = 12;
const ROOM_TTL_SEC = 3600;
const KEY_PREFIX = 'wwt_room:';

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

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
  if (!res.ok) {
    throw new Error(`KV_HTTP_${res.status}`);
  }
  const data = await res.json();
  if (data && data.error) throw new Error(data.error);
  return data ? data.result : null;
}

async function getRoom(code) {
  if (!code) return null;
  const clean = String(code).trim().toUpperCase();
  const cfg = getKvConfig();
  if (cfg) {
    const raw = await kvCmd(cfg, 'GET', KEY_PREFIX + clean);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  }
  pruneMemRooms();
  return getMemRooms().get(clean) || null;
}

async function saveRoom(code, rm) {
  const clean = String(code).trim().toUpperCase();
  rm.updatedMs = Date.now();
  const cfg = getKvConfig();
  if (cfg) {
    await kvCmd(cfg, 'SET', KEY_PREFIX + clean, JSON.stringify(rm), 'EX', ROOM_TTL_SEC);
    return;
  }
  pruneMemRooms();
  getMemRooms().set(clean, rm);
}

async function deleteRoom(code) {
  const clean = String(code).trim().toUpperCase();
  const cfg = getKvConfig();
  if (cfg) {
    await kvCmd(cfg, 'DEL', KEY_PREFIX + clean);
    return;
  }
  getMemRooms().delete(clean);
}

function generateRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function electNextHost(rm, excludePeerId = null) {
  const list = Object.values(rm.peers || {}).filter(p => p.peerId !== excludePeerId);
  if (list.length === 0) return null;
  list.sort((a, b) => (Number(a.slot) - Number(b.slot)) || String(a.peerId).localeCompare(String(b.peerId)));
  return list[0].peerId;
}

function enqueueMessage(rm, toPeerId, msg) {
  rm.queues ||= {};
  if (!Array.isArray(rm.queues[toPeerId])) rm.queues[toPeerId] = [];
  rm.queues[toPeerId].push(msg);
  if (rm.queues[toPeerId].length > 120) {
    rm.queues[toPeerId].splice(0, rm.queues[toPeerId].length - 120);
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
  getRoom,
  saveRoom,
  deleteRoom,
  generateRoomCode,
  electNextHost,
  enqueueMessage,
  applyCorsAndParse
};
