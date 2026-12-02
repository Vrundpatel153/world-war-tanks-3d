import fs from 'fs';
import { spawn } from 'child_process';

const CDP_PORT = 9348;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_turret_test_' + Date.now();

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function testTurret() {
  console.log('[1] Spawning Chrome for turret analysis on port ' + CDP_PORT + '...');
  const chromeProc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--remote-debugging-port=' + CDP_PORT,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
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
  for (let i = 0; i < 25; i++) {
    await sleep(400);
    try {
      const res = await fetch('http://localhost:' + CDP_PORT + '/json/list');
      const targets = await res.json();
      pageTarget = targets.find(t => t.type === 'page' && t.url.includes('8080')) || targets.find(t => t.type === 'page');
      if (pageTarget) break;
    } catch (e) {}
  }

  if (!pageTarget) {
    console.error('Failed to connect to isolated Chrome');
    chromeProc.kill();
    process.exit(1);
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

  for (let i = 0; i < 30; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: '!!(window._app && window._app.world && window._app.world.mechanism && window._app.world.mechanism.turret)'
    });
    if (r.result?.value) break;
  }
  await sleep(2000);

  // Deploy to battle
  console.log('[2] Deploying to battle...');
  await send('Runtime.evaluate', { expression: 'window.startGameFromMenu();' });
  await sleep(1500);

  // Evaluate turret alignment across 8 camera yaw angles (0, 45, 90, 135, 180, 225, 270, 315)
  console.log('[3] Testing turret aiming across 360-degree camera yaw rotations...');
  const results = await send('Runtime.evaluate', {
    expression: `(function() {
      try {
        const app = window._app;
        const cam = app.camera;
        const mech = app.world.mechanism;
        const robot = app.world.robot;
        const logs = [];

        for (let deg = 0; deg < 360; deg += 45) {
          let rad = (deg * Math.PI) / 180;
          cam._targetOrbitYaw = rad;
          cam._orbitYaw = rad;
          cam.updateAngle(0.016);

          let input = mech.controller ? mech.controller.getInput() : {};
          mech.handlePointerVisual(input, 0.05);

          // Get turret matrix
          mech.turret.updateWorldMatrix(true, false);
          const te = mech.turret.matrixWorld.elements;
          // Local (+1, 0, 0) transformed to world:
          let tx = te[0], ty = te[1], tz = te[2];
          let tlen = Math.hypot(tx, tz) || 1;
          tx /= tlen; tz /= tlen;

          // Camera look direction from camera matrixWorld
          cam.instance.updateWorldMatrix(true, false);
          const ce = cam.instance.matrixWorld.elements;
          // Camera local (0, 0, -1) in world:
          let cx = -ce[8], cy = -ce[9], cz = -ce[10];
          let clen = Math.hypot(cx, cz) || 1;
          cx /= clen; cz /= clen;

          let dot = tx * cx + tz * cz;

          logs.push({
            deg,
            cam: { x: +cx.toFixed(3), z: +cz.toFixed(3) },
            turret: { x: +tx.toFixed(3), z: +tz.toFixed(3) },
            alignmentDot: +dot.toFixed(3),
            turretManualOffset: mech.turretManualOffset || 0
          });
        }
        return logs;
      } catch (err) {
        return { error: err.message, stack: err.stack };
      }
    })()`,
    returnByValue: true
  });

  console.log('Turret Alignment Test Results:');
  console.log(JSON.stringify(results.result.value, null, 2));

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch(e) {}
}

testTurret().catch(e => { console.error('Error:', e); process.exit(1); });
