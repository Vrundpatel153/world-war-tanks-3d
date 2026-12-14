/**
 * Declarative Lobby, Map Selection, Boot Splash, and Settings Controller.
 * Binds UI actions via semantic data-* delegation (no inline script handlers).
 */

import { TANK_LIVERIES, getLiveryById } from '../net/tank-liveries.js';
import { getModeDef, ARENA_THEMES } from '../game/game-modes.js';

export class MenuController {
  constructor(bridge, settingsStore, mobileController, p2pNetwork = null, mpArena = null, soloPatrol = null, craze = null, career = null) {
    this.bridge = bridge;
    this.settings = settingsStore;
    this.mobile = mobileController;
    this.net = p2pNetwork;
    this.mpArena = mpArena;
    this.soloPatrol = soloPatrol;
    this.craze = craze;
    this.career = career;
    this._toastTimer = null;
    this._selectedColorId = Math.floor(Math.random() * 6);
    this._selectedMapId = 'alpha';
    this._selectedSoloMode = 'solo_free_roam';
    this._selectedMpMode = 'mp_classic_ffa';
    this._selectedClassId = 1;
    this._mpTab = 'host';
  }

  mount() {
    this._bindDelegatedEvents();
    this._bindGlobalInput();
    this._initMultiplayerUI();
    this.settings.subscribe(() => this.syncSettingsUI());
    this.bridge.onMenuChange((isOpen, hasStarted) => this._syncMenuVisibility(isOpen, hasStarted));
    this.bridge.onReady(() => {
      this._dismissLoader();
      this._checkUrlRoomInvite();
    });
    this.syncSettingsUI();
  }

  updateBootProgress({ pct, label }) {
    const bar = document.getElementById('ww-boot-bar-fill');
    const pctEl = document.getElementById('ww-boot-pct');
    const txtEl = document.getElementById('ww-boot-status-text');
    if (bar) bar.style.width = pct + '%';
    if (pctEl) pctEl.textContent = pct + '%';
    if (txtEl) txtEl.textContent = label;
  }

  _dismissLoader() {
    this.updateBootProgress({ pct: 100, label: 'COMBAT READY' });
    if (window._hasDismissedLoader) return;
    window._hasDismissedLoader = true;
    const intro = document.getElementById('startup-intro');
    if (intro) {
      intro.classList.add('loading-dismissed');
      setTimeout(() => { intro.style.display = 'none'; }, 360);
    }
    this.mobile.syncLayout();
  }

  _syncMenuVisibility(isOpen, hasStarted) {
    const home = document.getElementById('game-home-screen');
    const btnReturn = document.getElementById('btn-return-menu');
    const playTitle = document.getElementById('btn-deck-play-txt');
    const playSub = document.getElementById('btn-deck-play-sub');
    const statusLabel = document.getElementById('deck-simulation-status');

    if (isOpen) {
      this.closeMapSelection();
      home?.classList.remove('menu-hidden');
      if (btnReturn) btnReturn.style.display = 'none';
      if (playTitle) playTitle.textContent = hasStarted ? 'RESUME' : 'PLAY';
      if (playSub) playSub.textContent = hasStarted ? 'RETURN TO BATTLEFIELD' : 'SELECT ARENA & DEPLOY';
      if (statusLabel) statusLabel.textContent = hasStarted ? 'PAUSED' : 'READY';
      this._syncCareerFooter();
    } else {
      this.closeMapSelection();
      home?.classList.add('menu-hidden');
      document.querySelectorAll('.menu-modal-overlay.active').forEach(m => m.classList.remove('active'));
      if (btnReturn) btnReturn.style.display = 'flex';
    }
    this.mobile.syncLayout();
  }

  openMapSelection() {
    this.openDeployModeSelector(this._selectedMapId || 'alpha');
  }

  closeMapSelection() {
    document.getElementById('map-select-screen')?.classList.remove('active');
  }

  handlePlayAction() {
    if (this.bridge.hasStartedGame) {
      this.bridge.startGame();
    } else {
      this.openDeployModeSelector(this._selectedMapId || 'alpha');
    }
  }

  async deployToMap(mapId) {
    await this.deploySolo(mapId);
  }

