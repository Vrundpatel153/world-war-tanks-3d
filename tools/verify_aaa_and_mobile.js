import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const CDP_PORT = 9358;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_aaa_mobile_' + Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function run() {
  console.log('[1/6] Launching isolated Chrome on port ' + CDP_PORT + '...');
  const chromeProc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--remote-debugging-port=' + CDP_PORT,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    '--use-angle=d3d11',
    '--user-data-dir=' + TEMP_PROFILE,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-background-networking',
    '--enable-gpu-rasterization',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    'http://localhost:8080/'
  ], { stdio: 'ignore' });

  let pageTarget = null;
  for (let i = 0; i < 30; i++) {
    await sleep(300);
    try {
      const res = await fetch('http://localhost:' + CDP_PORT + '/json/list');
      const targets = await res.json();
      pageTarget = targets.find(t => t.type === 'page' && t.url.includes('8080')) || targets.find(t => t.type === 'page');
      if (pageTarget) break;
    } catch (e) {}
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  let id = 1;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const curId = id++;
    const handler = (e) => {
      const d = JSON.parse(e.data);
      if (d.id === curId) {
        ws.removeEventListener('message', handler);
        if (d.error) reject(d.error);
        else resolve(d.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id: curId, method, params }));
  });

  const exceptions = [];
  const consoleErrors = [];
  await new Promise(r => ws.onopen = r);
  await send('Runtime.enable');
  ws.addEventListener('message', (e) => {
    const d = JSON.parse(e.data);
    if (d.method === 'Runtime.exceptionThrown') {
      exceptions.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
    } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
      consoleErrors.push(d.params.args.map(a => a.value || a.description).join(' '));
    }
  });

  // =========================================================================
  // PART A: DESKTOP (1440x900) BOOT -> LIVE 3D HANGAR -> MAP SELECT -> GAMEPLAY
  // =========================================================================
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.reload', { ignoreCache: true });

  console.log('[2/6] Verifying clean desktop boot initialization...');
  for (let i = 0; i < 50; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: '!!(window._hasEngineInitialized && window._app?.startup?.isReady && window._app?.world?.robotControl)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }
  await sleep(900);

  const desktopLobbyState = await send('Runtime.evaluate', {
    expression: `({
      engineReady: window._hasEngineInitialized,
      startupReady: !!window._app?.startup?.isReady,
      loaderDismissed: document.getElementById('startup-intro')?.classList.contains('loading-dismissed'),
      playBtnText: document.getElementById('btn-deck-play-txt')?.textContent,
      renderCalls: window._app?.renderer?.info?.render?.calls
    })`,
    returnByValue: true
  });
  console.log('Desktop Lobby State:', desktopLobbyState.result.value);

  // Switch Lobby quick style to Comic Book to preview live 3D tank in Hangar
  await send('Runtime.evaluate', { expression: `document.getElementById('lobby-style-comic').click()` });
  await sleep(400);
  const snapLobby = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/aaa_1_desktop_hangar_lobby.png`, Buffer.from(snapLobby.data, 'base64'));

  // Click PLAY -> Map Selection
  await send('Runtime.evaluate', { expression: `document.querySelector('.btn-game-play').click()` });
  await sleep(350);
  const snapMaps = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/aaa_2_desktop_map_select.png`, Buffer.from(snapMaps.data, 'base64'));

  // Deploy to Map 01
  await send('Runtime.evaluate', { expression: `document.querySelector('.map-deploy-btn').click()` });
  await sleep(900);

  const desktopGameStats = await send('Runtime.evaluate', {
    expression: `new Promise(resolve => {
      const deltas = [];
      let last = performance.now(), frames = 0;
      window._app.world.controller.keyPressed = new Set(['KeyW']);
      function step() {
        frames++;
        const now = performance.now();
        deltas.push(now - last);
        last = now;
        if (frames < 60) requestAnimationFrame(step);
        else {
          deltas.shift();
          window._app.world.controller.keyPressed = new Set();
          const total = deltas.reduce((a,b) => a+b, 0);
          resolve({
            avgFps: Math.round((deltas.length / total) * 1000),
            maxMs: Math.max(...deltas).toFixed(1),
            hasCrosshair: !!document.getElementById('aim-circle'),
            menuHidden: document.getElementById('game-home-screen')?.classList.contains('menu-hidden')
          });
        }
      }
      requestAnimationFrame(step);
    })`,
    awaitPromise: true,
    returnByValue: true
  });
  console.log('Desktop Gameplay Stats:', desktopGameStats.result.value);

  // =========================================================================
  // PART B: MOBILE BROWSER (Portrait 390x844 -> Rotate Gate -> Landscape 844x390)
  // =========================================================================
  console.log('[3/6] Testing Mobile Portrait Rotate Gate (390x844, touch enabled)...');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
    screenOrientation: { type: 'portraitPrimary', angle: 0 }
  });
  await send('Page.reload', { ignoreCache: true });

  for (let i = 0; i < 60; i++) {
    await sleep(400);
    const r = await send('Runtime.evaluate', {
      expression: 'JSON.stringify({ init: !!window._hasEngineInitialized, sReady: !!window._app?.startup?.isReady, prog: window._app?.startup?.currentProgress, lbl: window._app?.startup?.currentLabel })',
      returnByValue: true
    });
    const st = JSON.parse(r.result?.value || '{}');
    if (i % 10 === 0 || (st.init && st.sReady)) console.log('Mobile boot tick', i, st);
    if (st.init && st.sReady) break;
  }
  await sleep(600);

  const portraitState = await send('Runtime.evaluate', {
    expression: `({
      isMobile: window.__mobileProControlsActive,
      rotateGateVisible: document.getElementById('mobile-rotate-gate')?.classList.contains('active'),
      oldPortraitOverlay: document.getElementById('rotate-device-overlay')?.style?.display || 'none'
    })`,
    returnByValue: true
  });
  console.log('Mobile Portrait State:', portraitState.result.value);
  const snapMobilePortrait = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/aaa_3_mobile_portrait_rotate.png`, Buffer.from(snapMobilePortrait.data, 'base64'));

  console.log('[4/6] Rotating Mobile Browser to Landscape (844x390)...');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 390, deviceScaleFactor: 2, mobile: true,
    screenOrientation: { type: 'landscapePrimary', angle: 90 }
  });
  await sleep(600);

  const landscapeMenuState = await send('Runtime.evaluate', {
    expression: `({
      rotateGateVisible: document.getElementById('mobile-rotate-gate')?.classList.contains('active'),
      playBtnText: document.getElementById('btn-deck-play-txt')?.textContent
    })`,
    returnByValue: true
  });
  console.log('Mobile Landscape Lobby State:', landscapeMenuState.result.value);
  const snapMobileLobby = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/aaa_4_mobile_landscape_lobby.png`, Buffer.from(snapMobileLobby.data, 'base64'));

  console.log('[5/6] Deploying on Mobile Landscape & Verifying Pro Touch Controls...');
  await send('Runtime.evaluate', { expression: `document.querySelector('.btn-game-play').click()` });
  await sleep(300);
  await send('Runtime.evaluate', { expression: `document.querySelector('.map-deploy-btn').click()` });
  await sleep(900);

  // Test Touch Stick Driving + Right-Half Touch Camera Look + Fire Button via real CDP Input.dispatchTouchEvent
  const preMob = await send('Runtime.evaluate', {
    expression: `({
      hasBody: !!window._app?.world?.physicsWorld?.robotRigidBody,
      controlsVisible: getComputedStyle(document.getElementById('mobile-controls')).display,
      ammoBefore: parseInt(document.getElementById('tank-ap-count').textContent, 10),
      posBefore: { ...window._app.world.physicsWorld.robotRigidBody.translation() },
      yawBefore: window._app.camera._targetOrbitYaw
    })`,
    returnByValue: true
  });
  const pm = preMob.result.value;

  // 1. Left Thumb Move Stick Touch Drag UP (x=90, y=300 -> y=235)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 90, y: 300, id: 1 }] });
  await sleep(60);
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 90, y: 235, id: 1 }] });

  // 2. Right Thumb Look Drag HORIZONTALLY (x=620, y=160 -> x=500, y=160) simultaneously with move stick held!
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 90, y: 235, id: 1 }, { x: 620, y: 160, id: 2 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 90, y: 235, id: 1 }, { x: 500, y: 160, id: 2 }] });

  // 3. Tap FIRE button (center right ~ 780, 324)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 90, y: 235, id: 1 }, { x: 500, y: 160, id: 2 }, { x: 778, y: 324, id: 3 }] });
  await sleep(450);

  const postMob = await send('Runtime.evaluate', {
    expression: `({
      stickStateWhileHeld: { ...window.__mobileDriveState },
      posAfter: { ...window._app.world.physicsWorld.robotRigidBody.translation() },
      yawAfter: window._app.camera._targetOrbitYaw,
      ammoAfter: parseInt(document.getElementById('tank-ap-count').textContent, 10)
    })`,
    returnByValue: true
  });

  // Capture screenshot with active stick pressed!
  const snapMobileGame = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/aaa_5_mobile_landscape_gameplay.png`, Buffer.from(snapMobileGame.data, 'base64'));

  // Release touches
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  const am = postMob.result.value;
  console.log('Mobile Controls Test Result:', {
    controlsVisible: pm.controlsVisible,
    hasCrosshair: !!(await send('Runtime.evaluate', { expression: '!!document.getElementById("aim-circle")', returnByValue: true })).result.value,
    stickStateWhileHeld: am.stickStateWhileHeld,
    movedMeters: +Math.hypot(am.posAfter.x - pm.posBefore.x, am.posAfter.z - pm.posBefore.z).toFixed(2),
    cameraLookDeltaDeg: +((Math.abs(am.yawAfter - pm.yawBefore) * 180) / Math.PI).toFixed(1),
    ammoFiredCount: pm.ammoBefore - am.ammoAfter
  });

  console.log('[6/6] Checking Errors...');
  const pageErrors = await send('Runtime.evaluate', { expression: 'window.__errors || []', returnByValue: true });
  console.log('Errors:', { pageErrors: pageErrors.result.value, exceptions, consoleErrors });

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
