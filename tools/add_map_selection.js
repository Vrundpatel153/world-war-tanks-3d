import fs from 'fs';

let html = fs.readFileSync('index.html', 'utf8');
const nl = html.includes('\r\n') ? '\r\n' : '\n';
const norm = s => s.replace(/\r?\n/g, nl);

function replaceExact(target, replacement, label) {
  const t = norm(target);
  const r = norm(replacement);
  if (!html.includes(t)) {
    console.error('FAILED TO FIND:', label);
    process.exit(1);
  }
  html = html.replace(t, r);
  console.log('SUCCESS:', label);
}

// 1. Add #map-select-screen to tactical cursor rules
replaceExact(
  `    body.in-menu-mode *,
    #game-home-screen,
    #game-home-screen *,
    .menu-modal-overlay,`,
  `    body.in-menu-mode *,
    #game-home-screen,
    #game-home-screen *,
    #map-select-screen,
    #map-select-screen *,
    .menu-modal-overlay,`,
  'cursor selector base'
);

replaceExact(
  `    #game-home-screen [role="button"],
    .menu-modal-overlay button,`,
  `    #game-home-screen [role="button"],
    #map-select-screen button,
    #map-select-screen [role="button"],
    #map-select-screen .map-card--active,
    .menu-modal-overlay button,`,
  'cursor selector pointer'
);

