import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const CDP_PORT = 9347;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_diag_' + Date.now();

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
  await send('Runtime.enable');
  await send('Log.enable');
  ws.addEventListener('message', (e) => {
    const d = JSON.parse(e.data);
    if (d.method === 'Runtime.exceptionThrown') {
      console.error('[PAGE EXCEPTION]', JSON.stringify(d.params.exceptionDetails));
    } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
      console.error('[CONSOLE ERROR]', d.params.args.map(a => a.value || a.description).join(' '));
    }
  });

  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.reload', { ignoreCache: true });

  for (let i = 0; i < 40; i++) {
    await sleep(400);
    const r = await send('Runtime.evaluate', {
      expression: `JSON.stringify({
        hasApp: !!window._app,
        startupReady: !!(window._app && window._app.startup && window._app.startup.isReady),
        hasWorld: !!(window._app && window._app.world),
        hasRobot: !!(window._app && window._app.world && window._app.world.robot),
        hasMech: !!(window._app && window._app.world && window._app.world.mechanism),
        hasTurret: !!(window._app && window._app.world && window._app.world.mechanism && window._app.world.mechanism.turret),
        renderCalls: window._app && window._app.renderer ? window._app.renderer.info.render.calls : -1,
        errors: window.__errors || []
      })`,
      returnByValue: true
    });
    const st = JSON.parse(r.result.value);
    if (i % 5 === 0 || (st.hasWorld && st.hasTurret)) {
      console.log('Tick', i, st);
    }
    if (st.startupReady && st.hasTurret && st.renderCalls > 0) break;
  }

  // Test deploying and running realistic + comic benchmark
  await send('Runtime.evaluate', { expression: 'window.startGameFromMenu();' });
  await sleep(1500);

  for (const style of ['realistic', 'comic']) {
    await send('Runtime.evaluate', { expression: `window.setVisualStyle("${style}");` });
    await sleep(500);
    const res = await send('Runtime.evaluate', {
      expression: `new Promise(resolve => {
        try {
          const deltas = [];
          let lastTime = performance.now();
          let frames = 0;
          if (window._app && window._app.world && window._app.world.controller) {
            window._app.world.controller.keyPressed = new Set("${style}" === 'comic' ? ['KeyW', 'KeyA'] : ['KeyW']);
          }
          function step() {
            frames++;
            const now = performance.now();
            deltas.push(now - lastTime);
            lastTime = now;
            if (frames < 90) {
              requestAnimationFrame(step);
            } else {
              deltas.shift();
              const totalMs = deltas.reduce((a, b) => a + b, 0);
              const avgFps = Math.round((deltas.length / totalMs) * 1000);
              const maxDelta = Math.max(...deltas);
              deltas.sort((a, b) => a - b);
              const p99Delta = deltas[Math.floor(deltas.length * 0.99)];
              const onePercentLow = Math.round(1000 / p99Delta);
              const hudFps = document.getElementById('live-fps-val')?.textContent || 'none';
              const app = window._app;
              const mech = app?.world?.mechanism;
              const cam = app?.camera;
              let alignmentDot = null;
              if (mech?.turret && cam?.instance) {
                mech.turret.updateWorldMatrix(true, false);
                const te = mech.turret.matrixWorld.elements;
                let tx = te[0], tz = te[2], tlen = Math.hypot(tx, tz) || 1;
                tx /= tlen; tz /= tlen;
                cam.instance.updateWorldMatrix(true, false);
                const ce = cam.instance.matrixWorld.elements;
                let cx = -ce[8], cz = -ce[10], clen = Math.hypot(cx, cz) || 1;
                cx /= clen; cz /= clen;
                alignmentDot = +(tx * cx + tz * cz).toFixed(3);
              }
              resolve({
                style: "${style}",
                avgFps, onePercentLow, maxFrameTimeMs: maxDelta.toFixed(1), hudFps,
                alignmentDot,
                hatchingEnabled: !!(app?.world?.environmentController?.lightingManager?.hatchingEnabled)
              });
            }
          }
          requestAnimationFrame(step);
        } catch (err) {
          resolve({ error: err.message, stack: err.stack });
        }
      })`,
      awaitPromise: true,
      returnByValue: true
    });
    console.log('Benchmark:', res.result.value);
    const snap = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${ARTIFACT_DIR}/verified_style_${style}_hd.png`, Buffer.from(snap.data, 'base64'));
  }

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
