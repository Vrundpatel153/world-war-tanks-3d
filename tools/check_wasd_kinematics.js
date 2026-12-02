import fs from 'fs';
import { spawn } from 'child_process';

const CDP_PORT = 9352;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_wasd_real_' + Date.now();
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
      expression: '!!(window._hasEngineInitialized && window._app && window._app.world && window._app.world.robotControl)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }

  await send('Runtime.evaluate', { expression: 'window.startGameFromMenu();' });
  await sleep(600);

  const combos = [
    ['KeyW'],
    ['KeyS'],
    ['KeyA'],
    ['KeyD'],
    ['KeyW', 'KeyA'],
    ['KeyW', 'KeyD'],
    ['KeyS', 'KeyA'],
    ['KeyS', 'KeyD']
  ];

  const results = [];
  for (const keys of combos) {
    // Teleport to clear open spot slightly before each test or reset velocity
    const snapBefore = await send('Runtime.evaluate', {
      expression: `(function() {
        const app = window._app;
        const body = app.world.physicsWorld.robotRigidBody;
        body.setLinvel({x:0, y:0, z:0}, true);
        body.setAngvel({x:0, y:0, z:0}, true);
        body.setTranslation({x: 10, y: 7.8, z: 75}, true);
        const rc = app.world.robotControl;
        const r = body.rotation();
        const siny = 2 * (r.w * r.y + r.x * r.z);
        const cosy = 1 - 2 * (r.y * r.y + r.z * r.z);
        return {
          dir: [rc.getDirection().x, rc.getDirection().z],
          pos: { ...body.translation() },
          yaw: Math.atan2(siny, cosy)
        };
      })()`,
      returnByValue: true
    });
    const b = snapBefore.result.value;

    // Trigger real keydown events
    for (const k of keys) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', code: k, key: k.replace('Key', '').toLowerCase() });
    }
    await sleep(400);
    const snapAfter = await send('Runtime.evaluate', {
      expression: `(function() {
        const app = window._app;
        const body = app.world.physicsWorld.robotRigidBody;
        const r = body.rotation();
        const siny = 2 * (r.w * r.y + r.x * r.z);
        const cosy = 1 - 2 * (r.y * r.y + r.z * r.z);
        return {
          pos: { ...body.translation() },
          linvel: { ...body.linvel() },
          angvel: { ...body.angvel() },
          yaw: Math.atan2(siny, cosy),
          input: app.world.controller.getInput()
        };
      })()`,
      returnByValue: true
    });
    for (const k of keys) {
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code: k, key: k.replace('Key', '').toLowerCase() });
    }
    await sleep(150);

    const a = snapAfter.result.value;
    const dx = a.pos.x - b.pos.x;
    const dz = a.pos.z - b.pos.z;
    const dotPosX = dx * b.dir[0] + dz * b.dir[1];
    let dYaw = a.yaw - b.yaw;
    while (dYaw > Math.PI) dYaw -= 2 * Math.PI;
    while (dYaw < -Math.PI) dYaw += 2 * Math.PI;

    results.push({
      keys: keys.join('+'),
      dotPosX: +dotPosX.toFixed(2),
      dist: +Math.hypot(dx, dz).toFixed(2),
      dYawDeg: +(dYaw * 180 / Math.PI).toFixed(1),
      angvelY: +a.angvel.y.toFixed(2),
      spd: +Math.hypot(a.linvel.x, a.linvel.z).toFixed(1)
    });
  }
  console.log('Real Key Input Kinematics:\n', JSON.stringify(results, null, 2));

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