// 2. Add Map Selection & Deploy Loader CSS
const mapCss = `    body.in-menu-mode #aim-required-alert { display: none !important; opacity: 0 !important; pointer-events: none !important; 
      display: none !important;
    }

    /* =========================================================
       MAP SELECTION SCREEN (MENU -> PLAY -> SELECT BATTLEGROUND)
       ========================================================= */
    #map-select-screen {
      position: fixed !important;
      inset: 0 !important;
      z-index: 100010 !important;
      display: flex !important;
      flex-direction: column !important;
      justify-content: space-between !important;
      align-items: center !important;
      padding: 28px 44px 22px 44px !important;
      box-sizing: border-box !important;
      background:
        radial-gradient(circle at 50% 20%, rgba(28, 38, 56, 0.94) 0%, rgba(11, 14, 22, 0.99) 70%, #07090e 100%),
        linear-gradient(rgba(199, 255, 114, 0.03) 1px, transparent 1px),
        linear-gradient(90deg, rgba(199, 255, 114, 0.03) 1px, #07090e 1px) !important;
      background-size: 100% 100%, 40px 40px, 40px 40px !important;
      font-family: "Rajdhani", "Barlow Condensed", sans-serif;
      color: #e2e8f0;
      user-select: none;
      overflow-y: auto;
      opacity: 0;
      visibility: hidden;
      pointer-events: none !important;
      transition: opacity 0.24s ease, visibility 0.24s ease;
    }

    #map-select-screen.active {
      opacity: 1 !important;
      visibility: visible !important;
      pointer-events: auto !important;
    }

    .map-select-header {
      width: 100%;
      max-width: 1320px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      border-bottom: 1px solid rgba(199, 255, 114, 0.25);
      padding-bottom: 14px;
      flex-wrap: wrap;
    }

    .map-header-left {
      display: flex;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
    }

    .map-back-btn {
      padding: 9px 18px;
      background: rgba(19, 23, 34, 0.92);
      border: 1px solid #2d3548;
      border-radius: 5px;
      color: #c7ff72;
      font-family: "Rajdhani", "Barlow Condensed", sans-serif;
      font-size: 14px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      transition: all 0.15s ease;
    }

    .map-back-btn:hover {
      border-color: #c7ff72;
      background: #1b2232;
      box-shadow: 0 0 14px rgba(199, 255, 114, 0.25);
    }

    .map-style-switch {
      display: flex;
      align-items: center;
      gap: 6px;
      background: rgba(14, 18, 27, 0.92);
      border: 1px solid #273045;
      padding: 5px 8px;
      border-radius: 6px;
    }

    .map-style-label {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.12em;
      color: #8f9bb3;
      padding: 0 6px;
    }

    .map-style-pill {
      padding: 6px 12px;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 4px;
      color: #94a3b8;
      font-family: "Rajdhani", "Barlow Condensed", sans-serif;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      transition: all 0.15s ease;
    }

    .map-style-pill:hover {
      color: #ffffff;
      border-color: #36415c;
    }

    .map-style-pill.active {
      background: #c7ff72;
      color: #080a0f;
      box-shadow: 0 0 12px rgba(199, 255, 114, 0.35);
    }

    .map-select-body {
      width: 100%;
      max-width: 1320px;
      margin: auto 0;
      padding: 18px 0;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }

    .map-title-block {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      flex-wrap: wrap;
    }

    .map-title-block h2 {
      margin: 0;
      font-size: 40px;
      font-weight: 900;
      letter-spacing: 0.06em;
      color: #ffffff;
      line-height: 1;
      text-transform: uppercase;
    }

    .map-title-block h2 span {
      color: #c7ff72;
    }

    .map-title-sub {
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.14em;
      color: #8f9bb3;
      margin-top: 6px;
      text-transform: uppercase;
    }

    .map-pvp-pill {
      padding: 6px 14px;
      background: rgba(0, 255, 170, 0.1);
      border: 1px solid rgba(0, 255, 170, 0.4);
      border-radius: 4px;
      color: #00ffaa;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }

    .map-cards-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 18px;
      width: 100%;
    }

    @media (max-width: 1120px) {
      .map-cards-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 640px) {
      .map-cards-grid {
        grid-template-columns: 1fr;
      }
    }

    .map-card {
      position: relative;
      background: rgba(15, 19, 29, 0.95);
      border: 1px solid #262e42;
      clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px));
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
    }

    .map-card--active {
      border: 1.5px solid #c7ff72;
      box-shadow: 0 10px 36px rgba(199, 255, 114, 0.18), inset 0 0 24px rgba(199, 255, 114, 0.04);
      cursor: pointer;
    }

    .map-card--active:hover {
      transform: translateY(-4px);
      box-shadow: 0 16px 44px rgba(199, 255, 114, 0.32);
    }

    .map-card--locked {
      opacity: 0.74;
      border-color: #202636;
      filter: saturate(0.65);
    }

    .map-card--locked:hover {
      border-color: #36415c;
      opacity: 0.88;
    }

    .map-preview {
      position: relative;
      height: 156px;
      background: #0c101a;
      border-bottom: 1px solid #242c3d;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .map-preview svg {
      width: 100%;
      height: 100%;
      display: block;
    }

    .map-badge {
      position: absolute;
      top: 10px;
      left: 10px;
      padding: 4px 10px;
      border-radius: 3px;
      font-size: 11px;
      font-weight: 900;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }

    .map-badge--live {
      background: #00ffaa;
      color: #06140f;
      box-shadow: 0 0 14px rgba(0, 255, 170, 0.45);
    }

    .map-badge--soon {
      background: rgba(15, 20, 32, 0.92);
      border: 1px solid #ffaa00;
      color: #ffaa00;
    }

    .map-index-tag {
      position: absolute;
      top: 10px;
      right: 12px;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: rgba(255, 255, 255, 0.75);
      background: rgba(8, 10, 15, 0.8);
      padding: 2px 7px;
      border-radius: 3px;
    }

    .map-lock-veil {
      position: absolute;
      inset: 0;
      background: rgba(8, 10, 16, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }

    .map-lock-stamp {
      padding: 6px 14px;
      border: 1.5px dashed rgba(255, 170, 0, 0.75);
      background: rgba(12, 15, 24, 0.9);
      color: #ffaa00;
      font-size: 12px;
      font-weight: 900;
      letter-spacing: 0.2em;
      border-radius: 4px;
    }

    .map-card-content {
      padding: 16px 18px 18px 18px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex: 1;
    }

    .map-card-name {
      font-size: 21px;
      font-weight: 900;
      color: #ffffff;
      letter-spacing: 0.05em;
      line-height: 1.1;
      text-transform: uppercase;
    }

    .map-card--active .map-card-name {
      color: #c7ff72;
    }

    .map-card-sub {
      font-size: 12px;
      font-weight: 600;
      color: #8f9bb3;
      line-height: 1.45;
      min-height: 36px;
    }

    .map-tags-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .map-tag {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.08em;
      padding: 3px 7px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid #273045;
      border-radius: 3px;
      color: #cbd5e1;
      text-transform: uppercase;
    }

    .map-deploy-btn {
      margin-top: auto;
      width: 100%;
      padding: 12px 14px;
      background: linear-gradient(135deg, #c7ff72 0%, #9ce23e 100%);
      border: none;
      border-radius: 4px;
      color: #080a0f;
      font-family: "Rajdhani", "Barlow Condensed", sans-serif;
      font-size: 15px;
      font-weight: 900;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      transition: all 0.15s ease;
    }

    .map-deploy-btn:hover {
      background: linear-gradient(135deg, #dbff95 0%, #b5f856 100%);
      box-shadow: 0 0 18px rgba(199, 255, 114, 0.45);
    }

    .map-soon-btn {
      margin-top: auto;
      width: 100%;
      padding: 11px 14px;
      background: rgba(22, 27, 40, 0.9);
      border: 1px solid #2d364d;
      border-radius: 4px;
      color: #6f7c96;
      font-family: "Rajdhani", "Barlow Condensed", sans-serif;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      cursor: not-allowed;
    }

    #map-select-toast {
      min-height: 22px;
      text-align: center;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.12em;
      color: #ffaa00;
      opacity: 0;
      transition: opacity 0.2s ease;
    }

    #map-select-toast.visible {
      opacity: 1;
    }

    /* Brief Tactical Deployment Transition Overlay */
    #map-deploy-loader {
      position: fixed;
      inset: 0;
      z-index: 100020;
      background: rgba(8, 10, 15, 0.96);
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      font-family: "Rajdhani", "Barlow Condensed", sans-serif;
      color: #c7ff72;
      pointer-events: auto;
    }

    #map-deploy-loader.active {
      display: flex;
    }

    .deploy-loader-title {
      font-size: 28px;
      font-weight: 900;
      letter-spacing: 0.14em;
      color: #ffffff;
      text-transform: uppercase;
    }

    .deploy-loader-sub {
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.16em;
      color: #00ffaa;
      text-transform: uppercase;
    }

    .deploy-loader-bar-shell {
      width: min(380px, 82vw);
      height: 8px;
      background: #171c28;
      border: 1px solid #2f3952;
      border-radius: 999px;
      overflow: hidden;
    }

    .deploy-loader-bar-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #00ffaa, #c7ff72);
      transition: width 0.25s ease-out;
    }`;

