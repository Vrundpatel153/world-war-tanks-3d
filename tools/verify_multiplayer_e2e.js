import fs from 'fs';
import { spawn } from 'child_process';

const ARTIFACT_DIR = 'C:\\Users\\Vrund Patel\\.gemini\\antigravity\\brain\\872b1927-4373-40e0-8876-e950842c0100';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function connectBrowserCdp(port, args, initialUrl) {
  const proc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    `--remote-debugging-port=${port}`,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    '--use-angle=d3d11',
    '--enable-gpu-rasterization',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    ...args,
    initialUrl
  ], { stdio: 'ignore' });

  let browserWsUrl = null;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    try {
      const ver = await fetch(`http://127.0.0.1:${port}/json/version`).then(r => r.json());
      if (ver?.webSocketDebuggerUrl) {
        browserWsUrl = ver.webSocketDebuggerUrl;
        break;
      }
    } catch {}
  }
  if (!browserWsUrl) throw new Error(`Chrome port ${port} failed to start`);

  const bWs = new WebSocket(browserWsUrl);
  await new Promise(res => bWs.addEventListener('open', res));
  let bId = 1;
  const bSend = (method, params = {}) => new Promise((res, rej) => {
    const cid = bId++;
    const fn = ev => {
      const m = JSON.parse(ev.data);
      if (m.id === cid) {
        bWs.removeEventListener('message', fn);
        m.error ? rej(new Error(m.error.message)) : res(m.result);
      }
    };
    bWs.addEventListener('message', fn);
    bWs.send(JSON.stringify({ id: cid, method, params }));
  });

  // Get first page target
  let pageTarget = null;
  for (let i = 0; i < 30; i++) {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
    pageTarget = targets.find(t => t.type === 'page' && t.url.includes('8080')) || targets.find(t => t.type === 'page');
    if (pageTarget) break;
    await sleep(200);
  }

  return { proc, bWs, bSend, pageTarget };
}

