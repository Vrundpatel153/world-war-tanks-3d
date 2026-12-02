import fs from 'fs';
import { spawn } from 'child_process';

const CDP_PORT = 9349;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_turret_verify_' + Date.now();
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
      expression: '!!(window._app && window._app.world && window._app.world.robotControl && window._app.world.robotControl.turret)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }

  await send('Runtime.evaluate', { expression: 'window.startGameFromMenu();' });
  await sleep(1000);

  const res = await send('Runtime.evaluate', {
    expression: `(function() {
      try {
        const app = window._app;
        const cam = app.camera;
        const rc = app.world.robotControl;
        if (!cam || !rc) return { hasCam: !!cam, hasRc: !!rc, worldKeys: Object.keys(app.world || {}) };
        const logs = [];
        for (let deg = 0; deg < 360; deg += 45) {
          let rad = (deg * Math.PI) / 180;
          cam._targetOrbitYaw = rad;
          cam._orbitYaw = rad;
          if (typeof cam.handleUpdate === 'function') cam.handleUpdate();
          else if (typeof cam.update === 'function') cam.update(0.016);
          cam.instance.updateMatrixWorld(true);

          rc.handlePointerVisual({ mouse: { x: 0, y: 0 } }, 0.2);
          rc.turret.updateWorldMatrix(true, false);
          const te = rc.turret.matrixWorld.elements;
          let tx = te[0], tz = te[2];
          let tlen = Math.hypot(tx, tz) || 1;
          tx /= tlen; tz /= tlen;

          const ce = cam.instance.matrixWorld.elements;
          let cx = -ce[8], cz = -ce[10];
          let clen = Math.hypot(cx, cz) || 1;
          cx /= clen; cz /= clen;

          logs.push({
            deg,
            alignmentDot: +(tx * cx + tz * cz).toFixed(3),
            cam: [+cx.toFixed(2), +cz.toFixed(2)],
            turret: [+tx.toFixed(2), +tz.toFixed(2)]
          });
        }
        return { logs, turretYawCam: rc.turret ? rc.turret.rotation.y : null };
      } catch (e) {
        return { error: e.message, stack: e.stack };
      }
    })()`,
    returnByValue: true
  });

  console.log('Turret 360 alignment:', JSON.stringify(res.result?.value || res, null, 2));
  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
