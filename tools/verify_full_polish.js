import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const CDP_PORT = 9355;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_full_polish_' + Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function run() {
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
  await new Promise(r => ws.onopen = r);
  await send('Runtime.enable');
  ws.addEventListener('message', (e) => {
    const d = JSON.parse(e.data);
    if (d.method === 'Runtime.exceptionThrown') {
      exceptions.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
    }
  });

  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.reload', { ignoreCache: true });

  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: '!!(window._hasEngineInitialized && window._app && window._app.world && window._app.world.robotControl)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }
  await sleep(600);

  // 1. Check Menu Render Pause, Cursor Hover styles, and Menu Mouse-Guard
  const menuCheckBefore = await send('Runtime.evaluate', {
    expression: `({
      yaw: window._app.camera._targetOrbitYaw,
      deployCursor: getComputedStyle(document.querySelector('.btn-deck-deploy')).cursor,
      actionCursor: getComputedStyle(document.querySelector('.btn-deck-action')).cursor,
      homeCursor: getComputedStyle(document.getElementById('game-home-screen')).cursor,
      hasDropShadowFilter: getComputedStyle(document.querySelector('.btn-deck-deploy')).cursor.includes('drop-shadow'),
      isRenderPausedInMenu: window._app.isRenderPaused || (window.isGameMenuOpen && window._app._hasRenderedOnce)
    })`,
    returnByValue: true
  });

  // Move mouse across menu to verify camera doesn't spin while menu is open & hover works
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 200 });
  await sleep(100);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 400 });
  await sleep(400);

  const menuCheckAfter = await send('Runtime.evaluate', {
    expression: `({
      yawAfterMouse: window._app.camera._targetOrbitYaw,
      menuFps: document.getElementById('live-fps-val')?.textContent
    })`,
    returnByValue: true
  });
  console.log('Menu Check:', { ...menuCheckBefore.result.value, ...menuCheckAfter.result.value });

  // 2. Open Map Selection & inspect cursors
  await send('Runtime.evaluate', { expression: `document.querySelector('.btn-deck-deploy').click()` });
  await sleep(350);
  const mapCursorCheck = await send('Runtime.evaluate', {
    expression: `({
      mapActive: document.getElementById('map-select-screen').classList.contains('active'),
      activeCardCursor: getComputedStyle(document.querySelector('.map-card--active')).cursor,
      lockedCardCursor: getComputedStyle(document.querySelector('.map-card--locked')).cursor
    })`,
    returnByValue: true
  });
  console.log('Map Select Check:', mapCursorCheck.result.value);

  // 3. Switch to Comic Book (Cartoon) and Deploy Map 01
  await send('Runtime.evaluate', {
    expression: `document.getElementById('map-style-comic').click(); document.querySelector('.map-deploy-btn').click();`
  });
  await sleep(1000);

  // 4. Test calibrated Mouse Look Sensitivity (5 steps of 40px = 200px smooth sweep -> ~25 deg)
  const yawStart = (await send('Runtime.evaluate', { expression: 'window._app.camera._targetOrbitYaw', returnByValue: true })).result.value;
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 500, y: 450 });
  await sleep(30);
  for (let x = 540; x <= 700; x += 40) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 450 });
    await sleep(30);
  }
  await sleep(250);
  const yawEnd = (await send('Runtime.evaluate', { expression: 'window._app.camera._targetOrbitYaw', returnByValue: true })).result.value;
  const yawDeltaDeg = +((Math.abs(yawEnd - yawStart) * 180) / Math.PI).toFixed(1);
  console.log('Mouse 200px look delta (deg):', yawDeltaDeg, '(Expected ~20-30 deg smooth, previously ~78 deg)');

  // 5. Measure 75 frames in Comic Book HD while driving forward
  const comicFps = await send('Runtime.evaluate', {
    expression: `new Promise(resolve => {
      window._app.world.controller.keyPressed = new Set(['KeyW']);
      const deltas = [];
      let last = performance.now(), frames = 0;
      function step() {
        frames++;
        const now = performance.now();
        deltas.push(now - last);
        last = now;
        if (frames < 75) requestAnimationFrame(step);
        else {
          deltas.shift();
          window._app.world.controller.keyPressed = new Set();
          const total = deltas.reduce((a,b) => a+b, 0);
          resolve({
            avgFps: Math.round((deltas.length / total) * 1000),
            maxFrameMs: Math.max(...deltas).toFixed(1),
            hatchingEnabled: !!window._app.world.environmentController?.lightingManager?.hatchingEnabled
          });
        }
      }
      requestAnimationFrame(step);
    })`,
    awaitPromise: true,
    returnByValue: true
  });
  console.log('Comic Book HD FPS:', comicFps.result.value);

  const snap = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/verified_final_cartoon_pvp.png`, Buffer.from(snap.data, 'base64'));

  const pageErrors = await send('Runtime.evaluate', { expression: 'window.__errors || []', returnByValue: true });
  console.log('Errors:', { pageErrors: pageErrors.result.value, exceptions });

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