async function openPageSession(wsUrl, label) {
  const ws = new WebSocket(wsUrl);
  await new Promise(res => ws.addEventListener('open', res));
  let cid = 1;
  const exceptions = [];
  const consoleErrors = [];
  const pending = new Map();

  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(`[${label}] ${m.error.message}`)) : res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      exceptions.push(`[${label}] ${m.params.exceptionDetails.text}`);
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push(`[${label}] ${m.params.args.map(a => a.value || a.description).join(' ')}`);
    }
  });

  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = cid++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Runtime.enable');
  await send('Page.enable');

  const evalJs = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r?.exceptionDetails) {
      throw new Error(`[${label}] Eval error: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    }
    return r?.result?.value;
  };

  const waitReady = async () => {
    for (let i = 0; i < 240; i++) {
      if (exceptions.length > 0 || consoleErrors.length > 0) {
        throw new Error(`[${label}] Runtime error during boot: ${JSON.stringify({ exceptions, consoleErrors })}`);
      }
      const ok = await evalJs('Boolean(window.__wwt && window.__wwt.bridge.isReady && window.__wwt.bridge.app?.world?.robot?.model?.default)');
      if (ok) return;
      await sleep(250);
    }
    const diag = await evalJs('({ href: location.href, hasWwt: !!window.__wwt, ready: window.__wwt?.bridge?.isReady, hasApp: !!window._app, bootTxt: document.getElementById("ww-boot-status-text")?.textContent })');
    throw new Error(`[${label}] Timed out waiting for 3D engine boot: ` + JSON.stringify(diag));
  };

  return { ws, send, evalJs, waitReady, exceptions, consoleErrors };
}

async function run() {
  const hostProfile = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\mp_host_' + Date.now();
  const incogProfile = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\mp_incog_' + Date.now();

  let hostBrowser = null;
  let incogBrowser = null;
  const extraSessions = [];

  try {
    console.log('[1/6] Launching Original Browser (Host) + Incognito Browser (Guest)...');
    hostBrowser = await connectBrowserCdp(9371, [`--user-data-dir=${hostProfile}`, '--window-size=1280,720'], 'http://127.0.0.1:8080/');
    const host = await openPageSession(hostBrowser.pageTarget.webSocketDebuggerUrl, 'HOST');
    await host.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await host.waitReady();

    incogBrowser = await connectBrowserCdp(9372, [`--user-data-dir=${incogProfile}`, '--incognito', '--window-size=1280,720'], 'http://127.0.0.1:8080/');
    const incog = await openPageSession(incogBrowser.pageTarget.webSocketDebuggerUrl, 'INCOG');
    await incog.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await incog.waitReady();
    await sleep(300);

    // Phase 1: Verify Menu Flow -> Current Map asks SOLO vs MULTIPLAYER
    console.log('[2/6] Verifying Map Click -> SOLO vs MULTIPLAYER selection & Live WebRTC Room...');
    await host.evalJs(`document.querySelector('[data-action="play"]').click();`);
    await sleep(220);
    await host.evalJs(`document.querySelector('.map-deploy-btn').click();`);
    await sleep(220);

    const deployModalVisible = await host.evalJs(`({
      modalActive: document.getElementById('modal-deploy-mode')?.classList.contains('active'),
      hasSoloBtn: !!document.getElementById('btn-mode-solo'),
      hasMpBtn: !!document.getElementById('btn-mode-multiplayer')
    })`);
    if (!deployModalVisible.modalActive || !deployModalVisible.hasSoloBtn || !deployModalVisible.hasMpBtn) {
      throw new Error('Deployment mode chooser did not open with Solo & Multiplayer buttons');
    }

    const snapMode = await host.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${ARTIFACT_DIR}/mp_1_solo_or_multi_modal.png`, Buffer.from(snapMode.data, 'base64'));

    // Host clicks Multiplayer -> picks Color 1 (Crimson Fury) & Callsign HOST-ALPHA -> generates Room Code
    await host.evalJs(`document.getElementById('btn-mode-multiplayer').click();`);
    await sleep(350);
    await host.evalJs(`(() => {
      const inp = document.getElementById('mp-input-callsign');
      inp.value = 'HOST-ALPHA';
      inp.dispatchEvent(new Event('change'));
      document.querySelector('.mp-swatch-btn[data-color-id="1"]').click();
    })()`);
    await sleep(250);

    const hostRoomCode = await host.evalJs(`document.getElementById('mp-host-room-code')?.textContent?.trim()`);
    if (!hostRoomCode || hostRoomCode.includes('-') || hostRoomCode.length < 4) {
      throw new Error('Host failed to create valid Room Code: ' + hostRoomCode);
    }

    // Incognito opens Multiplayer -> JOIN BY CODE -> enters Host Room Code -> connects live WebRTC P2P!
    await incog.evalJs(`document.querySelector('[data-action="play"]').click();`);
    await sleep(200);
    await incog.evalJs(`document.querySelector('.map-deploy-btn').click();`);
    await sleep(200);
    await incog.evalJs(`document.getElementById('btn-mode-multiplayer').click();`);
    await sleep(250);
    await incog.evalJs(`document.getElementById('mp-tabbtn-join').click();`);
    await sleep(200);
    await incog.evalJs(`(() => {
      const ci = document.getElementById('mp-input-callsign');
      ci.value = 'INCOG-BETA';
      ci.dispatchEvent(new Event('change'));
      document.querySelector('.mp-swatch-btn[data-color-id="4"]').click();
      document.getElementById('mp-input-room-code').value = '${hostRoomCode}';
      document.getElementById('mp-btn-join-room').click();
    })()`);

    // Wait for WebRTC DataChannel handshake between Original Chrome & Incognito Chrome!
    let connected = false;
    for (let i = 0; i < 40; i++) {
      await sleep(200);
      const st = await incog.evalJs(`window.__wwt.p2pNetwork.status`);
      const hCount = await host.evalJs(`window.__wwt.p2pNetwork.roster.size`);
      const hConn = await host.evalJs(`Array.from(window.__wwt.p2pNetwork.connections.values()).filter(c => c.connected).length`);
      if (st === 'connected' && hCount === 2 && hConn === 1) {
        connected = true;
        break;
      }
    }
    if (!connected) throw new Error('WebRTC DataChannel failed to connect between Original & Incognito');

    const snapLobby = await host.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${ARTIFACT_DIR}/mp_2_host_and_incog_lobby.png`, Buffer.from(snapLobby.data, 'base64'));

    // Phase 2: Deploy Both Simultaneously & Verify Colors, Health Bars, Simultaneous Driving & Destruction
    console.log('[3/6] Deploying Host & Incognito simultaneously & testing live PvP destruction...');
    await host.evalJs(`document.getElementById('mp-btn-start-match').click();`);
    await sleep(1000);

    const deployState = await Promise.all([
      host.evalJs(`window.__wwtMultiplayer`),
      incog.evalJs(`window.__wwtMultiplayer`)
    ]);
    if (!deployState[0]?.active || !deployState[1]?.active || deployState[0].remoteCount !== 1 || deployState[1].remoteCount !== 1) {
      throw new Error('Both tanks did not deploy and render each other simultaneously: ' + JSON.stringify(deployState));
    }
    if (deployState[0].localColorId === deployState[1].localColorId) {
      throw new Error('Tank colors collided identically: ' + JSON.stringify(deployState));
    }

    // Drive Incognito briefly & test boost + move right in front of Host so we can duel cleanly in view!
    await incog.evalJs(`(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -7.5, y: 3.14, z: -12.37 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
    })()`);
    await host.evalJs(`(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -13.5, y: 3.14, z: -12.37 }, true);
      rb.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      // Aim Host camera & turret cleanly toward +X (-13.5 -> -7.5)
      window._app.world.camera._targetOrbitYaw = -Math.PI * 0.5;
      window._app.world.camera._orbitYaw = -Math.PI * 0.5;
      window._app.world.camera._targetOrbitPitch = 0.17;
      window._app.world.camera._orbitPitch = 0.17;
    })()`);
    await incog.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ShiftLeft', key: 'Shift' });
    await incog.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
    await sleep(280);
    await incog.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
    await incog.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift' });

    // Halt Incognito cleanly at (-8.5, 3.14, -12.37), wait for synced position, then fire 4 Host shots -> 75, 50, 25, 0!
    await incog.evalJs(`(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -8.5, y: 3.14, z: -12.37 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
      if (window.__wwtVehiclePhysics?.state) {
        window.__wwtVehiclePhysics.state.forwardSpeed = 0;
        window.__wwtVehiclePhysics.state.prevForwardSpeed = 0;
        window.__wwtVehiclePhysics.state.throttle = 0;
      }
    })()`);
    await sleep(500);

    const hpHistory = [];
    for (let shot = 1; shot <= 4; shot++) {
      // Aim Host directly at Incognito's synced center and fire real player cannon!
      await host.evalJs(`(() => {
        const w = window._app.world;
        const rb = w.physicsWorld.robotRigidBody;
        const hp = rb.translation();
        const remote = window.__wwt.mpArena.remoteTanks.values().next().value;
        const rx = remote ? remote.root.position.x : -8.5;
        const ry = remote ? remote.root.position.y + 0.65 : 3.7;
        const rz = remote ? remote.root.position.z : -12.37;
        const tp = w.robot.tempUp.clone().set(rx, ry, rz);
        const orig = w.robot.tempUp.clone().set(hp.x + 1.0, hp.y + 0.78, hp.z);
        const dir = tp.sub(orig).normalize();
        w.bulletSystem.initBulletParticle(orig, dir);
      })()`);
      await sleep(480);
      const incHp = await incog.evalJs(`({ hp: window.__wwtMultiplayer.localHp, alive: window.__wwtMultiplayer.localAlive, hudArmor: document.getElementById('tank-armor-txt')?.textContent })`);
      hpHistory.push(incHp);
      if (shot === 2) {
        const snapMid = await host.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(`${ARTIFACT_DIR}/mp_3_live_battle_host.png`, Buffer.from(snapMid.data, 'base64'));
        const snapInc = await incog.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(`${ARTIFACT_DIR}/mp_4_incognito_pov.png`, Buffer.from(snapInc.data, 'base64'));
      }
    }

    console.log('[4/6] Combat Damage Progression on Incognito Tank:', hpHistory);
    if (hpHistory[0].hp >= 100 || hpHistory[3].hp !== 0 || hpHistory[3].alive !== false) {
      throw new Error('Combat destruction verification failed: ' + JSON.stringify(hpHistory));
    }

    // Verify Incognito respawns back to 100 HP cleanly
    await sleep(3400);
    const afterRespawn = await incog.evalJs(`({ hp: window.__wwtMultiplayer.localHp, alive: window.__wwtMultiplayer.localAlive })`);
    if (afterRespawn.hp !== 100 || !afterRespawn.alive) {
      throw new Error('Respawn failed: ' + JSON.stringify(afterRespawn));
    }

    // Phase 3: Scale Up to 12 SIMULTANEOUS TANKS IN THE SAME ROOM!
    console.log('[5/6] Connecting 10 more isolated peer tabs via WebRTC P2P to reach 12 / 12 TANKS...');
    for (let k = 2; k < 12; k++) {
      const { browserContextId } = await incogBrowser.bSend('Target.createBrowserContext');
      const { targetId } = await incogBrowser.bSend('Target.createTarget', {
        url: `http://127.0.0.1:8080/tools/swarm_peer.html?room=${hostRoomCode}&slot=${k}&color=${k % 12}&name=ALPHA-${String(k + 1).padStart(2, '0')}`,
        browserContextId
      });
      const targets = await fetch('http://127.0.0.1:9372/json/list').then(r => r.json());
      const tInfo = targets.find(t => t.id === targetId);
      if (!tInfo) throw new Error('Missing target for peer ' + k);
      const sess = await openPageSession(tInfo.webSocketDebuggerUrl, `PEER_${k}`);
      extraSessions.push({ sess, browserContextId });
      await sleep(120);
    }

    // Wait for all 12 tanks to connect via WebRTC P2P and appear live in Host's 3D Arena!
    let fullRoom = null;
    for (let i = 0; i < 80; i++) {
      await sleep(250);
      const mp = await host.evalJs(`window.__wwtMultiplayer`);
      if (mp.playerCount === 12 && mp.connectedPeers === 11 && mp.remoteCount === 11) {
        fullRoom = mp;
        break;
      }
    }
    if (!fullRoom) {
      const diag = await host.evalJs(`window.__wwtMultiplayer`);
      throw new Error('Did not reach 12/12 P2P tanks live: ' + JSON.stringify(diag));
    }

    // Position Host overlooking crossroads and cluster peers cleanly in central street view for 12-tank frame!
    await host.evalJs(`(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: -16.5, y: 3.14, z: -12.37 }, true);
      window._app.world.camera._targetOrbitYaw = -1.62;
      window._app.world.camera._orbitYaw = -1.62;
      window._app.world.camera._targetOrbitPitch = 0.34;
      window._app.world.camera._orbitPitch = 0.34;
      window._app.world.camera._userZoomDrive = 9.5;
    })()`);
    // Wait briefly so all 11 remotes render smoothly around their live lanes
    await sleep(900);

    const snap12 = await host.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${ARTIFACT_DIR}/mp_5_twelve_tanks_battle.png`, Buffer.from(snap12.data, 'base64'));

    // Test Alt -> Type -> Enter Live P2P Chat across Original Chrome -> Incognito Chrome!
    await host.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'AltLeft', key: 'Alt', windowsVirtualKeyCode: 18 });
    await host.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'AltLeft', key: 'Alt', windowsVirtualKeyCode: 18 });
    await sleep(100);
    await host.send('Input.insertText', { text: 'SQUAD ATTACK ALPHA!' });
    await host.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
    await host.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
    await sleep(300);

    const incogChatText = await incog.evalJs(`document.getElementById('ww-chat-log')?.textContent || ''`);
    if (!incogChatText.includes('SQUAD ATTACK ALPHA!')) {
      throw new Error('P2P chat message did not arrive in Incognito Chrome: ' + incogChatText);
    }

    // Open live Scoreboard [TAB] and verify all 12 entries + colors render
    await host.evalJs(`window.__wwt.mpArena.setScoreboardVisible(true);`);
    await sleep(250);
    const sbRows = await host.evalJs(`document.querySelectorAll('#mp-scoreboard-rows .mp-sb-row').length`);
    const snapSb = await host.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${ARTIFACT_DIR}/mp_6_twelve_tanks_scoreboard.png`, Buffer.from(snapSb.data, 'base64'));

    const distinctCount = new Set([fullRoom.localColorId, ...fullRoom.remotes.map(r => r.colorId)]).size;
    console.log('[6/6] FULL 12-TANK WEBRTC P2P RESULTS:', {
      hostRoomCode,
      playerCount: fullRoom.playerCount,
      connectedPeers: fullRoom.connectedPeers,
      remoteCount: fullRoom.remoteCount,
      scoreboardRows: sbRows,
      distinctColors: distinctCount,
      afterRespawn
    });

    if (sbRows !== 12) throw new Error('Expected 12 rows on scoreboard, got ' + sbRows);
    if (distinctCount !== 12) throw new Error('Expected 12 distinct tank liveries, got ' + distinctCount);

    const allErrs = [...host.exceptions, ...host.consoleErrors, ...incog.exceptions, ...incog.consoleErrors];
    for (const ex of extraSessions) {
      allErrs.push(...ex.sess.exceptions, ...ex.sess.consoleErrors);
    }
    if (allErrs.length > 0) {
      throw new Error('Runtime errors in multiplayer E2E: ' + JSON.stringify(allErrs));
    }

    console.log('ALL MULTIPLAYER ORIGINAL + INCOGNITO + 12-TANK E2E CHECKS PASSED CLEANLY!');
  } finally {
    try { hostBrowser?.bWs?.close(); } catch {}
    try { incogBrowser?.bWs?.close(); } catch {}
    try { hostBrowser?.proc?.kill(); } catch {}
    try { incogBrowser?.proc?.kill(); } catch {}
    try { fs.rmSync(hostProfile, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(incogProfile, { recursive: true, force: true }); } catch {}
  }
}

run().catch(e => {
  console.error('MULTIPLAYER E2E FAILURE:', e);
  process.exit(1);
});