replaceExact(
  `    body.in-menu-mode #aim-required-alert { display: none !important; opacity: 0 !important; pointer-events: none !important; 
      display: none !important;
    }`,
  mapCss,
  'Map Selection CSS'
);

// 3. Safe pointer lock helper + listeners
replaceExact(
  `      // Pointer Lock on Canvas Click
      const canvas = document.querySelector('#webgl');
      if (canvas) {
        canvas.addEventListener('click', function () {
          if (window.isGameMenuOpen) return;
          if (!document.pointerLockElement) {
            canvas.requestPointerLock?.();
          }
        });
      }`,
  `      function safeRequestPointerLock(el) {
        if (!el || document.pointerLockElement === el) return;
        try {
          const p = el.requestPointerLock && el.requestPointerLock();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (err) {}
      }

      // Pointer Lock on Canvas Click
      const canvas = document.querySelector('#webgl');
      if (canvas) {
        canvas.addEventListener('click', function () {
          if (window.isGameMenuOpen) return;
          safeRequestPointerLock(canvas);
        });
      }`,
  'safeRequestPointerLock + canvas click'
);

replaceExact(
  `      // Strict Canvas click lock for seamless PC mouse look (DISABLED IN MENUS)
      window.addEventListener('pointerdown', function (e) {
        if (window.isGameMenuOpen) return;
        if (!e.target || e.target.closest('button, a, input, textarea, select, .game-home-screen, .menu-modal-overlay, .game-command-deck, .tactical-spec-card')) return;
        const canvas = document.querySelector('canvas');
        if (canvas && document.pointerLockElement !== canvas) {
          canvas.requestPointerLock?.();
        }
      }, true);`,
  `      // Strict Canvas click lock for seamless PC mouse look (DISABLED IN MENUS)
      window.addEventListener('pointerdown', function (e) {
        if (window.isGameMenuOpen) return;
        if (!e.target || e.target.closest('button, a, input, textarea, select, .game-home-screen, #map-select-screen, #map-deploy-loader, .menu-modal-overlay, .game-command-deck, .tactical-spec-card')) return;
        const canvas = document.querySelector('canvas');
        safeRequestPointerLock(canvas);
      }, true);`,
  'pointerdown guard'
);

