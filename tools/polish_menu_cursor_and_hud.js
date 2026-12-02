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

// 1. Replace heavy filter='drop-shadow(...)' SVG cursors with ultra-clean, zero-lag native/filter-free hardware cursors
const oldCursorStart = `    body.in-menu-mode,
    body.in-menu-mode *,
    #game-home-screen,
    #game-home-screen *,
    #map-select-screen,
    #map-select-screen *,
    .menu-modal-overlay,
    .menu-modal-overlay * {`;

const oldCursorEnd = `    .menu-modal-overlay select {`;
const idxC1 = html.indexOf(norm(oldCursorStart));
const idxC2 = html.indexOf(norm(oldCursorEnd), idxC1);
if (idxC1 === -1 || idxC2 === -1) {
  console.error('FAILED TO LOCATE CURSOR CSS');
  process.exit(1);
}
const endBlockIdx = html.indexOf('}', idxC2) + 1;

const cleanCursorCss = norm(`    body.in-menu-mode,
    #game-home-screen,
    #map-select-screen,
    .menu-modal-overlay {
      cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpolygon points='2,2 2,19 7,14 11,22 14,20 10,13 17,13' fill='%23c7ff72' stroke='%23080a0f' stroke-width='1.5' stroke-linejoin='round'/%3E%3C/svg%3E") 2 2, default;
    }

    body.in-menu-mode button,
    body.in-menu-mode a,
    body.in-menu-mode input,
    body.in-menu-mode select,
    body.in-menu-mode [role="button"],
    #game-home-screen button,
    #game-home-screen .btn-deck-deploy,
    #game-home-screen .btn-deck-action,
    #map-select-screen button,
    #map-select-screen .map-card--active,
    #map-select-screen .map-card--active *,
    #map-select-screen .map-back-btn,
    #map-select-screen .map-style-pill,
    #map-select-screen .map-deploy-btn,
    .menu-modal-overlay button,
    .menu-modal-overlay .preset-card,
    .menu-modal-overlay .settings-tab-btn,
    .menu-modal-overlay .opt-btn,
    .menu-modal-overlay .menu-modal-close,
    .menu-modal-overlay input,
    .menu-modal-overlay select,
    #btn-return-menu {
      cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpolygon points='2,2 2,19 7,14 11,22 14,20 10,13 17,13' fill='%2300ffaa' stroke='%23080a0f' stroke-width='1.5' stroke-linejoin='round'/%3E%3C/svg%3E") 2 2, pointer !important;
    }

    #map-select-screen .map-card--locked,
    #map-select-screen .map-soon-btn {
      cursor: not-allowed !important;
    }`);

html = html.substring(0, idxC1) + cleanCursorCss + html.substring(endBlockIdx);
console.log('SUCCESS: installed fast zero-filter tactical cursor + hover rules');

// 2. Skip telemetry & FPS DOM loops while in menu mode (saves idle frame CPU in menus)
replaceExact(
  `      function updateHudTelemetry() {
        requestAnimationFrame(updateHudTelemetry);`,
  `      function updateHudTelemetry() {
        requestAnimationFrame(updateHudTelemetry);
        if (window.isGameMenuOpen) return;`,
  'Guard updateHudTelemetry in menu mode'
);

replaceExact(
  `      function runFpsMonitorLoop() {
        requestAnimationFrame(runFpsMonitorLoop);
        _fpsFrameCount++;`,
  `      function runFpsMonitorLoop() {
        requestAnimationFrame(runFpsMonitorLoop);
        if (window.isGameMenuOpen) { _fpsFrameCount = 0; _fpsLastTime = performance.now(); return; }
        _fpsFrameCount++;`,
  'Guard runFpsMonitorLoop in menu mode'
);

// 3. Ensure ensureGameActive runs immediately on startGameFromMenu & remove noisy 500ms interval overhead in menu
replaceExact(
  `      setInterval(ensureGameActive, 500);`,
  `      window.ensureGameActive = ensureGameActive;`,
  'Replace 500ms setInterval with on-demand ensureGameActive'
);

// 4. Call ensureGameActive & reset camera pointer tracker & frame delta on deploy/resume
replaceExact(
  `        // Position camera behind tank in combat view
        const cam = window._app && window._app.world ? window._app.world.camera : null;
        if (cam) {
          cam._targetOrbitPitch = 0.16;
          cam._targetOrbitDistance = 7.0;
        }`,
  `        if (typeof window.ensureGameActive === 'function') window.ensureGameActive();
        if (window._app && window._app.time && typeof window._app.time.resetFrameDelta === 'function') {
          window._app.time.resetFrameDelta();
        }
        // Position camera behind tank in combat view & clear stale pointer delta
        const cam = (window._app && window._app.camera) || (window._app && window._app.world ? window._app.world.camera : null);
        if (cam) {
          cam._lastPointerX = 0;
          cam._lastPointerY = 0;
          cam._targetOrbitPitch = 0.16;
          cam._targetOrbitDistance = 7.0;
        }`,
  'Reset pointer tracker and time delta in startGameFromMenu'
);

// 5. Bump cache buster to v3.8.0
html = html.replaceAll('/assets/vYUQZzfX.js?v=3.7.0', '/assets/vYUQZzfX.js?v=3.8.0');

fs.writeFileSync('index.html', html, 'utf8');
console.log('ALL MENU/CURSOR/HUD POLISHES APPLIED TO index.html');
