import { getLiveryById } from '../net/tank-liveries.js';

/**
 * In-Game Tactical Comms Chat (`Alt` toggle -> Type -> `Enter` send).
 * Synchronizes over WebRTC P2P reliable `events` channel in Multiplayer (up to 12 tanks)
 * and works as Commander tactical radio log in Solo mode.
 */
export class ChatController {
  constructor(bridge, network) {
    this.bridge = bridge;
    this.net = network;
    this.isOpen = false;
    this._root = null;
    this._logEl = null;
    this._inputRow = null;
    this._inputEl = null;
    this._fadeTimer = null;
    window.__wwtChatOpen = false;
  }

  mount() {
    this._createDom();
    this._bindEvents();
  }

  _createDom() {
    if (document.getElementById('ww-chat-panel')) {
      this._root = document.getElementById('ww-chat-panel');
      this._logEl = document.getElementById('ww-chat-log');
      this._inputRow = document.getElementById('ww-chat-input-row');
      this._inputEl = document.getElementById('ww-chat-input');
      return;
    }

    const panel = document.createElement('div');
    panel.id = 'ww-chat-panel';
    panel.innerHTML = `
      <div id="ww-chat-log" class="ww-chat-log"></div>
      <div id="ww-chat-input-row" class="ww-chat-input-row">
        <span class="ww-chat-prefix">COMMS</span>
        <input id="ww-chat-input" class="ww-chat-input" type="text" maxlength="140" placeholder="Type message & press ENTER (ALT/ESC close)..." autocomplete="off" />
      </div>
    `;
    document.body.appendChild(panel);

    this._root = panel;
    this._logEl = document.getElementById('ww-chat-log');
    this._inputRow = document.getElementById('ww-chat-input-row');
    this._inputEl = document.getElementById('ww-chat-input');
  }

  _bindEvents() {
    window.addEventListener('keydown', e => {
      if (this.bridge.isMenuOpen) return;

      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          this.toggleChat();
        }
        return;
      }

      if (this.isOpen && e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeChat();
      }
    }, true);

    window.addEventListener('keyup', e => {
      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        if (!this.bridge.isMenuOpen || this.isOpen) {
          e.preventDefault();
        }
      }
    }, true);

    this._inputEl?.addEventListener('keydown', e => {
      if (e.code === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const text = (this._inputEl.value || '').trim();
        this._inputEl.value = '';
        if (text) {
          this.sendMessage(text);
        }
        this.closeChat();
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeChat();
      }
    });

    this.net?.on('net_event', ev => {
      if (ev && ev.type === 'chat' && ev.text) {
        this.appendMessage({
          callsign: ev.callsign || 'TANK',
          colorId: ev.colorId ?? 1,
          text: ev.text
        });
      }
    });

    this.bridge.onMenuChange(isOpen => {
      if (isOpen && this.isOpen) {
        this.closeChat();
      }
    });
  }

  toggleChat() {
    if (this.isOpen) this.closeChat();
    else this.openChat();
  }

  openChat() {
    if (this.bridge.isMenuOpen) return;
    this.isOpen = true;
    window.__wwtChatOpen = true;
    if (document.pointerLockElement) {
      try { document.exitPointerLock?.(); } catch {}
    }
    this._root?.classList.add('is-open', 'has-activity');
    clearTimeout(this._fadeTimer);
    setTimeout(() => {
      this._inputEl?.focus();
    }, 10);
  }

  closeChat() {
    this.isOpen = false;
    window.__wwtChatOpen = false;
    this._inputEl?.blur();
    this._root?.classList.remove('is-open');
    this._scheduleFade();
  }

  sendMessage(rawText) {
    const text = String(rawText || '').trim().slice(0, 140);
    if (!text) return;

    const callsign = this.net?.localProfile?.callsign || 'COMMANDER';
    const colorId = this.net?.localProfile?.colorId ?? 0;

    this.appendMessage({ callsign, colorId, text, isSelf: true });

    if (this.net && this.net.role) {
      const payload = {
        type: 'chat',
        senderId: this.net.peerId,
        callsign,
        colorId,
        text,
        ts: Date.now()
      };
      if (this.net.role === 'host') {
        this.net.broadcastEvent(payload);
      } else if (this.net.role === 'guest') {
        this.net.sendEventToHost(payload);
      }
    }
  }

  appendMessage({ callsign, colorId = 0, text, isSelf = false, isSystem = false }) {
    if (!this._logEl) return;
    const row = document.createElement('div');
    row.className = 'ww-chat-line' + (isSystem ? ' is-system' : '');

    if (isSystem) {
      const span = document.createElement('span');
      span.textContent = text;
      row.appendChild(span);
    } else {
      const liv = getLiveryById(colorId);
      const badge = document.createElement('span');
      badge.className = 'ww-chat-sender';
      badge.style.color = liv.accent;
      badge.textContent = `[${callsign}${isSelf ? '' : ''}]: `;

      const body = document.createElement('span');
      body.className = 'ww-chat-body';
      body.textContent = text;

      row.appendChild(badge);
      row.appendChild(body);
    }

    this._logEl.appendChild(row);
    while (this._logEl.children.length > 8) {
      this._logEl.firstElementChild?.remove();
    }
    this._logEl.scrollTop = this._logEl.scrollHeight;

    this._root?.classList.add('has-activity');
    this._scheduleFade();
  }

  _scheduleFade() {
    clearTimeout(this._fadeTimer);
    if (this.isOpen) return;
    this._fadeTimer = setTimeout(() => {
      if (!this.isOpen) {
        this._root?.classList.remove('has-activity');
      }
    }, 7000);
  }
}