replaceExact(
  `        if (e.target && e.target.closest('button, a, input, select, textarea, .game-home-screen, .menu-modal-overlay, .game-command-deck, .tactical-spec-card, #settings-modal, #hud-modal-layer')) return;`,
  `        if (e.target && e.target.closest('button, a, input, select, textarea, .game-home-screen, #map-select-screen, #map-deploy-loader, .menu-modal-overlay, .game-command-deck, .tactical-spec-card, #settings-modal, #hud-modal-layer')) return;`,
  'mousedown guard'
);

// 4. Update Home Menu CTA & Action List
replaceExact(
  `          <!-- Massive Primary DEPLOY CTA Button -->
          <button class="btn-deck-deploy" onclick="window.startGameFromMenu()">
            <div class="btn-deploy-main">
              <span>▶</span>
              <span id="btn-deck-play-txt">DEPLOY TO BATTLE</span>
            </div>
            <div class="btn-deploy-sub">ENTER OPEN WORLD BATTLEFIELD // FREE ROAM [ENTER]</div>
          </button>

          <!-- Tactical Actions Menu -->
          <div class="deck-actions-list">
            <button class="btn-deck-action" onclick="window.openMenuModal('modal-controls')">
              <div><span class="action-num">[01]</span><span>FIELD MANUAL &amp; CONTROLS</span></div>
              <span class="action-arrow">&rarr;</span>
            </button>
            <button class="btn-deck-action" onclick="window.openMenuModal('modal-options')">
              <div><span class="action-num">[02]</span><span>GRAPHICS &amp; SYSTEM SETTINGS</span></div>
              <span class="action-arrow">&rarr;</span>
            </button>
            <button class="btn-deck-action" onclick="window.openMenuModal('modal-map')">
              <div><span class="action-num">[03]</span><span>SECTOR ALPHA MAP &amp; RECON</span></div>
              <span class="action-arrow">&rarr;</span>
            </button>
            <button id="btn-home-audio" class="btn-deck-action" onclick="window.toggleMenuAudio()">
              <div><span class="action-num">[04]</span><span id="txt-home-audio">AUDIO SFX: ENABLED</span></div>
              <span class="action-arrow">&rarr;</span>
            </button>
          </div>`,
  `          <!-- Massive Primary PLAY CTA Button -->
          <button class="btn-deck-deploy" onclick="window.handlePlayAction()">
            <div class="btn-deploy-main">
              <span>▶</span>
              <span id="btn-deck-play-txt">PLAY BATTLEGROUND</span>
            </div>
            <div id="btn-deck-play-sub" class="btn-deploy-sub">SELECT ARENA MAP &amp; DEPLOY TO COMBAT [ENTER]</div>
          </button>

          <!-- Tactical Actions Menu -->
          <div class="deck-actions-list">
            <button class="btn-deck-action" onclick="window.openMapSelection()">
              <div><span class="action-num">[01]</span><span>BATTLEFIELD MAP SELECTION</span></div>
              <span class="action-arrow">&rarr;</span>
            </button>
            <button class="btn-deck-action" onclick="window.openMenuModal('modal-controls')">
              <div><span class="action-num">[02]</span><span>FIELD MANUAL &amp; CONTROLS</span></div>
              <span class="action-arrow">&rarr;</span>
            </button>
            <button class="btn-deck-action" onclick="window.openMenuModal('modal-options')">
              <div><span class="action-num">[03]</span><span>GRAPHICS &amp; SYSTEM SETTINGS</span></div>
              <span class="action-arrow">&rarr;</span>
            </button>
            <button id="btn-home-audio" class="btn-deck-action" onclick="window.toggleMenuAudio()">
              <div><span class="action-num">[04]</span><span id="txt-home-audio">AUDIO SFX: ENABLED</span></div>
              <span class="action-arrow">&rarr;</span>
            </button>
          </div>`,
  'Home Menu Play CTA + Map Selection action'
);

