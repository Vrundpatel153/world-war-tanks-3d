import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const CDP_PORT = 9363;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_car_mob_' + Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function run() {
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
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    try {
      const res = await fetch('http://localhost:' + CDP_PORT + '/json/list');
      const targets = await res.json();
      pageTarget = targets.find(t => t.type === 'page' && t.url.includes('8080')) || targets.find(t => t.type === 'page');
      if (pageTarget) break;
    } catch (e) {}
  }
  if (!pageTarget) throw new Error('Chrome CDP target did not open on port ' + CDP_PORT);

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

  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 390, deviceScaleFactor: 2, mobile: true,
    screenOrientation: { type: 'landscapePrimary', angle: 90 }
  });
  await send('Page.reload', { ignoreCache: true });

  for (let i = 0; i < 60; i++) {
    await sleep(300);
    const r = await send('Runtime.evaluate', {
      expression: '!!(window._hasEngineInitialized && window._app?.startup?.isReady && window._app?.world?.robotControl)',
      returnByValue: true
    });
    if (r.result?.value) break;
  }
  await sleep(600);

  await send('Runtime.evaluate', { expression: `localStorage.removeItem('ww_tanks_mob_drive_mode'); window.setMobileDriveMode('dpad'); document.querySelector('.btn-game-play').click()` });
  await sleep(350);
  await send('Runtime.evaluate', { expression: `document.querySelector('.map-deploy-btn').click()` });
  await sleep(900);

  // =========================================================================
  // TEST MODE 1: D-PAD (8-way WASD + Diagonal + Reverse Left Car Steer)
  // =========================================================================
  console.log('[2/5] Testing MODE 1: Tactical WASD D-PAD...');
  const dpadInfo = await send('Runtime.evaluate', {
    expression: `(() => {
      const r = document.getElementById('mob-dpad').getBoundingClientRect();
      return { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), rect: r.toJSON() };
    })()`,
    returnByValue: true
  });
  const dc = dpadInfo.result.value;

  const posStart = (await send('Runtime.evaluate', { expression: `({ ...window._app.world.physicsWorld.robotRigidBody.translation() })`, returnByValue: true })).result.value;

  // Press UP on D-Pad (cy - 44) -> diagonal UP+LEFT (cx - 38, cy - 38) -> DOWN+LEFT (reverse left car steer!)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: dc.cx, y: dc.cy - 44, id: 1 }] });
  await sleep(250);
  const dpadUp = (await send('Runtime.evaluate', { expression: `({ ...window.__mobileDriveState })`, returnByValue: true })).result.value;

  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: dc.cx - 38, y: dc.cy - 38, id: 1 }] });
  await sleep(260);
  const dpadUpLeft = (await send('Runtime.evaluate', { expression: `({ st: { ...window.__mobileDriveState }, upLit: document.getElementById('mob-dpad-up').classList.contains('is-pressed'), leftLit: document.getElementById('mob-dpad-left').classList.contains('is-pressed') })`, returnByValue: true })).result.value;

  const snapDpad = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/mob_mode_1_dpad.png`, Buffer.from(snapDpad.data, 'base64'));

  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: dc.cx, y: dc.cy + 44, id: 1 }] });
  await sleep(200);
  const dpadDown = (await send('Runtime.evaluate', { expression: `({ st: { ...window.__mobileDriveState }, velAfterReverse: window._app.world.physicsWorld.robotRigidBody.linvel() })`, returnByValue: true })).result.value;

  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const posAfterDpad = (await send('Runtime.evaluate', { expression: `({ ...window._app.world.physicsWorld.robotRigidBody.translation() })`, returnByValue: true })).result.value;

  console.log('MODE 1 D-Pad Results:', {
    dpadRect: dc.rect,
    dpadUp,
    dpadUpLeft,
    dpadDown,
    movedMeters: +Math.hypot(posAfterDpad.x - posStart.x, posAfterDpad.z - posStart.z).toFixed(2)
  });

  // =========================================================================
  // TEST MODE 2: CAR BUTTONS (LEFT/RIGHT Paddles + GAS/REV Pedals + ALIGN)
  // =========================================================================
  console.log('[3/5] Testing MODE 2: CAR L/R + GAS/REV BUTTONS & TURRET ALIGN...');
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-mob-mode="buttons"]').click()` });
  await sleep(250);

  const btnRects = (await send('Runtime.evaluate', {
    expression: `(() => {
      const l = document.getElementById('mob-btn-left').getBoundingClientRect();
      const r = document.getElementById('mob-btn-right').getBoundingClientRect();
      const g = document.getElementById('mob-btn-gas').getBoundingClientRect();
      const v = document.getElementById('mob-btn-rev').getBoundingClientRect();
      const a = document.getElementById('mob-btn-center-turret').getBoundingClientRect();
      return {
        left: { x: Math.round(l.left + l.width/2), y: Math.round(l.top + l.height/2), rect: l.toJSON() },
        right: { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2), rect: r.toJSON() },
        gas: { x: Math.round(g.left + g.width/2), y: Math.round(g.top + g.height/2), rect: g.toJSON() },
        rev: { x: Math.round(v.left + v.width/2), y: Math.round(v.top + v.height/2), rect: v.toJSON() },
        align: { x: Math.round(a.left + a.width/2), y: Math.round(a.top + a.height/2) },
        posBefore: { ...window._app.world.physicsWorld.robotRigidBody.translation() }
      };
    })()`,
    returnByValue: true
  })).result.value;

  // Hold RIGHT paddle + GAS pedal simultaneously!
  await send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: btnRects.right.x, y: btnRects.right.y, id: 10 },
      { x: btnRects.gas.x, y: btnRects.gas.y, id: 11 }
    ]
  });
  await sleep(450);

  const buttonsHeld = (await send('Runtime.evaluate', {
    expression: `({
      driveState: { ...window.__mobileDriveState },
      posAfter: { ...window._app.world.physicsWorld.robotRigidBody.translation() },
      rightPressedClass: document.getElementById('mob-btn-right').classList.contains('is-pressed'),
      gasPressedClass: document.getElementById('mob-btn-gas').classList.contains('is-pressed')
    })`,
    returnByValue: true
  })).result.value;

  const snapBtns = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/mob_mode_2_car_buttons.png`, Buffer.from(snapBtns.data, 'base64'));
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  // Swipe turret look sideways 150px then tap ALIGN to verify turret snaps back forward
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 560, y: 150, id: 12 }] });
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 400, y: 150, id: 12 }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(180);
  const yawAfterLook = (await send('Runtime.evaluate', { expression: `window._app.camera._targetOrbitYaw`, returnByValue: true })).result.value;

  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: btnRects.align.x, y: btnRects.align.y, id: 13 }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(300);
  const yawAfterAlign = (await send('Runtime.evaluate', { expression: `window._app.camera._targetOrbitYaw`, returnByValue: true })).result.value;

  console.log('MODE 2 Car Buttons Results:', {
    movedMeters: +Math.hypot(buttonsHeld.posAfter.x - btnRects.posBefore.x, buttonsHeld.posAfter.z - btnRects.posBefore.z).toFixed(2),
    buttonsHeld,
    alignDeltaDeg: +((Math.abs(yawAfterAlign - yawAfterLook) * 180) / Math.PI).toFixed(1)
  });

  // =========================================================================
  // TEST MODE 3: PRO CAR JOYSTICK
  // =========================================================================
  console.log('[4/5] Testing MODE 3: PRO CAR JOYSTICK...');
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-mob-mode="stick"]').click()` });
  await sleep(250);

  const stickMeta = (await send('Runtime.evaluate', {
    expression: `(() => {
      const r = document.getElementById('mob-stick-base').getBoundingClientRect();
      return { cx: Math.round(r.left + r.width/2), cy: Math.round(r.top + r.height/2), rect: r.toJSON(), posBefore: { ...window._app.world.physicsWorld.robotRigidBody.translation() } };
    })()`,
    returnByValue: true
  })).result.value;

  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: stickMeta.cx, y: stickMeta.cy, id: 20 }] });
  await sleep(50);
  // Straight forward inside corridor (+6 deg) -> should snap steer === 0
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: stickMeta.cx + 4, y: stickMeta.cy - 44, id: 20 }] });
  await sleep(220);
  const stickStraight = (await send('Runtime.evaluate', { expression: `({ ...window.__mobileDriveState })`, returnByValue: true })).result.value;

  // Forward-right turn
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: stickMeta.cx + 30, y: stickMeta.cy - 34, id: 20 }] });
  await sleep(240);
  const stickCurve = (await send('Runtime.evaluate', { expression: `({ st: { ...window.__mobileDriveState }, posAfter: { ...window._app.world.physicsWorld.robotRigidBody.translation() } })`, returnByValue: true })).result.value;

  const snapStick = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/mob_mode_3_pro_stick.png`, Buffer.from(snapStick.data, 'base64'));
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  console.log('MODE 3 Pro Stick Results:', {
    stickRect: stickMeta.rect,
    stickStraight,
    stickCurveSt: stickCurve.st,
    movedMeters: +Math.hypot(stickCurve.posAfter.x - stickMeta.posBefore.x, stickCurve.posAfter.z - stickMeta.posBefore.z).toFixed(2)
  });

  console.log('[5/5] Checking Errors...');
  const pageErrors = (await send('Runtime.evaluate', { expression: 'window.__errors || []', returnByValue: true })).result.value;
  console.log('Errors:', { pageErrors, exceptions, consoleErrors });

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
