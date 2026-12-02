import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const CDP_PORT = 9345;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_verify_both_styles_' + Date.now();

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function runVerification() {
  console.log('[1/5] Launching isolated Chrome on port ' + CDP_PORT + '...');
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  console.log('[2/5] Waiting for Three.js engine and battlefield assets to load...');
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: 'typeof isEngineFullyReady === "function" && isEngineFullyReady()'
    });
    if (r.result?.value) {
      console.log('Engine is fully ready!');
      break;
    }
  }
  await sleep(1500);

  // Deploy to battle
  console.log('[3/5] Deploying tank into active battlefield...');
  await send('Runtime.evaluate', { expression: 'window.startGameFromMenu();' });
  await sleep(2000);

  // BENCHMARK 1: Realistic HD Mode
  console.log('[4/5] Testing REALISTIC HD (SMOOTH PBR) Style...');
  await send('Runtime.evaluate', { expression: 'window.setVisualStyle("realistic");' });
  await sleep(500);

  const realisticMetrics = await send('Runtime.evaluate', {
    expression: `new Promise(resolve => {
      const deltas = [];
      let lastTime = performance.now();
      let frames = 0;

      // Simulate driving forward
      if (window._app && window._app.world && window._app.world.controller) {
        window._app.world.controller.keyPressed = new Set(['KeyW']);
      }

      function step() {
        frames++;
        const now = performance.now();
        deltas.push(now - lastTime);
        lastTime = now;

        if (frames < 90) {
          requestAnimationFrame(step);
        } else {
          deltas.shift(); // discard first warmup frame
          const totalMs = deltas.reduce((a, b) => a + b, 0);
          const avgFps = Math.round((deltas.length / totalMs) * 1000);
          const maxDelta = Math.max(...deltas);
          const minDelta = Math.min(...deltas);
          deltas.sort((a, b) => a - b);
          const p99Delta = deltas[Math.floor(deltas.length * 0.99)];
          const onePercentLow = Math.round(1000 / p99Delta);
          const hudFps = document.getElementById('live-fps-val')?.textContent || 'none';

          // Measure turret forward alignment
          const app = window._app;
          const mech = app.world.mechanism;
          const cam = app.camera;

          mech.turret.updateWorldMatrix(true, false);
          const te = mech.turret.matrixWorld.elements;
          let tx = te[0], tz = te[2];
          let tlen = Math.hypot(tx, tz) || 1;
          tx /= tlen; tz /= tlen;

          cam.instance.updateWorldMatrix(true, false);
          const ce = cam.instance.matrixWorld.elements;
          let cx = -ce[8], cz = -ce[10];
          let clen = Math.hypot(cx, cz) || 1;
          cx /= clen; cz /= clen;

          let alignmentDot = tx * cx + tz * cz;

          resolve({
            style: 'Realistic HD (Smooth PBR)',
            avgFps,
            onePercentLow,
            maxFrameTimeMs: maxDelta.toFixed(1),
            hudFps,
            turretAlignmentDot: alignmentDot.toFixed(3)
          });
        }
      }
      requestAnimationFrame(step);
    })`,
    awaitPromise: true,
    returnByValue: true
  });

  console.log('Realistic HD Metrics:', JSON.stringify(realisticMetrics.result.value, null, 2));

  // Screenshot Realistic HD
  const snap1 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(ARTIFACT_DIR + '/verified_style_realistic_hd.png', Buffer.from(snap1.data, 'base64'));
  console.log('Saved verified_style_realistic_hd.png');

  // BENCHMARK 2: Comic Book HD Mode
  console.log('\n[5/5] Testing COMIC BOOK HD (MANGA NOIR) Style...');
  await send('Runtime.evaluate', { expression: 'window.setVisualStyle("comic");' });
  await sleep(500);

  const comicMetrics = await send('Runtime.evaluate', {
    expression: `new Promise(resolve => {
      const deltas = [];
      let lastTime = performance.now();
      let frames = 0;

      // Simulate driving and turning
      if (window._app && window._app.world && window._app.world.controller) {
        window._app.world.controller.keyPressed = new Set(['KeyW', 'KeyA']);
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
          const mech = app.world.mechanism;
          const cam = app.camera;

          mech.turret.updateWorldMatrix(true, false);
          const te = mech.turret.matrixWorld.elements;
          let tx = te[0], tz = te[2];
          let tlen = Math.hypot(tx, tz) || 1;
          tx /= tlen; tz /= tlen;

          cam.instance.updateWorldMatrix(true, false);
          const ce = cam.instance.matrixWorld.elements;
          let cx = -ce[8], cz = -ce[10];
          let clen = Math.hypot(cx, cz) || 1;
          cx /= clen; cz /= clen;

          let alignmentDot = tx * cx + tz * cz;

          resolve({
            style: 'Comic Book HD (Manga Noir)',
            avgFps,
            onePercentLow,
            maxFrameTimeMs: maxDelta.toFixed(1),
            hudFps,
            turretAlignmentDot: alignmentDot.toFixed(3)
          });
        }
      }
      requestAnimationFrame(step);
    })`,
    awaitPromise: true,
    returnByValue: true
  });

  console.log('Comic Book HD Metrics:', JSON.stringify(comicMetrics.result.value, null, 2));

  // Screenshot Comic Book HD
  const snap2 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(ARTIFACT_DIR + '/verified_style_comic_hd.png', Buffer.from(snap2.data, 'base64'));
  console.log('Saved verified_style_comic_hd.png');

  // Stop driving
  await send('Runtime.evaluate', {
    expression: 'if(window._app && window._app.world && window._app.world.controller) window._app.world.controller.keyPressed = new Set();'
  });

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}

  console.log('\n=== ALL BENCHMARKS COMPLETED SUCCESSFULLY ===');
}

runVerification().catch(e => {
  console.error('Verification error:', e);
  process.exit(1);
});