// 5. Insert #map-select-screen and #map-deploy-loader HTML
const mapHtml = `    <!-- Modals: Controls & Settings -->`;
const mapScreenHtml = `    <!-- Tactical Map Selection Screen (Play -> Select Battleground -> Deploy) -->
    <div id="map-select-screen" aria-label="Battlefield Map Selection">
      <div class="map-select-header">
        <div class="map-header-left">
          <button class="map-back-btn" onclick="window.closeMapSelection()">&larr; BACK TO MENU</button>
          <div class="deck-brand">
            <span class="deck-badge">WW TANKS</span>
            <span class="deck-sector">ARENA SELECT // MULTI-PVP BATTLEGROUND ROTATION</span>
          </div>
        </div>
        <div class="map-style-switch">
          <span class="map-style-label">VISUAL THEME:</span>
          <button id="map-style-pbr" class="map-style-pill active" onclick="window.setVisualStyle('realistic')">REALISTIC HD</button>
          <button id="map-style-comic" class="map-style-pill" onclick="window.setVisualStyle('comic')">COMIC BOOK (CARTOON)</button>
        </div>
      </div>

      <div class="map-select-body">
        <div class="map-title-block">
          <div>
            <h2>SELECT <span>BATTLEGROUND</span></h2>
            <div class="map-title-sub">CHOOSE DEPLOYMENT SECTOR // MAP 01 OPTIMIZED FOR HIGH-FPS TANK SKIRMISHES</div>
          </div>
          <div class="map-pvp-pill">● 60+ FPS ARENA ENGINE READY</div>
        </div>

        <div class="map-cards-grid">
          <!-- MAP 01: CURRENT WORLD (ACTIVE PLAYABLE) -->
          <div class="map-card map-card--active" role="button" tabindex="0" onclick="window.deployToMap('alpha')">
            <div class="map-preview">
              <svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
                <defs>
                  <linearGradient id="bgAlpha" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="#19231f" />
                    <stop offset="100%" stop-color="#0f1722" />
                  </linearGradient>
                </defs>
                <rect width="320" height="160" fill="url(#bgAlpha)" />
                <path d="M0 95 L320 95" stroke="#2a3140" stroke-width="26" />
                <path d="M165 0 L165 160" stroke="#2a3140" stroke-width="22" />
                <path d="M0 95 L320 95" stroke="#e2b73b" stroke-width="2" stroke-dasharray="10 8" />
                <path d="M165 0 L165 160" stroke="#e2b73b" stroke-width="2" stroke-dasharray="10 8" />
                <rect x="42" y="24" width="54" height="36" rx="4" fill="#2d4a6e" stroke="#c7ff72" stroke-width="1.5" />
                <circle cx="242" cy="48" r="22" fill="#3a4c6e" stroke="#00ffaa" stroke-width="1.5" />
                <rect x="215" y="114" width="66" height="24" rx="2" fill="#b45309" stroke="#fcd34d" stroke-width="1" />
                <rect x="34" y="118" width="44" height="20" rx="2" fill="#15803d" stroke="#86efac" stroke-width="1" />
                <circle cx="165" cy="95" r="7" fill="#c7ff72" />
                <circle cx="165" cy="95" r="14" fill="none" stroke="#c7ff72" stroke-width="1.5" stroke-dasharray="4 3" />
              </svg>
              <span class="map-badge map-badge--live">● ACTIVE WORLD</span>
              <span class="map-index-tag">MAP 01</span>
            </div>
            <div class="map-card-content">
              <div class="map-card-name">COMBAT ZONE ALPHA</div>
              <div class="map-card-sub">Industrial compound, asphalt highway crossroads, fuel silos &amp; open flanking plains.</div>
              <div class="map-tags-row">
                <span class="map-tag">CURRENT WORLD</span>
                <span class="map-tag">4 KM² ARENA</span>
                <span class="map-tag">PVP READY</span>
              </div>
              <button class="map-deploy-btn" onclick="event.stopPropagation(); window.deployToMap('alpha')">DEPLOY TO MAP 01 ▶</button>
            </div>
          </div>

          <!-- MAP 02: COMING SOON -->
          <div class="map-card map-card--locked" onclick="window.selectComingSoonMap('FROSTLINE CITADEL')">
            <div class="map-preview">
              <svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
                <rect width="320" height="160" fill="#111b2b" />
                <path d="M0 110 Q90 80 180 105 T320 90 L320 160 L0 160 Z" fill="#1d3557" opacity="0.6" />
                <polygon points="40,120 95,45 145,120" fill="#2b4560" />
                <polygon points="180,120 245,35 305,120" fill="#243b55" />
                <path d="M20 140 L300 40" stroke="#7dd3fc" stroke-width="4" opacity="0.4" />
              </svg>
              <span class="map-badge map-badge--soon">COMING SOON</span>
              <span class="map-index-tag">MAP 02</span>
              <div class="map-lock-veil"><div class="map-lock-stamp">IN DEVELOPMENT</div></div>
            </div>
            <div class="map-card-content">
              <div class="map-card-name">FROSTLINE CITADEL</div>
              <div class="map-card-sub">Snowy alpine fortress, frozen canal bridges &amp; fortified bunker crossfire lanes.</div>
              <div class="map-tags-row">
                <span class="map-tag">WINTER ARENA</span>
                <span class="map-tag">5V5 SQUAD PVP</span>
              </div>
              <button class="map-soon-btn" type="button">COMING SOON</button>
            </div>
          </div>

          <!-- MAP 03: COMING SOON -->
          <div class="map-card map-card--locked" onclick="window.selectComingSoonMap('SCORCHED CANYON')">
            <div class="map-preview">
              <svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
                <rect width="320" height="160" fill="#211610" />
                <path d="M0 105 L95 62 L175 95 L255 55 L320 95 L320 160 L0 160 Z" fill="#5c341d" />
                <path d="M0 130 L140 105 L320 135 L320 160 L0 160 Z" fill="#7c4727" />
                <circle cx="245" cy="40" r="18" fill="#f59e0b" opacity="0.45" />
              </svg>
              <span class="map-badge map-badge--soon">COMING SOON</span>
              <span class="map-index-tag">MAP 03</span>
              <div class="map-lock-veil"><div class="map-lock-stamp">IN DEVELOPMENT</div></div>
            </div>
            <div class="map-card-content">
              <div class="map-card-name">SCORCHED CANYON</div>
              <div class="map-card-sub">Sun-baked sandstone gorge, desert refinery derricks &amp; long-range ridge duels.</div>
              <div class="map-tags-row">
                <span class="map-tag">DESERT RIDGE</span>
                <span class="map-tag">SNIPER LANES</span>
              </div>
              <button class="map-soon-btn" type="button">COMING SOON</button>
            </div>
          </div>

          <!-- MAP 04: COMING SOON -->
          <div class="map-card map-card--locked" onclick="window.selectComingSoonMap('NEON HARBOR DOCKS')">
            <div class="map-preview">
              <svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
                <rect width="320" height="160" fill="#0d1724" />
                <rect x="0" y="112" width="320" height="48" fill="#0b2942" />
                <rect x="28" y="64" width="60" height="44" fill="#1e3a5f" stroke="#38bdf8" stroke-width="1" />
                <rect x="112" y="50" width="70" height="58" fill="#164e63" stroke="#22d3ee" stroke-width="1" />
                <rect x="210" y="72" width="76" height="36" fill="#312e81" stroke="#818cf8" stroke-width="1" />
              </svg>
              <span class="map-badge map-badge--soon">COMING SOON</span>
              <span class="map-index-tag">MAP 04</span>
              <div class="map-lock-veil"><div class="map-lock-stamp">IN DEVELOPMENT</div></div>
            </div>
            <div class="map-card-content">
              <div class="map-card-name">NEON HARBOR DOCKS</div>
              <div class="map-card-sub">Coastal shipping container maze, twin gantry cranes &amp; tight urban ambush routes.</div>
              <div class="map-tags-row">
                <span class="map-tag">DOCKYARD CQC</span>
                <span class="map-tag">MULTI-PVP</span>
              </div>
              <button class="map-soon-btn" type="button">COMING SOON</button>
            </div>
          </div>
        </div>

        <div id="map-select-toast"></div>
      </div>

      <div class="deck-footer">
        <div><span>MAP 01</span> LIVE PLAYABLE</div>
        <div>&middot;</div>
        <div><span>MAPS 02 - 04</span> COMING SOON</div>
        <div>&middot;</div>
        <div><span>ENTER</span> DEPLOY TO COMBAT ZONE ALPHA</div>
        <div>&middot;</div>
        <div><span>ESC</span> RETURN TO MENU</div>
      </div>
    </div>

    <!-- Brief Tactical Deployment Overlay -->
    <div id="map-deploy-loader" aria-live="polite">
      <div class="deploy-loader-title" id="deploy-loader-title">DEPLOYING TO COMBAT ZONE ALPHA</div>
      <div class="deploy-loader-sub" id="deploy-loader-sub">SYNCHRONIZING ARENA PHYSICS &amp; TANK TELEMETRY...</div>
      <div class="deploy-loader-bar-shell">
        <div class="deploy-loader-bar-fill" id="deploy-loader-bar"></div>
      </div>
    </div>

    <!-- Modals: Controls & Settings -->`;