  async deploySolo(mapId = this._selectedMapId || 'alpha') {
    const useMap = mapId || this._selectedMapId || 'alpha';
    this.closeModal('modal-deploy-mode');
    this.closeModal('modal-multiplayer');
    this.closeMapSelection();
    if (this.mpArena) this.mpArena.exitMultiplayerSession();
    if (this.net) await this.net.disconnect();
    this.soloPatrol?.setModeAndClass?.(this._selectedSoloMode, this._selectedClassId);
    this.bridge.startGame(useMap);
    this.soloPatrol?.activateForSolo?.(this._selectedSoloMode, this._selectedClassId);
  }

  openDeployModeSelector(mapId = null) {
    if (mapId) this._selectedMapId = mapId;
    const theme = ARENA_THEMES.find(a => a.id === this._selectedMapId) || ARENA_THEMES[0];
    const titleEl = document.getElementById('deploy-modal-title');
    if (titleEl) titleEl.textContent = theme.name;
    const lobbyTitle = document.getElementById('mp-lobby-title');
    if (lobbyTitle) lobbyTitle.textContent = `P2P LOBBY · ${theme.name}`;
    document.getElementById('modal-deploy-mode')?.classList.add('active');
    this._syncModeAndClassUI();
  }

  _syncModeAndClassUI() {
    document.querySelectorAll('#deploy-arena-pills .mode-pill').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-map') === (this._selectedMapId || 'alpha'));
    });
    document.querySelectorAll('#solo-mode-type-pills .mode-pill').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === this._selectedSoloMode);
    });
    const modeDef = getModeDef(this._selectedSoloMode);
    const descEl = document.getElementById('solo-mode-active-desc');
    if (descEl) descEl.textContent = modeDef.desc;

    document.querySelectorAll('#mp-mode-type-pills .mode-pill').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === this._selectedMpMode);
    });
    document.querySelectorAll('#solo-class-pills .class-pill, #mp-class-pills .class-pill').forEach(btn => {
      btn.classList.toggle('active', Number(btn.getAttribute('data-class-id')) === this._selectedClassId);
    });
    this._syncCareerFooter();
  }

  _syncCareerFooter() {
    const el = document.getElementById('lobby-career-line');
    if (!el || !this.career) return;
    const c = this.career.stats;
    el.textContent = `CAREER // ${c.kills} KILLS · ${c.wins} WINS · ${this.career.getAccuracyPct()}% ACC · WAVE ${c.bestWave}`;
  }

  openMultiplayerLobby(defaultTab = 'host') {
    this.closeModal('modal-deploy-mode');
    document.getElementById('modal-multiplayer')?.classList.add('active');
    this.switchMultiplayerTab(defaultTab);
  }

  closeMultiplayerLobby() {
    this.closeModal('modal-multiplayer');
  }

  switchMultiplayerTab(tab) {
    this._mpTab = tab === 'join' ? 'join' : 'host';
    document.getElementById('mp-tabbtn-host')?.classList.toggle('active', this._mpTab === 'host');
    document.getElementById('mp-tabbtn-join')?.classList.toggle('active', this._mpTab === 'join');
    document.getElementById('mp-tab-host')?.classList.toggle('active', this._mpTab === 'host');
    document.getElementById('mp-tab-join')?.classList.toggle('active', this._mpTab === 'join');

    if (this._mpTab === 'host' && this.net && this.net.role !== 'host') {
      this.createMultiplayerRoom();
    }
  }

  _getCurrentCallsign() {
    const val = document.getElementById('mp-input-callsign')?.value || '';
    return (val.trim().toUpperCase() || 'COMMANDER').slice(0, 16);
  }

  async createMultiplayerRoom() {
    if (!this.net) return;
    const statusTxt = document.getElementById('mp-host-status-txt');
    const codeEl = document.getElementById('mp-host-room-code');
    if (statusTxt) statusTxt.textContent = 'Creating P2P room...';
    try {
      const { roomCode } = await this.net.createRoom({
        callsign: this._getCurrentCallsign(),
        colorId: this._selectedColorId,
        classId: this._selectedClassId,
        modeConfig: this._buildMpModeConfig()
      });
      if (codeEl) codeEl.textContent = roomCode;
      if (statusTxt) statusTxt.textContent = 'P2P Host Live — share code with up to 11 friends';
    } catch (err) {
      if (statusTxt) statusTxt.textContent = 'Host error: ' + (err.message || err);
    }
  }

  _buildMpModeConfig() {
    const def = getModeDef(this._selectedMpMode);
    return {
      modeType: def.id,
      arenaTheme: this._selectedMapId || 'alpha',
      matchDurationSec: def.durationSec || 180,
      killTarget: def.killTarget || 20
    };
  }

  async joinMultiplayerRoom() {
    if (!this.net) return;
    const code = (document.getElementById('mp-input-room-code')?.value || '').trim().toUpperCase();
    const banner = document.getElementById('mp-join-status-banner');
    if (banner) {
      banner.classList.remove('is-error', 'is-ok');
      banner.textContent = `Connecting WebRTC P2P to room ${code}...`;
    }
    try {
      await this.net.joinRoom(code, {
        callsign: this._getCurrentCallsign(),
        colorId: this._selectedColorId
      });
    } catch (err) {
      if (banner) {
        banner.classList.add('is-error');
        banner.textContent = err.message || 'Failed to join room';
      }
    }
  }

  launchMultiplayerMatch() {
    if (!this.net) return;
    if (this.net.role !== 'host') return;
    this.net.startMatch(this._buildMpModeConfig());
  }

  _enterMultiplayerArena() {
    this.closeModal('modal-deploy-mode');
    this.closeModal('modal-multiplayer');
    this.closeMapSelection();
    if (this.mpArena) this.mpArena.isMultiplayer = true;
    const arenaId = this.net?.modeConfig?.arenaTheme || this._selectedMapId || 'alpha';
    this.bridge.startGame(arenaId);
    this.mpArena?.enterMultiplayerSession();
  }

  _copyRoomText(asUrl = false) {
    const code = this.net?.roomCode || document.getElementById('mp-host-room-code')?.textContent || '';
    if (!code || code.includes('-')) return;
    const txt = asUrl ? `${window.location.origin}/?room=${code}` : code;
    navigator.clipboard?.writeText?.(txt).catch(() => {});
    const st = document.getElementById('mp-host-status-txt');
    if (st) st.textContent = asUrl ? `Invite link copied (${txt})` : `Room Code ${code} copied!`;
  }

  _initMultiplayerUI() {
    // Populate 12 paint swatches
    const row = document.getElementById('mp-color-picker');
    if (row) {
      row.innerHTML = '';
      for (const liv of TANK_LIVERIES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mp-swatch-btn' + (liv.id === this._selectedColorId ? ' active' : '');
        btn.style.background = liv.hex;
        btn.title = liv.name;
        btn.setAttribute('data-action', 'mp-pick-color');
        btn.setAttribute('data-color-id', String(liv.id));
        row.appendChild(btn);
      }
      this._syncSelectedColorUI();
    }

    const callsignInput = document.getElementById('mp-input-callsign');
    if (callsignInput) {
      callsignInput.value = 'TANK-' + Math.floor(100 + Math.random() * 899);
      callsignInput.addEventListener('change', () => {
        this.net?.updateLocalProfile({ callsign: this._getCurrentCallsign() });
      });
    }

    const roomInput = document.getElementById('mp-input-room-code');
    if (roomInput) {
      roomInput.addEventListener('keydown', e => {
        if (e.code === 'Enter') {
          e.preventDefault();
          this.joinMultiplayerRoom();
        }
      });
    }

    if (this.net) {
      this.net.on('roster', players => this._renderLobbyRoster(players));
      this.net.on('status', ({ status, errorText, roomCode, role }) => {
        if (role === 'guest') {
          const banner = document.getElementById('mp-join-status-banner');
          if (!banner) return;
          banner.classList.remove('is-error', 'is-ok');
          if (status === 'connected') {
            banner.classList.add('is-ok');
            banner.textContent = `● CONNECTED P2P TO ROOM ${roomCode} — Waiting for Host deploy...`;
          } else if (status === 'error') {
            banner.classList.add('is-error');
            banner.textContent = errorText || 'Connection failed';
          }
        }
      });
      this.net.on('mode_config', cfg => {
        if (cfg?.modeType) {
          this._selectedMpMode = cfg.modeType;
          this._syncModeAndClassUI();
        }
        if (cfg?.arenaTheme) {
          this._selectedMapId = cfg.arenaTheme;
        }
      });
      this.net.on('match_start', () => {
        this._enterMultiplayerArena();
      });
    }
  }

  _syncSelectedColorUI() {
    const liv = getLiveryById(this._selectedColorId);
    const label = document.getElementById('mp-selected-livery-name');
    if (label) {
      label.textContent = liv.name;
      label.style.color = liv.accent;
    }
    document.querySelectorAll('.mp-swatch-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.getAttribute('data-color-id')) === this._selectedColorId);
    });
    // Preview chosen livery immediately on live 3D tank!
    this.mpArena?.applyLocalLivery(this._selectedColorId);
  }

  _renderLobbyRoster(players) {
    const renderInto = (listEl, countEl) => {
      if (!listEl) return;
      if (countEl) countEl.textContent = `${players.length} / ${this.net?.maxPlayers || 12} TANKS`;
      listEl.innerHTML = '';
      for (const p of players) {
        const liv = getLiveryById(p.colorId);
        const item = document.createElement('div');
        item.className = 'mp-roster-item';
        const isMe = p.peerId === this.net?.peerId;
        item.innerHTML = `
          <span class="mp-roster-left">
            <span class="mp-roster-dot" style="background:${liv.hex}"></span>
            <span class="mp-roster-name"></span>
          </span>
          <span class="mp-roster-meta">${p.isHost ? 'HOST' : 'P2P LIVE · ' + (p.pingMs || 8) + 'ms'}</span>
        `;
        item.querySelector('.mp-roster-name').textContent = (p.callsign || 'TANK') + (isMe ? ' (YOU)' : '');
        listEl.appendChild(item);
      }
    };
    renderInto(document.getElementById('mp-host-roster-list'), document.getElementById('mp-host-count'));
    renderInto(document.getElementById('mp-join-roster-list'), document.getElementById('mp-join-count'));
  }

  _checkUrlRoomInvite() {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') || '').trim().toUpperCase();
    if (code.length >= 4) {
      this.openMapSelection();
      this.openMultiplayerLobby('join');
      const input = document.getElementById('mp-input-room-code');
      if (input) input.value = code;
    }
  }

  showComingSoonToast(mapName) {
    const toast = document.getElementById('map-select-toast');
    if (!toast) return;
    toast.textContent = mapName + ' — COMING SOON! SELECT MAP 01 (COMBAT ZONE ALPHA) TO DEPLOY.';
    toast.classList.add('visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
  }

  openModal(modalId) {
    if (modalId === 'modal-controls') {
      modalId = 'modal-options';
      this.switchSettingsTab('tab-controls');
    } else if (modalId === 'modal-options') {
      this.switchSettingsTab('tab-graphics');
    }
    document.getElementById(modalId)?.classList.add('active');
  }

  closeModal(modalId) {
    document.getElementById(modalId)?.classList.remove('active');
  }

  switchSettingsTab(tabId) {
    document.querySelectorAll('.settings-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.settings-tab-pane').forEach(p => p.classList.remove('active'));
    document.getElementById(tabId)?.classList.add('active');
    document.getElementById(tabId.replace('tab-', 'tabbtn-'))?.classList.add('active');
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  syncSettingsUI() {
    const s = this.settings.state;
    const isComic = s.shadingStyle === 'comic';

    document.getElementById('btn-style-pbr')?.classList.toggle('active', !isComic);
    document.getElementById('btn-style-comic')?.classList.toggle('active', isComic);
    document.getElementById('map-style-pbr')?.classList.toggle('active', !isComic);
    document.getElementById('map-style-comic')?.classList.toggle('active', isComic);
    document.getElementById('lobby-style-pbr')?.classList.toggle('active', !isComic);
    document.getElementById('lobby-style-comic')?.classList.toggle('active', isComic);

    const txtStyle = document.getElementById('txt-style-val');
    if (txtStyle) txtStyle.textContent = isComic ? 'COMIC BOOK HD (MANGA NOIR)' : 'REALISTIC HD (SMOOTH PBR)';

    ['potato', 'low', 'med', 'high', 'ultra'].forEach(p => {
      document.getElementById('preset-' + p)?.classList.toggle('active', s.preset === p);
    });
    const txtPreset = document.getElementById('txt-preset-val');
    if (txtPreset) txtPreset.textContent = s.preset.toUpperCase();

    const lobbyPerf = document.getElementById('lobby-perf-btn');
    if (lobbyPerf) lobbyPerf.textContent = `PERF: ${s.preset.toUpperCase()}`;

    const gpuEl = document.getElementById('txt-gpu-info');
    if (gpuEl) {
      const gi = window.__wwtGpuInfo;
      gpuEl.textContent = gi ? `${gi.renderer.slice(0, 48)} (${gi.isIntegrated ? 'iGPU Safe' : 'Discrete'})` : 'DETECTING...';
    }

    const scaleMap = { 0.5: 'btn-scale-50', 0.65: 'btn-scale-65', 0.75: 'btn-scale-75', 1.0: 'btn-scale-100', 1.25: 'btn-scale-125', 1.5: 'btn-scale-150' };
    Object.entries(scaleMap).forEach(([k, id]) => {
      document.getElementById(id)?.classList.toggle('active', Math.abs(s.renderScale - parseFloat(k)) < 0.05);
    });
    const txtScale = document.getElementById('txt-scale-val');
    if (txtScale) txtScale.textContent = s.renderScale + 'x';

    ['off', 'low', 'med', 'high'].forEach(f => {
      document.getElementById('btn-foliage-' + f)?.classList.toggle('active', s.foliageDensity === f);
    });
    const txtFoliage = document.getElementById('txt-foliage-val');
    if (txtFoliage) {
      const fLabels = { off: 'OFF (MAX FPS)', low: 'COMPACT (FAST)', med: 'BALANCED (DEFAULT)', high: 'RICH BIOME' };
      txtFoliage.textContent = fLabels[s.foliageDensity] || s.foliageDensity.toUpperCase();
    }

    document.getElementById('btn-aa-off')?.classList.toggle('active', s.antialias === false);
    document.getElementById('btn-aa-on')?.classList.toggle('active', s.antialias !== false);
    const txtAa = document.getElementById('txt-aa-val');
    if (txtAa) txtAa.textContent = s.antialias === false ? 'OFF (FASTEST)' : 'ON (SMOOTH)';

    document.getElementById('btn-shadows-off')?.classList.toggle('active', !s.shadows);
    document.getElementById('btn-shadows-on')?.classList.toggle('active', Boolean(s.shadows));
    const txtSh = document.getElementById('txt-shadows-val');
    if (txtSh) txtSh.textContent = s.shadows ? 'ON' : 'OFF (FASTEST)';

    const chromaMap = { 0.0: 'btn-chroma-off', 0.0015: 'btn-chroma-mild', 0.0028: 'btn-chroma-intense' };
    Object.entries(chromaMap).forEach(([k, id]) => {
      document.getElementById(id)?.classList.toggle('active', Math.abs(s.chromaticAberration - parseFloat(k)) < 0.0005);
    });
    const txtChroma = document.getElementById('txt-chroma-val');
    if (txtChroma) txtChroma.textContent = s.chromaticAberration > 0 ? String(s.chromaticAberration) : 'DISABLED';

    const fpsBadge = document.getElementById('live-fps-badge');
    if (fpsBadge) fpsBadge.style.display = s.showFps ? 'inline-flex' : 'none';
    document.getElementById('btn-fps-on')?.classList.toggle('active', s.showFps);
    document.getElementById('btn-fps-off')?.classList.toggle('active', !s.showFps);

    const sensMap = { 0.5: 'btn-sens-50', 1.0: 'btn-sens-100', 1.5: 'btn-sens-150', 2.0: 'btn-sens-200' };
    Object.entries(sensMap).forEach(([k, id]) => {
      document.getElementById(id)?.classList.toggle('active', Math.abs(s.mouseSens - parseFloat(k)) < 0.1);
    });
    const txtSens = document.getElementById('txt-sens-val');
    if (txtSens) txtSens.textContent = s.mouseSens + 'x';

    document.getElementById('btn-invert-off')?.classList.toggle('active', !s.invertY);
    document.getElementById('btn-invert-on')?.classList.toggle('active', s.invertY);
    const txtInv = document.getElementById('txt-invert-val');
    if (txtInv) txtInv.textContent = s.invertY ? 'INVERTED (ON)' : 'NORMAL (OFF)';

    document.getElementById('btn-audio-on')?.classList.toggle('active', !s.audioMuted);
    document.getElementById('btn-audio-off')?.classList.toggle('active', s.audioMuted);
    const optTxtAud = document.getElementById('opt-txt-audio');
    if (optTxtAud) optTxtAud.textContent = s.audioMuted ? 'MUTED' : 'ENABLED';
    const homeAudBtn = document.getElementById('lobby-audio-btn');
    if (homeAudBtn) homeAudBtn.textContent = s.audioMuted ? 'SFX: MUTED' : 'SFX: ON';
    const sliderVol = document.getElementById('slider-volume');
    if (sliderVol) sliderVol.value = String(s.masterVolume);
    const txtVol = document.getElementById('txt-vol-val');
    if (txtVol) txtVol.textContent = s.masterVolume + '%';

    document.getElementById('btn-music-on')?.classList.toggle('active', s.musicEnabled !== false);
    document.getElementById('btn-music-off')?.classList.toggle('active', s.musicEnabled === false);
    const optTxtMusic = document.getElementById('opt-txt-music');
    if (optTxtMusic) optTxtMusic.textContent = s.musicEnabled === false ? 'OFF' : 'ON';
    const sliderMusic = document.getElementById('slider-music-vol');
    if (sliderMusic) sliderMusic.value = String(s.musicVolume ?? 55);
    const txtMusic = document.getElementById('txt-music-vol-val');
    if (txtMusic) txtMusic.textContent = (s.musicVolume ?? 55) + '%';

    document.getElementById('btn-sfx-on')?.classList.toggle('active', s.sfxEnabled !== false);
    document.getElementById('btn-sfx-off')?.classList.toggle('active', s.sfxEnabled === false);
    const optTxtSfx = document.getElementById('opt-txt-sfx');
    if (optTxtSfx) optTxtSfx.textContent = s.sfxEnabled === false ? 'OFF' : 'ON';
    const sliderSfx = document.getElementById('slider-sfx-vol');
    if (sliderSfx) sliderSfx.value = String(s.sfxVolume ?? 100);
    const txtSfx = document.getElementById('txt-sfx-vol-val');
    if (txtSfx) txtSfx.textContent = (s.sfxVolume ?? 100) + '%';
  }

  _bindDelegatedEvents() {
    document.addEventListener('click', e => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;

      // Backdrop close on active modal overlay
      if (target.classList.contains('menu-modal-overlay') && target.classList.contains('active')) {
        target.classList.remove('active');
        return;
      }

      const actionEl = target.closest('[data-action]');
      if (!actionEl) return;

      const action = actionEl.getAttribute('data-action');
      switch (action) {
        case 'play': this.handlePlayAction(); break;
        case 'open-maps': this.openMapSelection(); break;
        case 'close-maps': this.closeMapSelection(); break;
        case 'deploy-map': this.deployToMap(actionEl.getAttribute('data-map') || 'alpha'); break;
        case 'pick-arena': {
          this._selectedMapId = actionEl.getAttribute('data-map') || 'alpha';
          this.openDeployModeSelector(this._selectedMapId);
          break;
        }
        case 'select-deploy-mode': this.openDeployModeSelector(actionEl.getAttribute('data-map')); break;
        case 'pick-solo-mode': {
          this._selectedSoloMode = actionEl.getAttribute('data-mode') || 'solo_free_roam';
          this._syncModeAndClassUI();
          break;
        }
        case 'pick-mp-mode': {
          this._selectedMpMode = actionEl.getAttribute('data-mode') || 'mp_classic_ffa';
          this._syncModeAndClassUI();
          if (this.net?.role === 'host') {
            this.net.setModeConfig(this._buildMpModeConfig());
          }
          break;
        }
        case 'pick-tank-class': {
          const parsedClass = Number(actionEl.getAttribute('data-class-id'));
          this._selectedClassId = Number.isFinite(parsedClass) ? parsedClass : 1;
          this._syncModeAndClassUI();
          this.net?.updateLocalProfile({ classId: this._selectedClassId });
          break;
        }
        case 'deploy-solo': this.deploySolo(this._selectedMapId || 'alpha'); break;
        case 'open-multiplayer': this.openMultiplayerLobby('host'); break;
        case 'close-multiplayer': this.closeMultiplayerLobby(); break;
        case 'mp-tab': this.switchMultiplayerTab(actionEl.getAttribute('data-mp-tab')); break;
        case 'mp-host-create': this.createMultiplayerRoom(); break;
        case 'mp-copy-code': this._copyRoomText(false); break;
        case 'mp-copy-link': this._copyRoomText(true); break;
        case 'mp-start-match': this.launchMultiplayerMatch(); break;
        case 'mp-join-connect': this.joinMultiplayerRoom(); break;
        case 'mp-pick-color': {
          this._selectedColorId = Number(actionEl.getAttribute('data-color-id')) || 0;
          this._syncSelectedColorUI();
          this.net?.updateLocalProfile({ colorId: this._selectedColorId });
          break;
        }
        case 'toggle-scoreboard': {
          const el = document.getElementById('mp-scoreboard-overlay');
          this.mpArena?.setScoreboardVisible(!el?.classList.contains('active'));
          break;
        }
        case 'soon-map': this.showComingSoonToast(actionEl.getAttribute('data-map-name') || 'ARENA'); break;
        case 'open-menu': this.bridge.openMenu(); break;
        case 'open-modal': {
          const mid = actionEl.getAttribute('data-modal');
          if (mid === 'modal-options') this._pendingSettings = { ...this.settings.state };
          this.openModal(mid);
          break;
        }
        case 'close-modal': this.closeModal(actionEl.getAttribute('data-modal')); break;
        case 'apply-settings': {
          if (this._pendingSettings && Object.keys(this._pendingSettings).length) {
            this.settings.update(this._pendingSettings);
            this._pendingSettings = null;
          }
          this.closeModal(actionEl.getAttribute('data-modal') || 'modal-options');
          break;
        }
        case 'switch-tab': this.switchSettingsTab(actionEl.getAttribute('data-tab')); break;
        case 'toggle-audio': this.settings.update({ audioMuted: !this.settings.state.audioMuted }); break;
        case 'toggle-fullscreen': this.toggleFullscreen(); break;
        case 'set-style': {
          const st = actionEl.getAttribute('data-style');
          this._pendingSettings = { ...(this._pendingSettings || this.settings.state), shadingStyle: st };
          document.getElementById('btn-style-pbr')?.classList.toggle('active', st === 'realistic');
          document.getElementById('btn-style-comic')?.classList.toggle('active', st === 'comic');
          const lbl = document.getElementById('txt-style-val');
          if (lbl) lbl.textContent = st === 'comic' ? 'COMIC BOOK HD (MANGA NOIR)' : 'REALISTIC HD (SMOOTH PBR)';
          break;
        }
        case 'set-preset': this.settings.applyPreset(actionEl.getAttribute('data-preset')); break;
        case 'cycle-perf-quick': {
          const order = ['potato', 'low', 'med', 'high'];
          const curIdx = order.indexOf(this.settings.state.preset);
          const next = order[(curIdx + 1) % order.length];
          this.settings.applyPreset(next);
          break;
        }
        case 'set-scale': this.settings.update({ renderScale: parseFloat(actionEl.getAttribute('data-scale')), preset: 'custom' }); break;
        case 'set-foliage': this.settings.update({ foliageDensity: actionEl.getAttribute('data-foliage'), preset: 'custom' }); break;
        case 'set-aa': this.settings.update({ antialias: actionEl.getAttribute('data-aa') === 'true', preset: 'custom' }); break;
        case 'set-shadows': this.settings.update({ shadows: actionEl.getAttribute('data-shadows') === 'true', preset: 'custom' }); break;
        case 'set-chroma': this.settings.update({ chromaticAberration: parseFloat(actionEl.getAttribute('data-chroma')), preset: 'custom' }); break;
        case 'set-fps': this.settings.update({ showFps: actionEl.getAttribute('data-fps') === 'true' }); break;
        case 'set-sens': this.settings.update({ mouseSens: parseFloat(actionEl.getAttribute('data-sens')) }); break;
        case 'set-invert': this.settings.update({ invertY: actionEl.getAttribute('data-invert') === 'true' }); break;
        case 'set-muted': this.settings.update({ audioMuted: actionEl.getAttribute('data-muted') === 'true' }); break;
        case 'set-music': this.settings.update({ musicEnabled: actionEl.getAttribute('data-music') === 'true' }); break;
        case 'set-sfx': this.settings.update({ sfxEnabled: actionEl.getAttribute('data-sfx') === 'true' }); break;
        case 'set-mob-mode': this.mobile.setMode(actionEl.getAttribute('data-mob-mode')); break;
      }
    });

    const volSlider = document.getElementById('slider-volume');
    if (volSlider) {
      volSlider.addEventListener('input', () => {
        this.settings.update({ masterVolume: parseInt(volSlider.value, 10) });
      });
    }
    const musicSlider = document.getElementById('slider-music-vol');
    if (musicSlider) {
      musicSlider.addEventListener('input', () => {
        this.settings.update({ musicVolume: parseInt(musicSlider.value, 10) });
      });
    }
    const sfxSlider = document.getElementById('slider-sfx-vol');
    if (sfxSlider) {
      sfxSlider.addEventListener('input', () => {
        this.settings.update({ sfxVolume: parseInt(sfxSlider.value, 10) });
      });
    }
  }

  _bindGlobalInput() {
    window.addEventListener('keydown', e => {
      if (window.__wwtChatOpen) return;
      const mapEl = document.getElementById('map-select-screen');
      const isMapOpen = Boolean(mapEl && mapEl.classList.contains('active'));
      const openModal = document.querySelector('.menu-modal-overlay.active');

      if (e.code === 'Escape') {
        if (openModal) { openModal.classList.remove('active'); return; }
        if (isMapOpen) { this.closeMapSelection(); return; }
        if (this.bridge.isMenuOpen) {
          if (this.bridge.hasStartedGame) this.bridge.startGame();
        } else {
          this.bridge.openMenu();
        }
        return;
      }

      if (this.bridge.isMenuOpen) {
        if ((e.code === 'Enter' || e.code === 'Space') && !openModal) {
          // Do not intercept Enter when user focused a real button (accessibility)
          if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
          e.preventDefault();
          if (isMapOpen) this.deployToMap('alpha');
          else this.handlePlayAction();
        }
        return;
      }

      if (e.code === 'Space') this.bridge.fireCannon();
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.bridge.isBoosting = true;
    });

    window.addEventListener('keyup', e => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.bridge.isBoosting = false;
    });

    window.addEventListener('pointerdown', e => {
      if (this.bridge.isMenuOpen || window.__mobileProControlsActive || window.__wwtChatOpen) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest('button, a, input, textarea, select, #ww-chat-panel, #game-home-screen, #map-select-screen, .menu-modal-overlay, #mobile-controls, #mobile-rotate-gate')) return;
      this.bridge.requestPointerLock();
    }, true);

    window.addEventListener('mousedown', e => {
      if (this.bridge.isMenuOpen || window.__mobileProControlsActive || window.__wwtChatOpen) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target && target.closest('button, a, input, select, textarea, #ww-chat-panel, #game-home-screen, #map-select-screen, .menu-modal-overlay, #mobile-controls, #mobile-rotate-gate')) return;
      if (e.button === 0) this.bridge.fireCannon();
    });

    document.addEventListener('pointerlockchange', () => {
      if (this.bridge.isMenuOpen && document.pointerLockElement) {
        try { document.exitPointerLock?.(); } catch {}
      }
    });
  }
}
