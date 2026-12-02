import fs from 'fs';

const oldHtml = fs.readFileSync('index.html', 'utf8');

// Extract head meta & modulepreloads up to </style> + fonts + analytics + modulepreloads
const headEndMarker = '<style id="tank-game-hud-style">';
const idxHudStyle = oldHtml.indexOf(headEndMarker);
const idxHeadClose = oldHtml.indexOf('</head>');

if (idxHudStyle === -1 || idxHeadClose === -1) {
  console.error('Could not locate head markers in index.html');
  process.exit(1);
}

// Keep pre-HUD head content (lines 1..435) cleanly
let headPrefix = oldHtml.substring(0, idxHudStyle);
// Ensure __useProMobileHUD is set as early as possible & update cache-buster to v=4.0.0
headPrefix = headPrefix.replace('window.__errors = [];', 'window.__useProMobileHUD = true;\n      window.__errors = [];');
headPrefix = headPrefix.replace(/\/assets\/vYUQZzfX\.js\?v=[0-9.]+/, '/assets/vYUQZzfX.js?v=4.0.0');

// Extract Settings Modal markup (#modal-options) cleanly so zero settings controls are lost
const idxModalOptsStart = oldHtml.indexOf('<div id="modal-options"');
const idxModalOptsEnd = oldHtml.indexOf('<!-- Sector Intel / Map Modal -->');
if (idxModalOptsStart === -1 || idxModalOptsEnd === -1) {
  console.error('Could not locate #modal-options in index.html');
  process.exit(1);
}
let settingsModalHtml = oldHtml.substring(idxModalOptsStart, idxModalOptsEnd)
  .replace('class="btn-home-play" style="padding: 10px 24px; font-size: 16px; width: auto;"', 'class="btn-modal-close-cta"');

// Extract in-game HUD CSS (#tank-hud, #aim-circle, etc.) lines 444-725 cleanly
const idxHudCssEnd = oldHtml.indexOf('/* =========================================================', idxHudStyle);
const inGameHudCss = oldHtml.substring(idxHudStyle, idxHudCssEnd) + '\n  </style>\n';