replaceExact(mapHtml, mapScreenHtml, 'Insert #map-select-screen and #map-deploy-loader');

// 6. Preserve user shadingStyle in localStorage migration
replaceExact(
  `          if (!parsed || parsed.v60fps !== 'v3.6' || parsed.shadowQuality !== 'off' || parsed.bloomStrength > 0.05) {`,
  `          if (!parsed || !parsed.v60fps || parsed.shadowQuality !== 'off' || parsed.bloomStrength > 0.05) {`,
  'preserve settings across minor version updates'
);

// 7. Wire Play -> Map Selection -> Deploy flow & update startGameFromMenu / openGameMenu / ESC / Enter
replaceExact(
  `      // GAME PAUSE & RESUME MECHANISM
      window.startGameFromMenu = function() {`,
  `      // MENU -> PLAY -> MAP SELECTION -> DEPLOY FLOW
      window.selectedMapId = 'alpha';
      let _mapToastTimer = null;

      window.openMapSelection = function() {
        const mapEl = document.getElementById('map-select-screen');
        if (mapEl) mapEl.classList.add('active');
        updateSettingsUI();
      };

      window.closeMapSelection = function() {
        const mapEl = document.getElementById('map-select-screen');
        if (mapEl) mapEl.classList.remove('active');
      };

      window.handlePlayAction = function() {
        if (window._hasStartedGame) {
          window.startGameFromMenu();
        } else {
          window.openMapSelection();
        }
      };

      window.selectComingSoonMap = function(mapName) {
        const toast = document.getElementById('map-select-toast');
        if (!toast) return;
        toast.textContent = mapName + ' — COMING SOON IN NEXT UPDATE! SELECT MAP 01 (COMBAT ZONE ALPHA) TO DEPLOY.';
        toast.classList.add('visible');
        clearTimeout(_mapToastTimer);
        _mapToastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
      };

      window.deployToMap = function(mapId) {
        window.selectedMapId = mapId || 'alpha';
        const loader = document.getElementById('map-deploy-loader');
        const bar = document.getElementById('deploy-loader-bar');
        window.closeMapSelection();

        if (!loader || !bar) {
          window.startGameFromMenu();
          return;
        }

        bar.style.width = '18%';
        loader.classList.add('active');
        setTimeout(() => { bar.style.width = '68%'; }, 60);
        setTimeout(() => { bar.style.width = '100%'; }, 180);
        setTimeout(() => {
          loader.classList.remove('active');
          bar.style.width = '0%';
          window.startGameFromMenu();
        }, 320);
      };

      // GAME PAUSE & RESUME MECHANISM
      window.startGameFromMenu = function() {`,
  'Add Map Selection controller functions'
);

