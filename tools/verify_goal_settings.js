import fs from 'fs';
import { spawn } from 'child_process';

const CDP_PORT = 9351;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_goal_settings_' + Date.now();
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

  await new Promise(r => ws.onopen = r);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.reload', { ignoreCache: true });

  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: '!!(window._hasEngineInitialized && window._app && window._app.world)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }
  await sleep(500);

  // Open Settings Modal from Main Menu
  const step1 = await send('Runtime.evaluate', {
    expression: `(function() {
      window.openMenuModal('modal-options');
      const modalActive = document.getElementById('modal-options').classList.contains('active');
      document.getElementById('btn-style-comic').click();
      return {
        modalActive,
        styleValText: document.getElementById('txt-style-val').textContent,
        btnComicActive: document.getElementById('btn-style-comic').classList.contains('active'),
        btnPbrActive: document.getElementById('btn-style-pbr').classList.contains('active'),
        hatchingEnabled: !!window._app.world.environmentController?.lightingManager?.hatchingEnabled,
        savedStorage: JSON.parse(localStorage.getItem('world_war_tanks_settings_v2')).shadingStyle
      };
    })()`,
    returnByValue: true
  });
  console.log('Settings -> Comic click:', step1.result.value);

  // Reload and verify Comic Book setting persisted on startup
  await send('Page.reload', { ignoreCache: false });
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: '!!(window._hasEngineInitialized && window._app && window._app.world)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }
  await sleep(500);

  const step2 = await send('Runtime.evaluate', {
    expression: `({
      persistedStyle: window._gameSettings.shadingStyle,
      persistedHatching: !!window._app.world.environmentController?.lightingManager?.hatchingEnabled,
      btnComicActive: document.getElementById('btn-style-comic').classList.contains('active'),
      mapComicActive: document.getElementById('map-style-comic').classList.contains('active'),
      errors: window.__errors || []
    })`,
    returnByValue: true
  });
  console.log('After reload persistence check:', step2.result.value);

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
