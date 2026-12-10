import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const CDP_PORT = 9365;
const TEMP_PROFILE = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\isolated_prod_suite_' + Date.now();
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
    } catch {}
  }
  if (!pageTarget) throw new Error('Chrome CDP target did not open on port ' + CDP_PORT);

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  let id = 1;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const curId = id++;
    const handler = e => {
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
  const consoleWarns = [];
  await new Promise(r => ws.onopen = r);
  await send('Runtime.enable');
  ws.addEventListener('message', e => {
    const d = JSON.parse(e.data);
    if (d.method === 'Runtime.exceptionThrown') {
      exceptions.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
    } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
      consoleErrors.push(d.params.args.map(a => a.value || a.description).join(' '));
    } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'warning') {
      consoleWarns.push(d.params.args.map(a => a.value || a.description).join(' '));
    }
  });

  async function waitReady() {
    for (let i = 0; i < 60; i++) {
      await sleep(300);
      const r = await send('Runtime.evaluate', {
        expression: '!!(window._hasEngineInitialized && window.__wwt?.bridge?.isReady && window._app?.world?.boostEngine)',
        returnByValue: true
      });
      if (r.result?.value) return true;
    }
    throw new Error('Timed out waiting for engine boot');
  }

  // =========================================================================
  // PART 1: DESKTOP (1440x900) ES ARCHITECTURE + STYLIZED PROPS + BOOST
  // =========================================================================
  console.log('[2/5] Testing Desktop (1440x900) Modular Architecture, Foliage & Boost...');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.reload', { ignoreCache: true });
  await waitReady();
  await sleep(600);

  // Switch Foliage setting to RICH BIOME via declarative UI button
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-action="open-modal"][data-modal="modal-options"]').click(); document.getElementById('btn-foliage-high').click(); document.querySelector('[data-action="close-modal"][data-modal="modal-options"]').click();` });
  await sleep(200);

  // Play -> Map 01 Deploy
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-action="play"]').click();` });
  await sleep(250);
  await send('Runtime.evaluate', { expression: `document.querySelector('.map-deploy-btn').click();` });
  await sleep(200);
  await send('Runtime.evaluate', { expression: `document.getElementById('btn-mode-solo').click();` });
  await sleep(1100);

  const foliageDiag = (await send('Runtime.evaluate', {
    expression: `(() => {
      const f = window.__wwt.foliage;
      const w = window._app?.world;
      return {
        hasWwtApi: !!window.__wwt,
        hasTerrain: !!w?.terrain,
        hasGetHeight: typeof w?.terrain?.getHeightAt,
        mounted: !!f?._mounted,
        boulderCount: f?.boulderMesh?.count || 0,
        tuftCount: f?.tuftMesh?.count || 0,
        boulderVisible: !!f?.boulderMesh?.visible,
        tuftVisible: !!f?.tuftMesh?.visible,
        drawCalls: window._app.renderer.info.render.calls
      };
    })()`,
    returnByValue: true
  })).result.value;
  console.log('Console Warns:', consoleWarns);

  // Test Torque, Speed Mapping, Steering, Coasting Momentum, Braking, Curb Grounding & Arrow Aim
  // Align tank down the open asphalt avenue before testing pure acceleration & coasting momentum
  await send('Runtime.evaluate', {
    expression: `(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -12.0, y: 3.12, z: -12.37 }, true);
      rb.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
    })()`
  });
  await sleep(150);

  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
  await sleep(750);
  const accelState = (await send('Runtime.evaluate', {
    expression: `({ ...window.__wwtPhysicsState })`,
    returnByValue: true
  })).result.value;

  // Release KeyW and verify armored momentum coasting (~450ms still carrying velocity!)
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
  await sleep(450);
  const coastState = (await send('Runtime.evaluate', {
    expression: `({ ...window.__wwtPhysicsState })`,
    returnByValue: true
  })).result.value;

  // Active Braking + Reverse gear test via KeyS
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyS', key: 's' });
  await sleep(650);
  const reverseState = (await send('Runtime.evaluate', {
    expression: `({ ...window.__wwtPhysicsState })`,
    returnByValue: true
  })).result.value;
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyS', key: 's' });
  await sleep(200);

  // Steer & boost + Fire on open road
  await send('Runtime.evaluate', {
    expression: `(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -12.0, y: 3.12, z: -12.37 }, true);
      rb.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
    })()`
  });
  await sleep(120);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyA', key: 'a' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ShiftLeft', key: 'Shift', modifiers: 8 });
  await sleep(650);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Space', key: ' ', modifiers: 8 });
  await sleep(80);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Space', key: ' ', modifiers: 8 });

  const pcGameplay = (await send('Runtime.evaluate', {
    expression: `({
      boostActive: window._app.world.boostEngine.isActive,
      boostMeshVisible: !!window._app.world.boostEngine.mesh?.visible,
      speed: +window._app.world.robot.currentSpeed.toFixed(2),
      physics: { ...window.__wwtPhysicsState },
      gear: document.getElementById('tank-gear-val')?.textContent,
      ammoAfterShot: parseInt(document.getElementById('tank-ap-count')?.textContent, 10),
      reloadTextImmediate: document.getElementById('tank-reload-status')?.textContent
    })`,
    returnByValue: true
  })).result.value;

  const snapPc = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/prod_1_desktop_foliage_and_boost.png`, Buffer.from(snapPc.data, 'base64'));

  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyA', key: 'a' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift' });
  await sleep(360);
  const reloadDoneText = (await send('Runtime.evaluate', { expression: `document.getElementById('tank-reload-status')?.textContent`, returnByValue: true })).result.value;

  // Desktop 4-Directional Arrow Key Aim test
  const aimBefore = (await send('Runtime.evaluate', {
    expression: `({ yaw: window._app.world.camera._targetOrbitYaw, pitch: window._app.world.camera._targetOrbitPitch })`,
    returnByValue: true
  })).result.value;

  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowRight', key: 'ArrowRight' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowUp', key: 'ArrowUp' });
  await sleep(450);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowUp', key: 'ArrowUp' });

  const aimAfterRightUp = (await send('Runtime.evaluate', {
    expression: `({ yaw: window._app.world.camera._targetOrbitYaw, pitch: window._app.world.camera._targetOrbitPitch })`,
    returnByValue: true
  })).result.value;

  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowLeft', key: 'ArrowLeft' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowDown', key: 'ArrowDown' });
  await sleep(450);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowLeft', key: 'ArrowLeft' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowDown', key: 'ArrowDown' });

  const aimAfterLeftDown = (await send('Runtime.evaluate', {
    expression: `({ yaw: window._app.world.camera._targetOrbitYaw, pitch: window._app.world.camera._targetOrbitPitch })`,
    returnByValue: true
  })).result.value;

  // Reset onto clear open road before testing standalone Shift Turbo Boost ignition & Q/E fast turret slew!
  await send('Runtime.evaluate', {
    expression: `(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -12.0, y: 3.12, z: -12.37 }, true);
      rb.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
      window.__wwtVehiclePhysics?.refillBoost?.(100);
    })()`
  });
  await sleep(120);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16 });
  await sleep(320);
  const standaloneBoost = (await send('Runtime.evaluate', {
    expression: `({ active: window._app.world.boostEngine.isActive, meshVisible: !!window._app.world.boostEngine.mesh?.visible, speedKmh: window.__wwtPhysicsState.speedKmh, gear: window.__wwtPhysicsState.gear })`,
    returnByValue: true
  })).result.value;
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16 });
  if (!standaloneBoost.active || !standaloneBoost.meshVisible || standaloneBoost.speedKmh < 12) {
    throw new Error('Standalone Shift Turbo Boost failed to ignite & surge: ' + JSON.stringify(standaloneBoost));
  }

  // Test Q / E fast turret slew
  const yawQ0 = (await send('Runtime.evaluate', { expression: `window._app.world.camera._orbitYaw`, returnByValue: true })).result.value;
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyE', key: 'e' });
  await sleep(300);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyE', key: 'e' });
  const yawQ1 = (await send('Runtime.evaluate', { expression: `window._app.world.camera._orbitYaw`, returnByValue: true })).result.value;
  if (Math.abs(yawQ1 - yawQ0) < 0.55) {
    throw new Error('Fast turret slew (Q/E) did not rotate camera rapidly enough: ' + JSON.stringify({ yawQ0, yawQ1 }));
  }

  // Place tank straddling the open road/curb transition at (-10.31, -15.05) and view rear/side tread contact
  await send('Runtime.evaluate', {
    expression: `(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -10.31, y: 3.16, z: -15.05 }, true);
      rb.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
      window._app.world.camera._targetOrbitYaw = -2.35;
      window._app.world.camera._targetOrbitPitch = 0.24;
      window._app.world.camera._userZoomDrive = 4.3;
    })()`
  });
  await sleep(600);
  const curbGrounding = (await send('Runtime.evaluate', {
    expression: `(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      return {
        robotY: +rb.translation().y.toFixed(4),
        physics: { ...window.__wwtPhysicsState },
        areaBuilt: !!window.__wwtSurfaceSolver?.areaIndex?.isBuilt
      };
    })()`,
    returnByValue: true
  })).result.value;
  const snapCurb = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/prod_4_curb_grounding.png`, Buffer.from(snapCurb.data, 'base64'));

  console.log('Desktop Results:', { foliageDiag, accelState, coastState, reverseState, pcGameplay, reloadDoneText, aimBefore, aimAfterRightUp, aimAfterLeftDown, curbGrounding });

  if (coastState.speedKmh < 8) throw new Error('Expected tank to carry coasting momentum after KeyW release, got ' + coastState.speedKmh);
  if (reverseState.gear !== 'REV' && reverseState.forwardSpeed >= 0) throw new Error('Expected reverse gear / negative velocity on KeyS, got ' + JSON.stringify(reverseState));
  if (Math.abs(aimAfterRightUp.yaw - aimBefore.yaw) < 0.3 || Math.abs(aimAfterLeftDown.yaw - aimAfterRightUp.yaw) < 0.5) throw new Error('ArrowRight/Left did not slew camera yaw smoothly: ' + JSON.stringify({ aimBefore, aimAfterRightUp, aimAfterLeftDown }));
  if (Math.abs(aimAfterRightUp.pitch - aimBefore.pitch) < 0.08) throw new Error('ArrowUp did not pitch camera smoothly');
  if (!curbGrounding.areaBuilt || curbGrounding.robotY < 3.10) throw new Error('Curb/Area surface grounding not holding tread height above road/curb: ' + JSON.stringify(curbGrounding));

  // Verify Solo Mode Outside Grasslands Enemy Patrol (6 Tanks, Proximity Activation, Wave Respawn) + Alt/Enter Chat
  const patrolInitial = (await send('Runtime.evaluate', { expression: `window.__wwtSoloPatrol`, returnByValue: true })).result.value;
  if (!patrolInitial || patrolInitial.totalCount !== 6 || patrolInitial.engagedCount !== 0) {
    throw new Error('Expected 6 dormant grassland patrol tanks initially in Solo: ' + JSON.stringify(patrolInitial));
  }

  // Test Alt -> Type -> Enter In-Game Chat
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'AltLeft', key: 'Alt', windowsVirtualKeyCode: 18 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'AltLeft', key: 'Alt', windowsVirtualKeyCode: 18 });
  await sleep(100);
  const chatOpen = (await send('Runtime.evaluate', { expression: `({ open: window.__wwtChatOpen, focused: document.activeElement?.id === 'ww-chat-input' })`, returnByValue: true })).result.value;
  if (!chatOpen.open || !chatOpen.focused) throw new Error('Alt did not toggle & focus in-game chat: ' + JSON.stringify(chatOpen));
  await send('Input.insertText', { text: 'ENGAGING GRASSLAND PATROL' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(100);
  const chatAfterSend = (await send('Runtime.evaluate', { expression: `({ open: window.__wwtChatOpen, text: document.getElementById('ww-chat-log')?.textContent })`, returnByValue: true })).result.value;
  if (chatAfterSend.open || !chatAfterSend.text?.includes('ENGAGING GRASSLAND PATROL')) {
    throw new Error('Enter did not send & close chat cleanly: ' + JSON.stringify(chatAfterSend));
  }

  // Drive player out onto outer West Grasslands near PATROL-01 (-46, -18), PATROL-02 (-48, 4), PATROL-03 (-56, -6)
  await send('Runtime.evaluate', {
    expression: `(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -50.5, y: 0.1, z: -12.0 }, true);
      rb.setRotation({ x: 0, y: Math.sin(Math.PI * 0.5), z: 0, w: Math.cos(Math.PI * 0.5) }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      if (window.__wwtVehiclePhysics?.state) window.__wwtVehiclePhysics.state.forwardSpeed = 0;
      window._app.world.camera._targetOrbitYaw = 1.65;
      window._app.world.camera._orbitYaw = 1.65;
      window._app.world.camera._targetOrbitPitch = 0.25;
      window._app.world.camera._orbitPitch = 0.25;
      window._app.world.camera._userZoomDrive = 6.2;
    })()`
  });
  await sleep(650);
  const patrolEngaged = (await send('Runtime.evaluate', {
    expression: `({ ...window.__wwtSoloPatrol, wrongWayVisible: Boolean(document.querySelector('.boundary-warning--visible')) })`,
    returnByValue: true
  })).result.value;
  if (patrolEngaged.wrongWayVisible) {
    throw new Error('Boundary warning WRONG WAY incorrectly fired in outer grasslands');
  }
  if (patrolEngaged.engagedCount < 1) {
    throw new Error('Nearby grassland patrol tank did not activate on player approach: ' + JSON.stringify(patrolEngaged));
  }
  const snapGrass = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/solo_1_grassland_patrol.png`, Buffer.from(snapGrass.data, 'base64'));

  // Eliminate remaining grassland patrol tanks and verify full 6-tank wave respawn!
  await send('Runtime.evaluate', {
    expression: `(() => {
      const sp = window.__wwt.soloPatrol;
      for (const en of [...sp.enemies]) {
        if (en.alive) sp._damageEnemy(en, 100, en.root.position);
      }
    })()`
  });
  await sleep(4350);
  const patrolRespawned = (await send('Runtime.evaluate', { expression: `window.__wwtSoloPatrol`, returnByValue: true })).result.value;
  if (patrolRespawned.wave !== 2 || patrolRespawned.aliveCount !== 6) {
    throw new Error('Grassland squadron did not respawn full 6-tank Wave 2: ' + JSON.stringify(patrolRespawned));
  }
  console.log('Solo Grassland Patrol Verified:', { initial: patrolInitial.totalCount, engagedCount: patrolEngaged.engagedCount, wave2Alive: patrolRespawned.aliveCount });

  // =========================================================================
  // PART 2: MOBILE (390x844 Rotate Gate -> 844x390 Touch + DOM Click Fallback)
  // =========================================================================
  console.log('[3/5] Testing Mobile Portrait & Landscape (D-PAD, L/R, STICK, Click+Touch)...');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
    screenOrientation: { type: 'portraitPrimary', angle: 0 }
  });
  await send('Page.reload', { ignoreCache: true });
  await waitReady();
  await sleep(400);

  const rotateActive = (await send('Runtime.evaluate', {
    expression: `document.getElementById('mobile-rotate-gate')?.classList.contains('active')`,
    returnByValue: true
  })).result.value;

  await send('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 390, deviceScaleFactor: 2, mobile: true,
    screenOrientation: { type: 'landscapePrimary', angle: 90 }
  });
  await sleep(400);
  await send('Runtime.evaluate', { expression: `localStorage.removeItem('ww_tanks_mob_drive_mode'); window.setMobileDriveMode('dpad'); document.querySelector('[data-action="play"]').click();` });
  await sleep(250);
  await send('Runtime.evaluate', { expression: `document.querySelector('.map-deploy-btn').click();` });
  await sleep(180);
  await send('Runtime.evaluate', { expression: `document.getElementById('btn-mode-solo').click();` });
  await sleep(800);

  // Verify DOM .click() toggles BOOST & ZOOM properly (fixing the MCP click limitation!)
  await send('Runtime.evaluate', { expression: `document.getElementById('mob-btn-boost').click();` });
  await sleep(150);
  const boostAfterClick = (await send('Runtime.evaluate', {
    expression: `({ stateBoost: window.__mobileDriveState.boost, clsActive: document.getElementById('mob-btn-boost').classList.contains('is-active') })`,
    returnByValue: true
  })).result.value;
  await send('Runtime.evaluate', { expression: `document.getElementById('mob-btn-boost').click();` });
  await sleep(150);

  // Drive diagonally UP+LEFT on D-PAD and capture screenshot
  const dpadCenter = (await send('Runtime.evaluate', {
    expression: `(() => { const r = document.getElementById('mob-dpad').getBoundingClientRect(); return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) }; })()`,
    returnByValue: true
  })).result.value;

  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: dpadCenter.x - 36, y: dpadCenter.y - 36, id: 1 }] });
  await sleep(320);
  const snapDpad = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/prod_2_mobile_dpad_foliage.png`, Buffer.from(snapDpad.data, 'base64'));
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  // Switch to L / R + Pedals, touch BOOST via native touchStart + hold GAS & RIGHT
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-mob-mode="buttons"]').click();` });
  await sleep(220);

  const btnPos = (await send('Runtime.evaluate', {
    expression: `(() => {
      const r = id => { const b = document.getElementById(id).getBoundingClientRect(); return { x: Math.round(b.left + b.width/2), y: Math.round(b.top + b.height/2) }; };
      return { right: r('mob-btn-right'), gas: r('mob-btn-gas'), boost: r('mob-btn-boost') };
    })()`,
    returnByValue: true
  })).result.value;

  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: btnPos.boost.x, y: btnPos.boost.y, id: 2 }] });
  await sleep(80);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: btnPos.right.x, y: btnPos.right.y, id: 3 }, { x: btnPos.gas.x, y: btnPos.gas.y, id: 4 }]
  });
  await sleep(500);

  const mobileBtnsBoost = (await send('Runtime.evaluate', {
    expression: `({
      mode: window.__mobileDriveState.mode,
      drive: { ...window.__mobileDriveState },
      boostActive: window._app.world.boostEngine.isActive,
      speed: +window._app.world.robot.currentSpeed.toFixed(2)
    })`,
    returnByValue: true
  })).result.value;

  const snapBtns = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/prod_3_mobile_car_buttons_boost.png`, Buffer.from(snapBtns.data, 'base64'));
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  // Verify Mobile 4-Way Aim D-Pad actuation & zero UI overlap across layout modes
  const mobAimBefore = (await send('Runtime.evaluate', {
    expression: `({ yaw: window._app.world.camera._targetOrbitYaw, pitch: window._app.world.camera._targetOrbitPitch })`,
    returnByValue: true
  })).result.value;

  const aimPadRects = (await send('Runtime.evaluate', {
    expression: `(() => {
      const box = id => {
        const el = typeof id === 'string' ? document.querySelector(id) : id;
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      const overlaps = (a, b) => !!(a && b && a.width > 0 && b.width > 0 && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
      const aim = box('#mob-aim-dpad');
      const wpn = box('.tank-weapon-panel');
      const fire = box('#mob-btn-fire');
      const zoom = box('#mob-btn-scope');
      const sync = box('#mob-btn-center-turret');
      const boost = box('#mob-btn-boost');
      const pedals = box('#mob-car-pedals');
      const aimLeftBtn = box('#mob-aim-left');
      const aimUpBtn = box('#mob-aim-up');
      return {
        aim,
        aimLeftCenter: aimLeftBtn ? { x: Math.round(aimLeftBtn.left + aimLeftBtn.width/2), y: Math.round(aimLeftBtn.top + aimLeftBtn.height/2) } : null,
        aimUpCenter: aimUpBtn ? { x: Math.round(aimUpBtn.left + aimUpBtn.width/2), y: Math.round(aimUpBtn.top + aimUpBtn.height/2) } : null,
        overlapsWeapon: overlaps(aim, wpn),
        overlapsFire: overlaps(aim, fire),
        overlapsZoom: overlaps(aim, zoom),
        overlapsSync: overlaps(aim, sync),
        overlapsBoost: overlaps(aim, boost),
        overlapsPedals: overlaps(aim, pedals)
      };
    })()`,
    returnByValue: true
  })).result.value;

  // Trigger real pointerdown/up on #mob-aim-left via mouse/pointer dispatch to test aim D-Pad slew
  await send('Runtime.evaluate', {
    expression: `(() => {
      const pad = document.getElementById('mob-aim-dpad');
      const b = document.getElementById('mob-aim-left').getBoundingClientRect();
      pad.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, clientX: b.left + b.width/2, clientY: b.top + b.height/2, bubbles: true, cancelable: true }));
    })()`
  });
  await sleep(420);
  await send('Runtime.evaluate', {
    expression: `document.getElementById('mob-aim-dpad').dispatchEvent(new PointerEvent('pointerup', { pointerId: 11, bubbles: true }));`
  });

  const mobAimAfter = (await send('Runtime.evaluate', {
    expression: `({ yaw: window._app.world.camera._targetOrbitYaw, pitch: window._app.world.camera._targetOrbitPitch })`,
    returnByValue: true
  })).result.value;

  const snapMobAim = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${ARTIFACT_DIR}/prod_5_mobile_aim_dpad.png`, Buffer.from(snapMobAim.data, 'base64'));

  if (aimPadRects.overlapsWeapon || aimPadRects.overlapsFire || aimPadRects.overlapsZoom || aimPadRects.overlapsSync || aimPadRects.overlapsPedals) {
    throw new Error('Mobile Aim D-Pad overlaps HUD/action controls: ' + JSON.stringify(aimPadRects));
  }
  if (Math.abs(mobAimAfter.yaw - mobAimBefore.yaw) < 0.35) {
    throw new Error('Mobile 4-Way Aim D-Pad failed to slew turret yaw: ' + JSON.stringify({ mobAimBefore, mobAimAfter }));
  }

  console.log('[4/5] Mobile Results:', { rotateActive, boostAfterClick, mobileBtnsBoost, aimPadRects, mobAimBefore, mobAimAfter });
  console.log('[5/5] Errors:', { exceptions, consoleErrors });

  if (exceptions.length > 0 || consoleErrors.length > 0) {
    throw new Error('Runtime errors detected during production suite');
  }

  ws.close();
  chromeProc.kill();
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch {}
}

run().catch(e => {
  console.error('Suite failure:', e);
  try { fs.rmSync(TEMP_PROFILE, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
