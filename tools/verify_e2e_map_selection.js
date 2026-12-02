import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const CDP_PORT = 9344;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_e2e_maps_' + Date.now();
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

  console.log('[2/6] Waiting for loader -> Main Menu transition...');
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: '!!(window._hasEngineInitialized && window._app && window._app.world && window._app.world.robotControl)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }
  await sleep(700);

  const menuSnap = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/e2e_1_main_menu.png`, Buffer.from(menuSnap.data, 'base64'));

  console.log('[3/6] Clicking PLAY BATTLEGROUND -> Map Selection Screen...');
  await send('Runtime.evaluate', {
    expression: `document.querySelector('.btn-deck-deploy').click()`
  });
  await sleep(400);

  // Click a coming-soon map to verify toast feedback
  await send('Runtime.evaluate', {
    expression: `document.querySelector('.map-card--locked').click()`
  });
  await sleep(250);

  const mapState = await send('Runtime.evaluate', {
    expression: `({
      mapScreenActive: document.getElementById('map-select-screen').classList.contains('active'),
      toastText: document.getElementById('map-select-toast').textContent,
      playBtnText: document.getElementById('btn-deck-play-txt').textContent
    })`,
    returnByValue: true
  });
  console.log('Map Selection State:', mapState.result.value);

  const mapSnap = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/e2e_2_map_selection.png`, Buffer.from(mapSnap.data, 'base64'));

  console.log('[4/6] Deploying to MAP 01 (COMBAT ZONE ALPHA) in Comic Book HD...');
  await send('Runtime.evaluate', {
    expression: `document.getElementById('map-style-comic').click(); document.querySelector('.map-deploy-btn').click();`
  });
  await sleep(1200);

  console.log('[5/6] Driving with WASD + testing FPS in Comic Book HD...');
  const comicRun = await send('Runtime.evaluate', {
    expression: `new Promise(resolve => {
      const app = window._app;
      const body = app.world.physicsWorld.robotRigidBody;
      const startPos = body.translation();
      app.world.controller.keyPressed = new Set(['KeyW']);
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
          const total = deltas.reduce((a,b) => a+b, 0);
          const avgFps = Math.round((deltas.length / total) * 1000);
          const endPos = body.translation();
          const movedMeters = Math.hypot(endPos.x - startPos.x, endPos.z - startPos.z);
          app.world.controller.keyPressed = new Set();
          resolve({
            avgFps,
            maxFrameMs: Math.max(...deltas).toFixed(1),
            movedMeters: +movedMeters.toFixed(2),
            isMenuOpen: window.isGameMenuOpen,
            hudSpeed: document.getElementById('tank-speed-val')?.textContent.trim(),
            hatchingEnabled: !!app.world.environmentController?.lightingManager?.hatchingEnabled
          });
        }
      }
      requestAnimationFrame(step);
    })`,
    awaitPromise: true,
    returnByValue: true
  });
  console.log('Comic Gameplay Result:', comicRun.result.value);

  const comicSnap = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/e2e_3_map1_comic_hd.png`, Buffer.from(comicSnap.data, 'base64'));

  console.log('[6/6] Switching to Realistic HD and measuring FPS...');
  await send('Runtime.evaluate', { expression: `window.setVisualStyle('realistic');` });
  await sleep(300);
  const pbrRun = await send('Runtime.evaluate', {
    expression: `new Promise(resolve => {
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
  console.log('Realistic Gameplay Result:', pbrRun.result.value);

  const pbrSnap = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/e2e_4_map1_realistic_hd.png`, Buffer.from(pbrSnap.data, 'base64'));

  const pageErrors = await send('Runtime.evaluate', { expression: 'window.__errors || []', returnByValue: true });
  console.log('Page __errors:', pageErrors.result.value);
  console.log('CDP Exceptions:', exceptions);

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
