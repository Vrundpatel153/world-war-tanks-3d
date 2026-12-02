import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const CDP_PORT = 9362;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_fix_verify_' + Date.now();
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

  async function waitEngineReady() {
    for (let i = 0; i < 60; i++) {
      await sleep(300);
      const r = await send('Runtime.evaluate', {
        expression: '!!(window._hasEngineInitialized && window._app?.startup?.isReady && window._app?.world?.robotControl && window._app?.world?.boostEngine)',
        returnByValue: true
      });
      if (r.result?.value) return true;
    }
    throw new Error('Timed out waiting for engine ready');
  }

  // =========================================================================
  // PART 1: DESKTOP (1440x900) BOOST VERIFICATION
  // =========================================================================
  console.log('[2/5] Testing Desktop (1440x900) Map 01 Boost + Flame + Camera Pullback...');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.reload', { ignoreCache: true });
  await waitEngineReady();
  await sleep(700);

  await send('Runtime.evaluate', { expression: `document.querySelector('.btn-game-play').click()` });
  await sleep(300);
  await send('Runtime.evaluate', { expression: `document.querySelector('.map-deploy-btn').click()` });
  await sleep(900);

  const pcBaseline = await send('Runtime.evaluate', {
    expression: `(() => {
      const app = window._app;
      const cam = app.camera.instance || app.camera.activeInstance || app.world?.robotControl?.camera || app.camera;
      const camPos = cam.position;
      const tankPos = app.world.physicsWorld.robotRigidBody.translation();
      return {
        camDist: camPos ? +Math.hypot(camPos.x - tankPos.x, camPos.y - tankPos.y, camPos.z - tankPos.z).toFixed(3) : null,
        speedBefore: +app.world.robot.currentSpeed.toFixed(3)
      };
    })()`,
    returnByValue: true
  });
  if (pcBaseline.exceptionDetails) console.error('pcBaseline exception:', pcBaseline.exceptionDetails);

  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ShiftLeft', key: 'Shift', modifiers: 8 });
  await sleep(550);

  const pcBoost = await send('Runtime.evaluate', {
    expression: `(() => {
      const app = window._app;
      const be = app.world.boostEngine;
      const cam = app.camera.instance || app.camera.activeInstance || app.world?.robotControl?.camera || app.camera;
      const camPos = cam.position;
      const tankPos = app.world.physicsWorld.robotRigidBody.translation();
      return {
        isActive: be.isActive,
        intensity: +be.intensity.toFixed(3),
        targetIntensity: be.targetIntensity,
        meshVisible: !!(be.mesh && be.mesh.visible),
        meshScale: be.mesh ? { x: +be.mesh.scale.x.toFixed(2), y: +be.mesh.scale.y.toFixed(2), z: +be.mesh.scale.z.toFixed(2) } : null,
        bodyHasIsBoosting: document.body.classList.contains('is-boosting'),
        currentSpeed: +app.world.robot.currentSpeed.toFixed(3),
        camDist: camPos ? +Math.hypot(camPos.x - tankPos.x, camPos.y - tankPos.y, camPos.z - tankPos.z).toFixed(3) : null,
        hudGear: document.getElementById('tank-gear-val')?.textContent,
        hudSpeed: document.getElementById('tank-speed-val')?.textContent
      };
    })()`,
    returnByValue: true
  });
  if (pcBoost.exceptionDetails) console.error('pcBoost exception:', pcBoost.exceptionDetails);

  const snapPcBoost = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/fix_1_pc_boost_flame.png`, Buffer.from(snapPcBoost.data, 'base64'));

  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift' });

  console.log('PC Boost Results:', {
    baseline: pcBaseline.result?.value,
    boost: pcBoost.result?.value,
    camPullbackDelta: (pcBoost.result?.value?.camDist != null && pcBaseline.result?.value?.camDist != null)
      ? +(pcBoost.result.value.camDist - pcBaseline.result.value.camDist).toFixed(3)
      : null
  });

  // =========================================================================
  // PART 2: MOBILE (844x390 Landscape + Touch) AIM + STICK + LOOK + BOOST
  // =========================================================================
  console.log('[3/5] Testing Mobile Landscape (844x390) Boot + Map 01 Deploy + Aim Alignment...');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 390, deviceScaleFactor: 2, mobile: true,
    screenOrientation: { type: 'landscapePrimary', angle: 90 }
  });
  await send('Page.reload', { ignoreCache: true });
  await waitEngineReady();
  await sleep(700);

  await send('Runtime.evaluate', { expression: `document.querySelector('.btn-game-play').click()` });
  await sleep(350);
  await send('Runtime.evaluate', { expression: `document.querySelector('.map-deploy-btn').click()` });
  await sleep(1000);

  const mobInitial = await send('Runtime.evaluate', {
    expression: `(() => {
      const app = window._app;
      const rc = app.world.robotControl;
      const stickRect = document.getElementById('mob-stick-base').getBoundingClientRect();
      const boostRect = document.getElementById('mob-btn-boost').getBoundingClientRect();
      const fireRect = document.getElementById('mob-btn-fire').getBoundingClientRect();
      const scopeRect = document.getElementById('mob-btn-scope').getBoundingClientRect();
      const cam = app.camera.instance || app.camera.activeInstance || rc.camera || app.camera;
      const cPos = cam.position;
      const cQuat = cam.quaternion;
      function rotVec(q, vx, vy, vz) {
        const ix = q.w * vx + q.y * vz - q.z * vy;
        const iy = q.w * vy + q.z * vx - q.x * vz;
        const iz = q.w * vz + q.x * vy - q.y * vx;
        const iw = -q.x * vx - q.y * vy - q.z * vz;
        return {
          x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
          y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
          z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
        };
      }
      const camFwdVec = rotVec(cQuat, 0, 0, -1);
      const tQuat = rc.turret ? rc.turret.getWorldQuaternion(new cam.quaternion.constructor()) : null;
      const turretFwd = tQuat ? rotVec(tQuat, 0, 0, 1) : null;
      const guideDir = rc.getCurrentGuideDirection ? rc.getCurrentGuideDirection() : null;
      const tYaw = turretFwd ? Math.atan2(turretFwd.x, turretFwd.z) : null;
      const cYaw = Math.atan2(camFwdVec.x, camFwdVec.z);
      const gYaw = guideDir ? Math.atan2(guideDir.x, guideDir.z) : null;
      const angleDiff = (a, b) => {
        let d = ((a - b) * 180 / Math.PI) % 360;
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        return +d.toFixed(1);
      };
      return {
        viewport: { w: window.innerWidth, h: window.innerHeight },
        mobileProActive: window.__mobileProControlsActive,
        stickRect: { left: +stickRect.left.toFixed(1), top: +stickRect.top.toFixed(1), right: +stickRect.right.toFixed(1), bottom: +stickRect.bottom.toFixed(1), w: +stickRect.width.toFixed(1), h: +stickRect.height.toFixed(1) },
        boostCenter: { x: Math.round(boostRect.left + boostRect.width / 2), y: Math.round(boostRect.top + boostRect.height / 2) },
        fireCenter: { x: Math.round(fireRect.left + fireRect.width / 2), y: Math.round(fireRect.top + fireRect.height / 2) },
        scopeCenter: { x: Math.round(scopeRect.left + scopeRect.width / 2), y: Math.round(scopeRect.top + scopeRect.height / 2) },
        stickCenter: { x: Math.round(stickRect.left + stickRect.width / 2), y: Math.round(stickRect.top + stickRect.height / 2) },
        camYawDeg: +(cYaw * 180 / Math.PI).toFixed(1),
        guideYawDeg: gYaw !== null ? +(gYaw * 180 / Math.PI).toFixed(1) : null,
        guideVsCamDiffDeg: gYaw !== null ? angleDiff(gYaw, cYaw) : null,
        orbitYaw: +app.camera._targetOrbitYaw.toFixed(3),
        ammoBefore: parseInt(document.getElementById('tank-ap-count').textContent, 10),
        posBefore: { ...app.world.physicsWorld.robotRigidBody.translation() },
        aimTarget: rc.currentAimTargetPoint ? { x: +rc.currentAimTargetPoint.x.toFixed(2), y: +rc.currentAimTargetPoint.y.toFixed(2), z: +rc.currentAimTargetPoint.z.toFixed(2) } : null
      };
    })()`,
    returnByValue: true
  });
  if (mobInitial.exceptionDetails) console.error('mobInitial exception:', JSON.stringify(mobInitial.exceptionDetails, null, 2));
  const mInit = mobInitial.result?.value;
  console.log('Mobile Initial State:', mInit);

  const snapMobAim = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/fix_2_mobile_aim_before_look.png`, Buffer.from(snapMobAim.data, 'base64'));

  console.log('[4/5] Testing Mobile Stick (UP, LEFT, DOWN-RIGHT) + Boost Toggle + Look Swipe + Fire...');
  const sc = mInit.stickCenter;

  // Test Left Stick UP -> LEFT -> DOWN-RIGHT
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sc.x, y: sc.y, id: 1 }] });
  await sleep(60);
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sc.x, y: sc.y - 52, id: 1 }] });
  await sleep(220);

  const stickUpState = await send('Runtime.evaluate', {
    expression: `({ drive: { ...window.__mobileDriveState }, rect: document.getElementById('mob-stick-base').getBoundingClientRect().toJSON() })`,
    returnByValue: true
  });

  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sc.x - 48, y: sc.y, id: 1 }] });
  await sleep(180);
  const stickLeftState = await send('Runtime.evaluate', {
    expression: `({ drive: { ...window.__mobileDriveState } })`,
    returnByValue: true
  });

  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sc.x + 35, y: sc.y + 48, id: 1 }] });
  await sleep(180);
  const stickDownRightState = await send('Runtime.evaluate', {
    expression: `({ drive: { ...window.__mobileDriveState }, rect: document.getElementById('mob-stick-base').getBoundingClientRect().toJSON() })`,
    returnByValue: true
  });

  // Back to UP and hold while tapping BOOST
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }] });
  await sleep(100);

  // Tap Boost button with finger 2
  const bc = mInit.boostCenter;
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }, { x: bc.x, y: bc.y, id: 2 }] });
  await sleep(60);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }] });
  await sleep(500);

  // Swipe right look zone horizontally left (x=580 -> x=420, y=150) while still holding move stick UP & boost ON!
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }, { x: 580, y: 150, id: 3 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }, { x: 500, y: 150, id: 3 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }, { x: 420, y: 150, id: 3 }] });
  await sleep(80);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }] });
  await sleep(450);

  // Tap Fire button while holding stick UP + Boost ON
  const fc = mInit.fireCenter;
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }, { x: fc.x, y: fc.y, id: 4 }] });
  await sleep(80);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: sc.x, y: sc.y - 54, id: 1 }] });
  await sleep(120);

  const mobActive = await send('Runtime.evaluate', {
    expression: `(() => {
      const app = window._app;
      const rc = app.world.robotControl;
      const be = app.world.boostEngine;
      function rotVec(q, vx, vy, vz) {
        const ix = q.w * vx + q.y * vz - q.z * vy;
        const iy = q.w * vy + q.z * vx - q.x * vz;
        const iz = q.w * vz + q.x * vy - q.y * vx;
        const iw = -q.x * vx - q.y * vy - q.z * vz;
        return {
          x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
          y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
          z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
        };
      }
      const cam = app.camera.instance || app.camera.activeInstance || rc.camera || app.camera;
      const camFwdVec = rotVec(cam.quaternion, 0, 0, -1);
      const guideDir = rc.getCurrentGuideDirection ? rc.getCurrentGuideDirection() : null;
      const cYaw = Math.atan2(camFwdVec.x, camFwdVec.z);
      const gYaw = guideDir ? Math.atan2(guideDir.x, guideDir.z) : null;
      const angleDiff = (a, b) => {
        let d = ((a - b) * 180 / Math.PI) % 360;
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        return +d.toFixed(1);
      };
      const posAfter = { ...app.world.physicsWorld.robotRigidBody.translation() };
      return {
        driveState: { ...window.__mobileDriveState },
        boostBtnActiveClass: document.getElementById('mob-btn-boost').classList.contains('is-active'),
        boostIsActive: be.isActive,
        boostIntensity: +be.intensity.toFixed(3),
        boostMeshVisible: !!(be.mesh && be.mesh.visible),
        bodyHasIsBoosting: document.body.classList.contains('is-boosting'),
        currentSpeed: +app.world.robot.currentSpeed.toFixed(3),
        posAfter,
        orbitYawAfter: +app.camera._targetOrbitYaw.toFixed(3),
        camYawDeg: +(cYaw * 180 / Math.PI).toFixed(1),
        guideYawDeg: gYaw !== null ? +(gYaw * 180 / Math.PI).toFixed(1) : null,
        guideVsCamDiffDeg: gYaw !== null ? angleDiff(gYaw, cYaw) : null,
        ammoAfter: parseInt(document.getElementById('tank-ap-count').textContent, 10),
        stickRectAfter: document.getElementById('mob-stick-base').getBoundingClientRect().toJSON()
      };
    })()`,
    returnByValue: true
  });

  const snapMobAfter = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/fix_3_mobile_after_look_and_boost.png`, Buffer.from(snapMobAfter.data, 'base64'));

  // Release stick
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  const ma = mobActive.result.value;
  console.log('Stick Checks:', {
    up: stickUpState.result.value,
    left: stickLeftState.result.value,
    downRight: stickDownRightState.result.value
  });
  console.log('Mobile Active Summary:', {
    movedMeters: +Math.hypot(ma.posAfter.x - mInit.posBefore.x, ma.posAfter.z - mInit.posBefore.z).toFixed(2),
    cameraLookDeltaDeg: +((Math.abs(ma.orbitYawAfter - mInit.orbitYaw) * 180) / Math.PI).toFixed(1),
    ammoFiredCount: mInit.ammoBefore - ma.ammoAfter,
    ...ma
  });

  console.log('[5/5] Checking Errors...');
  const pageErrors = await send('Runtime.evaluate', { expression: 'window.__errors || []', returnByValue: true });
  console.log('Errors:', { pageErrors: pageErrors.result.value, exceptions, consoleErrors });

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch (e) {}
}

run().catch(e => { console.error(e); process.exit(1); });