const newHtml = `${headPrefix}
  <link rel="stylesheet" href="/src/ui/game-ui.css?v=4.0.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800;900&family=Rajdhani:wght@600;700;800&display=swap" rel="stylesheet" />
  ${inGameHudCss}
</head>

<body class="in-menu-mode">
  <!-- Clean Boot & Engine Initialization Screen -->
  <div id="startup-intro" class="startup-intro" data-state="LOADING">
    <div class="ww-boot-shell">
      <div class="ww-boot-emblem" aria-hidden="true">
        <svg width="38" height="38" viewBox="0 0 38 38" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="19" cy="19" r="14" stroke="#fbbf24" stroke-width="2" />
          <line x1="19" y1="2" x2="19" y2="10" stroke="#fbbf24" stroke-width="2" />
          <line x1="19" y1="28" x2="19" y2="36" stroke="#fbbf24" stroke-width="2" />
          <line x1="2" y1="19" x2="10" y2="19" stroke="#fbbf24" stroke-width="2" />
          <line x1="28" y1="19" x2="36" y2="19" stroke="#fbbf24" stroke-width="2" />
          <circle cx="19" cy="19" r="3" fill="#fbbf24" />
        </svg>
      </div>
      <h1 class="ww-boot-title">WORLD WAR <span>TANKS</span></h1>
      <div class="ww-boot-sub">3D ARMORED ARENA</div>
      <div class="ww-boot-progress-wrap">
        <div class="ww-boot-status-row">
          <span id="ww-boot-status-text">INITIALIZING ENGINE...</span>
          <span id="ww-boot-pct" class="ww-boot-pct">8%</span>
        </div>
        <div class="ww-boot-bar-track">
          <div id="ww-boot-bar-fill" class="ww-boot-bar-fill"></div>
        </div>
      </div>
    </div>
  </div>

  <main id="app-root" role="main" aria-label="World War Tanks 3D Game">
    <canvas id="webgl" role="img" tabindex="0" aria-label="World War Tanks 3D Arena"></canvas>
  </main>

  <!-- In-Game Tactical Combat HUD -->
  <div id="tank-hud">
    <div id="fps-mode-badge"
      style="display: none; position: absolute; top: 56px; left: 50%; transform: translateX(-50%); background: rgba(16, 20, 26, 0.88); border: 1px solid #fbbf24; color: #fbbf24; font-size: 11px; font-weight: 800; padding: 4px 14px; border-radius: 4px; letter-spacing: 0.12em; pointer-events: none;">
      ● OPTICAL SCOPE ACTIVE
    </div>

    <div class="tank-top-bar">
      <span class="badge">WW TANKS</span>
      <span>COMBAT ZONE ALPHA</span>
      <span style="color: #34d399;">● LIVE</span>
      <div id="live-fps-badge" style="display: none;">FPS: <span id="live-fps-val">60</span></div>
    </div>

    <div class="tank-status-panel">
      <div class="tank-status-title">
        <span>T-84 TANK</span>
        <span id="tank-armor-txt">ARMOR: 100%</span>
      </div>
      <div class="tank-hp-bar-shell">
        <div id="tank-hp-bar" class="tank-hp-fill"></div>
      </div>
      <div class="tank-telemetry-row">
        <div>
          <div>SPEED</div>
          <div id="tank-speed-val" class="tank-telemetry-value">0 <span style="font-size: 11px;">KM/H</span></div>
        </div>
        <div>
          <div>GEAR</div>
          <div id="tank-gear-val" class="tank-telemetry-value" style="color: #34d399;">NEUT</div>
        </div>
        <div>
          <div>HEADING</div>
          <div id="tank-heading-val" class="tank-telemetry-value">000°</div>
        </div>
      </div>
    </div>

    <div class="tank-weapon-panel">
      <div class="tank-weapon-name">88mm KwK CANNON</div>
      <div id="tank-reload-status" class="tank-status-ready">● LOADED &amp; READY</div>
      <div class="tank-ammo-counts">
        <div>APCR: <strong id="tank-ap-count" style="color: #ffffff;">38</strong></div>
        <div>HE: <strong id="tank-he-count" style="color: #ffffff;">14</strong></div>
      </div>
    </div>

    <div class="tank-controls-bar">
      <span>WASD</span> DRIVE &middot; <span>MOUSE</span> TURRET &amp; LOOK &middot; <span>L-CLICK / SPACE</span> FIRE &middot; <span>R-CLICK</span> SCOPE &middot; <span>SHIFT</span> BOOST &middot; <span>ESC</span> MENU
    </div>
  </div>

  <!-- Pause / Menu Return Button -->
  <button id="btn-return-menu" onclick="window.openGameMenu()">MENU</button>

  <!-- Mobile Portrait Rotate Gate (Hidden automatically in Landscape) -->
  <div id="mobile-rotate-gate" role="alertdialog" aria-modal="true" aria-label="Rotate device to landscape">
    <div class="rotate-phone-anim" aria-hidden="true"></div>
    <h2 class="rotate-gate-title">ROTATE YOUR DEVICE</h2>
    <p class="rotate-gate-desc">Landscape orientation is required for tactical tank driving, 360&deg; turret aiming, and combat HUD controls.</p>
    <button id="btn-lock-landscape" class="rotate-gate-btn" type="button">FULLSCREEN LANDSCAPE</button>
  </div>

  <!-- Pro Mobile Landscape Touch Controls -->
  <div id="mobile-controls" aria-label="Mobile Tank Touch Controls">
    <div id="mob-move-zone">
      <div id="mob-stick-base" class="mob-stick-base">
        <div class="mob-stick-ticks"></div>
        <div id="mob-stick-knob" class="mob-stick-knob"></div>
      </div>
    </div>

    <div id="mob-look-zone" aria-label="Touch drag to look around"></div>

    <div class="mob-actions-cluster">
      <button id="mob-btn-scope" class="mob-btn mob-btn--scope" type="button" aria-label="Toggle Optical Zoom">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="7" />
          <line x1="12" y1="2" x2="12" y2="7" />
          <line x1="12" y1="17" x2="12" y2="22" />
          <line x1="2" y1="12" x2="7" y2="12" />
          <line x1="17" y1="12" x2="22" y2="12" />
        </svg>
        <span>ZOOM</span>
      </button>

      <button id="mob-btn-boost" class="mob-btn mob-btn--boost" type="button" aria-label="Turbo Boost">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <polygon points="13,2 4,14 11,14 10,22 20,10 13,10" />
        </svg>
        <span>BOOST</span>
      </button>

      <button id="mob-btn-fire" class="mob-btn mob-btn--fire" type="button" aria-label="Fire Cannon">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="2.5" fill="currentColor" />
          <line x1="12" y1="1" x2="12" y2="5" />
          <line x1="12" y1="19" x2="12" y2="23" />
          <line x1="1" y1="12" x2="5" y2="12" />
          <line x1="19" y1="12" x2="23" y2="12" />
        </svg>
        <span>FIRE</span>
      </button>
    </div>
  </div>

  <!-- Live 3D Hangar Lobby Menu -->
  <div id="game-home-screen">
    <div class="lobby-header">
      <div class="lobby-brand">
        <h1 class="lobby-title">WORLD WAR <span>TANKS</span></h1>
        <div class="lobby-subtitle">
          <span class="lobby-subtitle-dot"></span>
          <span id="deck-simulation-status">READY</span>
          <span>&middot;</span>
          <span>COMBAT ZONE ALPHA</span>
        </div>
      </div>

      <div class="lobby-top-actions">
        <button id="lobby-audio-btn" class="lobby-icon-btn" onclick="window.toggleMenuAudio()">SFX: ON</button>
        <button class="lobby-icon-btn" onclick="window.toggleFullscreen()">FULLSCREEN</button>
      </div>
    </div>

    <div class="lobby-main">
      <div class="lobby-nav-rail">
        <button class="btn-game-play" onclick="window.handlePlayAction()">
          <div class="btn-game-play__left">
            <span id="btn-deck-play-txt" class="btn-game-play__title">PLAY</span>
            <span id="btn-deck-play-sub" class="btn-game-play__sub">SELECT ARENA &amp; DEPLOY</span>
          </div>
          <span class="btn-game-play__arrow">&rsaquo;</span>
        </button>

        <button class="btn-game-secondary" onclick="window.openMapSelection()">
          <span>BATTLEFIELDS</span>
          <span>&rsaquo;</span>
        </button>

        <button class="btn-game-secondary" onclick="window.openMenuModal('modal-options')">
          <span>SETTINGS</span>
          <span>&rsaquo;</span>
        </button>

        <button class="btn-game-secondary" onclick="window.openMenuModal('modal-controls')">
          <span>CONTROLS</span>
          <span>&rsaquo;</span>
        </button>
      </div>

      <div class="lobby-hangar-pill">
        <div class="lobby-vehicle-tag">
          <div class="lobby-vehicle-tag__name">T-84 BATTLE TANK</div>
          <div class="lobby-vehicle-tag__spec">88MM KwK &middot; 360&deg; TURRET</div>
        </div>
        <div class="lobby-style-toggle" aria-label="Art Style Quick Switch">
          <button id="lobby-style-pbr" class="lobby-style-btn active" onclick="window.setVisualStyle('realistic')">REALISTIC HD</button>
          <button id="lobby-style-comic" class="lobby-style-btn" onclick="window.setVisualStyle('comic')">COMIC STYLE</button>
        </div>
      </div>
    </div>

    <div class="lobby-footer">
      <div><strong>WASD</strong> DRIVE &middot; <strong>MOUSE</strong> TURRET LOOK &middot; <strong>CLICK / SPACE</strong> FIRE &middot; <strong>R-CLICK</strong> SCOPE</div>
      <div>MAP 01 READY // MULTI-PVP OPTIMIZED</div>
    </div>
  </div>

  <!-- Map Selection Screen -->
  <div id="map-select-screen" aria-label="Battlefield Map Selection">
    <div class="map-select-header">
      <div class="map-header-left">
        <button class="map-back-btn" onclick="window.closeMapSelection()">&larr; BACK</button>
        <span class="map-header-title">SELECT BATTLEFIELD</span>
      </div>
      <div class="map-style-switch">
        <span class="map-style-label">STYLE:</span>
        <button id="map-style-pbr" class="map-style-pill active" onclick="window.setVisualStyle('realistic')">REALISTIC HD</button>
        <button id="map-style-comic" class="map-style-pill" onclick="window.setVisualStyle('comic')">COMIC STYLE</button>
      </div>
    </div>

    <div class="map-select-body">
      <div class="map-title-block">
        <h2>CHOOSE <span>ARENA</span></h2>
      </div>

      <div class="map-cards-grid">
        <div class="map-card map-card--active" role="button" tabindex="0" onclick="window.deployToMap('alpha')">
          <div class="map-preview">
            <svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
              <rect width="320" height="160" fill="#141b24" />
              <path d="M0 92 L320 92" stroke="#28313e" stroke-width="26" />
              <path d="M160 0 L160 160" stroke="#28313e" stroke-width="22" />
              <path d="M0 92 L320 92" stroke="#f59e0b" stroke-width="2" stroke-dasharray="10 8" />
              <path d="M160 0 L160 160" stroke="#f59e0b" stroke-width="2" stroke-dasharray="10 8" />
              <rect x="40" y="24" width="54" height="36" rx="3" fill="#2d4a6e" stroke="#fbbf24" stroke-width="1.5" />
              <circle cx="242" cy="46" r="21" fill="#374863" stroke="#34d399" stroke-width="1.5" />
              <rect x="215" y="114" width="66" height="24" rx="2" fill="#92400e" stroke="#fcd34d" stroke-width="1" />
              <circle cx="160" cy="92" r="7" fill="#fbbf24" />
            </svg>
            <span class="map-badge map-badge--live">● LIVE MAP 01</span>
          </div>
          <div class="map-card-content">
            <div class="map-card-name">COMBAT ZONE ALPHA</div>
            <div class="map-card-sub">Industrial compound, highway crossroads, fuel silos &amp; open tank flanking lanes.</div>
            <div class="map-tags-row">
              <span class="map-tag">4 KM²</span>
              <span class="map-tag">PVP READY</span>
            </div>
            <button class="map-deploy-btn" onclick="event.stopPropagation(); window.deployToMap('alpha')">DEPLOY</button>
          </div>
        </div>

        <div class="map-card map-card--locked" onclick="window.selectComingSoonMap('FROSTLINE CITADEL')">
          <div class="map-preview">
            <svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
              <rect width="320" height="160" fill="#111b2b" />
              <polygon points="40,120 95,45 145,120" fill="#2b4560" />
              <polygon points="180,120 245,35 305,120" fill="#243b55" />
              <path d="M20 140 L300 40" stroke="#7dd3fc" stroke-width="4" opacity="0.4" />
            </svg>
            <span class="map-badge map-badge--soon">COMING SOON</span>
            <div class="map-lock-veil"><div class="map-lock-stamp">MAP 02</div></div>
          </div>
          <div class="map-card-content">
            <div class="map-card-name">FROSTLINE CITADEL</div>
            <div class="map-card-sub">Alpine fortress, frozen canal bridges &amp; armored bunker chokepoints.</div>
            <div class="map-tags-row"><span class="map-tag">WINTER</span><span class="map-tag">5V5 PVP</span></div>
            <button class="map-soon-btn" type="button">COMING SOON</button>
          </div>
        </div>

        <div class="map-card map-card--locked" onclick="window.selectComingSoonMap('SCORCHED CANYON')">
          <div class="map-preview">
            <svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
              <rect width="320" height="160" fill="#211610" />
              <path d="M0 105 L95 62 L175 95 L255 55 L320 95 L320 160 L0 160 Z" fill="#5c341d" />
              <circle cx="245" cy="40" r="18" fill="#f59e0b" opacity="0.45" />
            </svg>
            <span class="map-badge map-badge--soon">COMING SOON</span>
            <div class="map-lock-veil"><div class="map-lock-stamp">MAP 03</div></div>
          </div>
          <div class="map-card-content">
            <div class="map-card-name">SCORCHED CANYON</div>
            <div class="map-card-sub">Desert gorge, oil derricks &amp; long-range ridge tank duels.</div>
            <div class="map-tags-row"><span class="map-tag">DESERT</span><span class="map-tag">SNIPER</span></div>
            <button class="map-soon-btn" type="button">COMING SOON</button>
          </div>
        </div>

        <div class="map-card map-card--locked" onclick="window.selectComingSoonMap('NEON HARBOR DOCKS')">
          <div class="map-preview">
            <svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
              <rect width="320" height="160" fill="#0d1724" />
              <rect x="28" y="64" width="60" height="44" fill="#1e3a5f" stroke="#38bdf8" stroke-width="1" />
              <rect x="112" y="50" width="70" height="58" fill="#164e63" stroke="#22d3ee" stroke-width="1" />
              <rect x="210" y="72" width="76" height="36" fill="#312e81" stroke="#818cf8" stroke-width="1" />
            </svg>
            <span class="map-badge map-badge--soon">COMING SOON</span>
            <div class="map-lock-veil"><div class="map-lock-stamp">MAP 04</div></div>
          </div>
          <div class="map-card-content">
            <div class="map-card-name">NEON HARBOR DOCKS</div>
            <div class="map-card-sub">Shipping container maze, gantry cranes &amp; tight urban crossfire.</div>
            <div class="map-tags-row"><span class="map-tag">HARBOR</span><span class="map-tag">CQC</span></div>
            <button class="map-soon-btn" type="button">COMING SOON</button>
          </div>
        </div>
      </div>

      <div id="map-select-toast"></div>
    </div>
    <div></div>
  </div>

  ${settingsModalHtml}

  <script src="/src/ui/mobile-controls.js?v=4.0.0"></script>
  <script src="/src/ui/game-ui.js?v=4.0.0"></script>
</body>

</html>
`;

fs.writeFileSync('index.html', newHtml, 'utf8');
console.log('Clean modular index.html written! Lines:', newHtml.split('\n').length);