replaceExact(
  `        const menuEl = document.getElementById('game-home-screen');
        if (menuEl) menuEl.classList.add('menu-hidden');`,
  `        window.closeMapSelection();
        const menuEl = document.getElementById('game-home-screen');
        if (menuEl) menuEl.classList.add('menu-hidden');`,
  'Hide map select on startGameFromMenu'
);

replaceExact(
  `        const canvas = document.querySelector('#webgl');
        if (canvas && !document.pointerLockElement) {
          try { canvas.requestPointerLock(); } catch(e) {}
        }`,
  `        const canvas = document.querySelector('#webgl');
        safeRequestPointerLock(canvas);`,
  'Use safeRequestPointerLock in startGameFromMenu'
);

replaceExact(
  `        const menuEl = document.getElementById('game-home-screen');
        if (menuEl) menuEl.classList.remove('menu-hidden');

        const playBtnTxt = document.querySelector('#btn-deck-play-txt');
        if (playBtnTxt) playBtnTxt.textContent = 'RESUME BATTLE';`,
  `        window.closeMapSelection();
        const menuEl = document.getElementById('game-home-screen');
        if (menuEl) menuEl.classList.remove('menu-hidden');

        const playBtnTxt = document.querySelector('#btn-deck-play-txt');
        const playBtnSub = document.querySelector('#btn-deck-play-sub');
        if (window._hasStartedGame) {
          if (playBtnTxt) playBtnTxt.textContent = 'RESUME BATTLE';
          if (playBtnSub) playBtnSub.textContent = 'RETURN TO COMBAT ZONE ALPHA [ENTER]';
        } else {
          if (playBtnTxt) playBtnTxt.textContent = 'PLAY BATTLEGROUND';
          if (playBtnSub) playBtnSub.textContent = 'SELECT ARENA MAP & DEPLOY TO COMBAT [ENTER]';
        }`,
  'Update openGameMenu button labels for first-visit vs paused'
);

