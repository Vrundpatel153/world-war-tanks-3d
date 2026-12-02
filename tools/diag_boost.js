import fs from 'fs';
import { spawn } from 'child_process';

const CDP_PORT = 9359;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_boost_diag_' + Date.now();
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.reload', { ignoreCache: true });

  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: '!!(window._hasEngineInitialized && window._app?.world?.boostEngine)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }

  await send('Runtime.evaluate', { expression: 'window.startGameFromMenu();' });
  await sleep(500);

  // Press W + ShiftLeft via real Input.dispatchKeyEvent
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ShiftLeft', key: 'Shift', modifiers: 8 });
  await sleep(500);

  const diag = await send('Runtime.evaluate', {
    expression: `({
      input: window._app.world.controller.getInput(),
      keyPressed: [...window._app.world.controller.keyPressed],
      hasEngineBone: !!window._app.world.boostEngine.engineBone,
      boneName: window._app.world.boostEngine.engineBone?.name,
      targetIntensity: window._app.world.boostEngine.targetIntensity,
      intensity: window._app.world.boostEngine.intensity,
      isActive: window._app.world.boostEngine.isActive,
      meshVisible: window._app.world.boostEngine.mesh?.visible,
      meshPos: window._app.world.boostEngine.mesh?.position,
      meshScale: window._app.world.boostEngine.mesh?.scale,
      curSpeed: window._app.world.robot.currentSpeed,
      baseSpeed: window._app.world.robot.speed,
      boostMult: window._app.world.robot.boostSpeed,
      hudGear: document.getElementById('tank-gear-val')?.textContent,
      hudSpeed: document.getElementById('tank-speed-val')?.textContent
    })`,
    returnByValue: true
  });
  console.log('PC Boost Diagnostic:', JSON.stringify(diag.result.value, null, 2));

  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift' });

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
