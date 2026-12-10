import base64
import hashlib
import json
import random
import select
import struct
import sys
import threading
import time
from collections import defaultdict, deque
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

MAX_PLAYERS_PER_ROOM = 12
ROOM_TTL_SEC = 3600
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

_lock = threading.Lock()
_rooms = {}
# Map[(roomCode, peerId)] -> list of active WebSocket connection state dicts
_ws_clients = {}


def _prune_rooms():
    now = time.time()
    stale = [code for code, rm in _rooms.items() if now - rm["updated"] > ROOM_TTL_SEC]
    for code in stale:
        _rooms.pop(code, None)


def _gen_code():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    for _ in range(32):
        code = "".join(random.choice(alphabet) for _ in range(6))
        if code not in _rooms:
            return code
    return "".join(random.choice(alphabet) for _ in range(6))


def _ws_pack_frame(opcode, payload_bytes):
    n = len(payload_bytes)
    header = bytearray([0x80 | (opcode & 0x0F)])
    if n < 126:
        header.append(n)
    elif n < 65536:
        header.append(126)
        header.extend(struct.pack("!H", n))
    else:
        header.append(127)
        header.extend(struct.pack("!Q", n))
    return bytes(header) + payload_bytes


def _ws_read_exact(sock, n):
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            return None
        buf.extend(chunk)
    return bytes(buf)


def _ws_read_frame(sock):
    hdr = _ws_read_exact(sock, 2)
    if not hdr:
        return None, None
    b1, b2 = hdr[0], hdr[1]
    opcode = b1 & 0x0F
    masked = (b2 & 0x80) != 0
    length = b2 & 0x7F
    if length == 126:
        ext = _ws_read_exact(sock, 2)
        if not ext:
            return None, None
        length = struct.unpack("!H", ext)[0]
    elif length == 127:
        ext = _ws_read_exact(sock, 8)
        if not ext:
            return None, None
        length = struct.unpack("!Q", ext)[0]
    mask = _ws_read_exact(sock, 4) if masked else None
    if masked and not mask:
        return None, None
    data = _ws_read_exact(sock, length) if length > 0 else b""
    if data is None:
        return None, None
    if masked and length > 0:
        data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    return opcode, data


def _enqueue_and_notify(rm, to_id, msg):
    rm["queues"][to_id].append(msg)
    client = _ws_clients.get((rm["roomCode"], to_id))
    if client:
        client["event"].set()


def _elect_next_host(rm, exclude_peer_id=None):
    candidates = [
        p for pid, p in rm["peers"].items()
        if pid != exclude_peer_id
    ]
    if not candidates:
        return None
    candidates.sort(key=lambda p: (int(p.get("slot", 99)), p["peerId"]))
    return candidates[0]["peerId"]


class CustomHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        if len(args) >= 2 and str(args[1]) not in ("200", "304", "101"):
            super().log_message(format, *args)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send_json(self, status, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > 262144:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def _handle_websocket(self, parsed):
        qs = parse_qs(parsed.query)
        code = (qs.get("roomCode", [""])[0] or "").strip().upper()
        peer_id = (qs.get("peerId", [""])[0] or "").strip()
        ws_key = self.headers.get("Sec-WebSocket-Key", "").strip()
        if not ws_key or not code or not peer_id:
            return self._send_json(400, {"ok": False, "error": "INVALID_WS_HANDSHAKE"})

        with _lock:
            rm = _rooms.get(code)
            if not rm or peer_id not in rm["peers"]:
                return self._send_json(404, {"ok": False, "error": "ROOM_NOT_FOUND"})

        accept = base64.b64encode(
            hashlib.sha1((ws_key + WS_GUID).encode("utf-8")).digest()
        ).decode("ascii")

        resp = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        ).encode("ascii")
        self.connection.sendall(resp)
        self.connection.settimeout(None)

        ev = threading.Event()
        send_lock = threading.Lock()
        client_key = (code, peer_id)
        client_state = {"event": ev, "alive": True}
        with _lock:
            prev = _ws_clients.get(client_key)
            if prev:
                prev["alive"] = False
                prev["event"].set()
            _ws_clients[client_key] = client_state

        def ws_send(opcode, data_bytes):
            with send_lock:
                self.connection.sendall(_ws_pack_frame(opcode, data_bytes))

        def pump_outgoing():
            while client_state["alive"]:
                msgs = []
                with _lock:
                    rm_cur = _rooms.get(code)
                    if not rm_cur or peer_id not in rm_cur["peers"]:
                        client_state["alive"] = False
                        break
                    q = rm_cur["queues"][peer_id]
                    if q:
                        msgs = list(q)
                        q.clear()
                if msgs:
                    try:
                        payload = json.dumps({"ok": True, "messages": msgs}).encode("utf-8")
                        ws_send(0x1, payload)
                    except Exception:
                        client_state["alive"] = False
                        break
                ev.wait(timeout=5.0)
                ev.clear()

        writer = threading.Thread(target=pump_outgoing, daemon=True)
        writer.start()
        ev.set()  # Flush any already queued messages right away

        try:
            while client_state["alive"]:
                r, _, _ = select.select([self.connection], [], [], 1.0)
                if not r:
                    continue
                opcode, data = _ws_read_frame(self.connection)
                if opcode is None or opcode == 0x8:
                    break
                if opcode == 0x9:
                    ws_send(0xA, data or b"")
                    continue
                if opcode == 0x1 and data:
                    try:
                        pkt = json.loads(data.decode("utf-8"))
                    except Exception:
                        continue
                    action = pkt.get("action")
                    if action == "send":
                        to_id = str(pkt.get("toId") or "").strip()
                        kind = str(pkt.get("kind") or "").strip()
                        payload = pkt.get("payload")
                        with _lock:
                            rm_cur = _rooms.get(code)
                            if rm_cur and to_id and kind:
                                rm_cur["updated"] = time.time()
                                rm_cur["lastSeen"][peer_id] = time.time()
                                _enqueue_and_notify(rm_cur, to_id, {
                                    "kind": kind,
                                    "fromId": peer_id,
                                    "payload": payload,
                                })
                    elif action == "keepalive":
                        with _lock:
                            rm_cur = _rooms.get(code)
                            if rm_cur:
                                rm_cur["lastSeen"][peer_id] = time.time()
        except Exception:
            pass
        finally:
            client_state["alive"] = False
            ev.set()
            with _lock:
                if _ws_clients.get(client_key) is client_state:
                    _ws_clients.pop(client_key, None)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/signal/ws":
            return self._handle_websocket(parsed)

        if parsed.path == "/api/signal/ping":
            return self._send_json(200, {"ok": True, "maxPlayers": MAX_PLAYERS_PER_ROOM, "ws": True})

        if parsed.path == "/api/signal/poll":
            qs = parse_qs(parsed.query)
            code = (qs.get("roomCode", [""])[0] or "").strip().upper()
            peer_id = (qs.get("peerId", [""])[0] or "").strip()
            with _lock:
                _prune_rooms()
                rm = _rooms.get(code)
                if not rm or not peer_id:
                    return self._send_json(404, {"ok": False, "error": "ROOM_NOT_FOUND"})
                rm["updated"] = time.time()
                rm["lastSeen"][peer_id] = time.time()
                q = rm["queues"][peer_id]
                msgs = list(q)
                q.clear()
                return self._send_json(200, {
                    "ok": True,
                    "messages": msgs,
                    "hostPeerId": rm["hostPeerId"],
                    "modeConfig": rm.get("modeConfig"),
                })

        if parsed.path == "/api/signal/info":
            qs = parse_qs(parsed.query)
            code = (qs.get("roomCode", [""])[0] or "").strip().upper()
            with _lock:
                _prune_rooms()
                rm = _rooms.get(code)
                if not rm:
                    return self._send_json(404, {"ok": False, "error": "ROOM_NOT_FOUND"})
                return self._send_json(200, {
                    "ok": True,
                    "roomCode": code,
                    "hostPeerId": rm["hostPeerId"],
                    "playerCount": len(rm["peers"]),
                    "maxPlayers": MAX_PLAYERS_PER_ROOM,
                    "modeConfig": rm.get("modeConfig"),
                })

        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/signal/"):
            return self._send_json(404, {"ok": False, "error": "NOT_FOUND"})

        try:
            data = self._read_json()
        except Exception:
            return self._send_json(400, {"ok": False, "error": "INVALID_JSON"})

        if parsed.path == "/api/signal/host":
            peer_id = str(data.get("peerId") or "").strip()
            req_code = str(data.get("roomCode") or "").strip().upper()
            mode_cfg = data.get("modeConfig") if isinstance(data.get("modeConfig"), dict) else {
                "modeType": "mp_classic_ffa",
                "arenaTheme": "alpha",
                "matchDurationSec": 180,
                "killTarget": 20,
            }
            if not peer_id:
                return self._send_json(400, {"ok": False, "error": "MISSING_PEER_ID"})
            with _lock:
                _prune_rooms()
                code = req_code if (4 <= len(req_code) <= 10 and req_code.isalnum()) else _gen_code()
                _rooms[code] = {
                    "roomCode": code,
                    "hostPeerId": peer_id,
                    "modeConfig": mode_cfg,
                    "peers": {
                        peer_id: {
                            "peerId": peer_id,
                            "callsign": str(data.get("callsign") or "COMMANDER")[:18],
                            "colorId": int(data.get("colorId") or 0),
                            "slot": 0,
                        }
                    },
                    "queues": defaultdict(deque),
                    "lastSeen": {peer_id: time.time()},
                    "updated": time.time(),
                }
                return self._send_json(200, {
                    "ok": True,
                    "roomCode": code,
                    "hostPeerId": peer_id,
                    "maxPlayers": MAX_PLAYERS_PER_ROOM,
                    "modeConfig": mode_cfg,
                })

        if parsed.path == "/api/signal/join":
            code = str(data.get("roomCode") or "").strip().upper()
            peer_id = str(data.get("peerId") or "").strip()
            if not code or not peer_id:
                return self._send_json(400, {"ok": False, "error": "MISSING_ROOM_OR_PEER"})
            with _lock:
                _prune_rooms()
                rm = _rooms.get(code)
                if not rm:
                    return self._send_json(404, {"ok": False, "error": "ROOM_NOT_FOUND"})
                if peer_id not in rm["peers"] and len(rm["peers"]) >= MAX_PLAYERS_PER_ROOM:
                    return self._send_json(409, {"ok": False, "error": "ROOM_FULL"})

                used_slots = {p["slot"] for p in rm["peers"].values()}
                slot = next((i for i in range(MAX_PLAYERS_PER_ROOM) if i not in used_slots), 0)
                rm["peers"][peer_id] = {
                    "peerId": peer_id,
                    "callsign": str(data.get("callsign") or f"TANK-{slot + 1}")[:18],
                    "colorId": int(data.get("colorId") if data.get("colorId") is not None else slot),
                    "slot": slot,
                }
                rm["lastSeen"][peer_id] = time.time()
                rm["updated"] = time.time()
                _enqueue_and_notify(rm, rm["hostPeerId"], {
                    "kind": "peer-join",
                    "fromId": peer_id,
                    "payload": rm["peers"][peer_id],
                })
                return self._send_json(200, {
                    "ok": True,
                    "roomCode": code,
                    "hostPeerId": rm["hostPeerId"],
                    "slot": slot,
                    "maxPlayers": MAX_PLAYERS_PER_ROOM,
                    "modeConfig": rm.get("modeConfig"),
                })

        if parsed.path == "/api/signal/send":
            code = str(data.get("roomCode") or "").strip().upper()
            from_id = str(data.get("fromId") or "").strip()
            to_id = str(data.get("toId") or "").strip()
            kind = str(data.get("kind") or "").strip()
            payload = data.get("payload")
            if not code or not from_id or not to_id or not kind:
                return self._send_json(400, {"ok": False, "error": "INVALID_SIGNAL"})
            with _lock:
                rm = _rooms.get(code)
                if not rm:
                    return self._send_json(404, {"ok": False, "error": "ROOM_NOT_FOUND"})
                rm["updated"] = time.time()
                _enqueue_and_notify(rm, to_id, {
                    "kind": kind,
                    "fromId": from_id,
                    "payload": payload,
                })
                return self._send_json(200, {"ok": True})

        if parsed.path == "/api/signal/promote":
            code = str(data.get("roomCode") or "").strip().upper()
            candidate_id = str(data.get("peerId") or "").strip()
            with _lock:
                rm = _rooms.get(code)
                if not rm or candidate_id not in rm["peers"]:
                    return self._send_json(404, {"ok": False, "error": "ROOM_OR_PEER_NOT_FOUND"})
                old_host = rm["hostPeerId"]
                rm["hostPeerId"] = candidate_id
                rm["updated"] = time.time()
                for pid in list(rm["peers"].keys()):
                    if pid != candidate_id:
                        _enqueue_and_notify(rm, pid, {
                            "kind": "host-migrated",
                            "fromId": candidate_id,
                            "payload": {"newHostId": candidate_id, "oldHostId": old_host, "roomCode": code},
                        })
                return self._send_json(200, {"ok": True, "hostPeerId": candidate_id, "roomCode": code})

        if parsed.path == "/api/signal/leave":
            code = str(data.get("roomCode") or "").strip().upper()
            peer_id = str(data.get("peerId") or "").strip()
            with _lock:
                rm = _rooms.get(code)
                if rm and peer_id:
                    rm["peers"].pop(peer_id, None)
                    rm["queues"].pop(peer_id, None)
                    ws_c = _ws_clients.pop((code, peer_id), None)
                    if ws_c:
                        ws_c["alive"] = False
                        ws_c["event"].set()
                    if not rm["peers"]:
                        _rooms.pop(code, None)
                    elif peer_id == rm["hostPeerId"]:
                        new_host = _elect_next_host(rm, peer_id)
                        if not new_host:
                            _rooms.pop(code, None)
                        else:
                            rm["hostPeerId"] = new_host
                            for pid in list(rm["peers"].keys()):
                                _enqueue_and_notify(rm, pid, {
                                    "kind": "host-migrated",
                                    "fromId": peer_id,
                                    "payload": {"newHostId": new_host, "oldHostId": peer_id, "roomCode": code},
                                })
                    else:
                        _enqueue_and_notify(rm, rm["hostPeerId"], {
                            "kind": "peer-leave",
                            "fromId": peer_id,
                            "payload": None,
                        })
            return self._send_json(200, {"ok": True})

        return self._send_json(404, {"ok": False, "error": "UNKNOWN_ENDPOINT"})


class HighConcurrencyHTTPServer(ThreadingHTTPServer):
    request_queue_size = 128
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    server = HighConcurrencyHTTPServer(("0.0.0.0", port), CustomHandler)
    print(f"Threading HTTP + WebSocket + WebRTC Signaling server running on port {port} (queue=128)...")
    server.serve_forever()