replaceExact(
  `      // ESC key toggles menu / modals
      window.addEventListener('keydown', function(e) {
        if (e.code === 'Escape') {
          const openModal = document.querySelector('.menu-modal-overlay.active');
          if (openModal) {
            openModal.classList.remove('active');
            return;
          }
          if (window.isGameMenuOpen) {
            window.startGameFromMenu();
          } else {
            window.openGameMenu();
          }
        }
        if (window.isGameMenuOpen && (e.code === 'Enter' || e.code === 'Space')) {
          const openModal = document.querySelector('.menu-modal-overlay.active');
          if (!openModal) {
            window.startGameFromMenu();
          }
        }
      });`,
  `      // ESC / ENTER key navigation for menu, map selection, and modals
      window.addEventListener('keydown', function(e) {
        const mapScreen = document.getElementById('map-select-screen');
        const isMapOpen = mapScreen && mapScreen.classList.contains('active');
        if (e.code === 'Escape') {
          const openModal = document.querySelector('.menu-modal-overlay.active');
          if (openModal) {
            openModal.classList.remove('active');
            return;
          }
          if (isMapOpen) {
            window.closeMapSelection();
            return;
          }
          if (window.isGameMenuOpen) {
            if (window._hasStartedGame) window.startGameFromMenu();
          } else {
            window.openGameMenu();
          }
        }
        if (window.isGameMenuOpen && (e.code === 'Enter' || e.code === 'Space')) {
          const openModal = document.querySelector('.menu-modal-overlay.active');
          if (!openModal) {
            e.preventDefault();
            if (isMapOpen) {
              window.deployToMap('alpha');
            } else {
              window.handlePlayAction();
            }
          }
        }
      });`,
  'ESC and Enter handlers with Map Selection'
);

// 8. Sync Map Selection visual style pills in updateSettingsUI()
replaceExact(
  `        if (btnPbr) btnPbr.classList.toggle("active", !isComic);
        if (btnComic) btnComic.classList.toggle("active", isComic);`,
  `        if (btnPbr) btnPbr.classList.toggle("active", !isComic);
        if (btnComic) btnComic.classList.toggle("active", isComic);
        const mapPbr = document.getElementById("map-style-pbr");
        const mapComic = document.getElementById("map-style-comic");
        if (mapPbr) mapPbr.classList.toggle("active", !isComic);
        if (mapComic) mapComic.classList.toggle("active", isComic);`,
  'Sync style pills in Map Selection'
);

// 9. Cache-bust bump to v3.7.0
html = html.replaceAll('/assets/vYUQZzfX.js?v=3.6.0', '/assets/vYUQZzfX.js?v=3.7.0');

fs.writeFileSync('index.html', html, 'utf8');
console.log('ALL MAP SELECTION UPDATES APPLIED CLEANLY TO index.html');
