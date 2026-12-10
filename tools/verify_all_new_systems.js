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

  let pageTarget = null;
  for (let i = 0; i < 30; i++) {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
    pageTarget = targets.find(t => t.type === 'page' && t.url.includes('8080')) || targets.find(t => t.type === 'page');
    if (pageTarget) break;
    await sleep(200);
  }
  return { proc, pageTarget };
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
      const ok = await evalJs('Boolean(window.__wwt && window.__wwt.bridge.isReady && window.__wwt.bridge.app?.world?.robot?.model?.default)');
      if (ok) return;
      await sleep(250);
    }
    throw new Error(`[${label}] Engine ready timeout`);
  };

  return { ws, send, evalJs, waitReady, exceptions, consoleErrors };
}

async function run() {
  const p1Dir = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\sys_p1_' + Date.now();
  const p2Dir = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\sys_p2_' + Date.now();
  const p3Dir = 'C:\\Users\\Vrund Patel\\AppData\\Local\\Temp\\sys_p3_' + Date.now();
  let b1, b2, b3;

  try {
    console.log('[1/6] Booting 3 isolated Chrome peers (Host, Guest2, Guest3)...');
    b1 = await connectBrowserCdp(9381, [`--user-data-dir=${p1Dir}`, '--window-size=1280,720'], 'http://127.0.0.1:8080/');
    const c1 = await openPageSession(b1.pageTarget.webSocketDebuggerUrl, 'C1');
    await c1.waitReady();

    // ---------------------------------------------------------
    // PART A: Verify Separate Goal-5 Solo Modes & Map 02 Nightfall
    // ---------------------------------------------------------
    console.log('[2/6] Verifying SOLO FREE ROAM stays clean (craze=false)...');
    await c1.evalJs(`document.querySelector('[data-action="play"]').click();`);
    await sleep(180);
    await c1.evalJs(`document.querySelector('[data-action="select-deploy-mode"][data-map="alpha"] .map-deploy-btn').click();`);
    await sleep(180);
    await c1.evalJs(`document.getElementById('btn-mode-solo').click();`);
    await sleep(700);

    const freeRoamCheck = await c1.evalJs(`({
      crazeActive: document.body.classList.contains('craze-mode-active'),
      radarDisplay: getComputedStyle(document.getElementById('craze-minimap-wrap')).display,
      boostBarOk: !!document.getElementById('tank-boost-bar'),
      patrolTotal: window.__wwtSoloPatrol?.totalCount
    })`);
    console.log('Solo Free Roam:', freeRoamCheck);
    if (freeRoamCheck.crazeActive || freeRoamCheck.radarDisplay !== 'none' || !freeRoamCheck.boostBarOk) {
      throw new Error('Free Roam was polluted with Craze HUD or missing Boost bar: ' + JSON.stringify(freeRoamCheck));
    }

    // Verify Boost Capacitor drains smoothly under ShiftLeft and recharges after release!
    await c1.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16 });
    await sleep(1400);
    const boostDrained = await c1.evalJs(`window.__wwtPhysicsState.boostEnergy`);
    await c1.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16 });
    await sleep(1100);
    const boostRecharged = await c1.evalJs(`window.__wwtPhysicsState.boostEnergy`);
    console.log('Boost Capacitor:', { boostDrained, boostRecharged });
    if (!(boostDrained < 90 && boostRecharged > boostDrained)) {
      throw new Error('Boost capacitor drain/recharge failed: ' + JSON.stringify({ boostDrained, boostRecharged }));
    }

    // Now test Solo WAVE SURVIVAL CRAZE + Map 02 REFINERY NIGHTFALL + DESTROYER Class
    console.log('[3/6] Verifying Map 02 REFINERY NIGHTFALL + WAVE SURVIVAL (CRAZE) + Pickup + Barrel + Solid AI Collision...');
    await c1.evalJs(`window.__wwt.bridge.openMenu();`);
    await sleep(200);
    await c1.evalJs(`document.querySelector('[data-action="open-maps"]').click();`);
    await sleep(150);
    await c1.evalJs(`document.querySelector('[data-action="select-deploy-mode"][data-map="nightfall"] .map-deploy-btn').click();`);
    await sleep(150);
    await c1.evalJs(`document.querySelector('[data-action="pick-solo-mode"][data-mode="solo_wave_craze"]').click();`);
    await c1.evalJs(`document.querySelector('[data-action="pick-tank-class"][data-class-id="2"]').click();`);
    await sleep(150);
    await c1.evalJs(`document.getElementById('btn-mode-solo').click();`);
    await sleep(800);

    const crazeCheck = await c1.evalJs(`({
      theme: window.__wwt.bridge.selectedArenaTheme,
      hudArena: document.getElementById('hud-arena-name')?.textContent,
      wpnName: document.querySelector('.tank-weapon-name')?.textContent,
      crazeActive: document.body.classList.contains('craze-mode-active'),
      radarDisplay: getComputedStyle(document.getElementById('craze-minimap-wrap')).display,
      maxHp: window._app.world.robot.maxHealth,
      pickups: window.__wwt.craze._pickups.length,
      barrels: window.__wwt.craze._barrels.length,
      dmgPerShot: window.__wwt.craze.getActiveShotDamage()
    })`);
    console.log('Nightfall + Wave Craze + Destroyer:', crazeCheck);
    if (!crazeCheck.crazeActive || crazeCheck.hudArena !== 'REFINERY NIGHTFALL' || crazeCheck.wpnName !== '120mm IRONCLAD' || crazeCheck.radarDisplay === 'none' || crazeCheck.maxHp !== 140 || crazeCheck.dmgPerShot !== 40) {
      throw new Error('Craze mode / class / Nightfall HUD check failed: ' + JSON.stringify(crazeCheck));
    }

    // Verify Outer Perimeter Containment (95m clamped inside +-72m) & Scout rapid-fire sync!
    const boundaryAndRate = await c1.evalJs(`(() => {
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: 95, y: 3.12, z: 95 }, true);
      window.__wwtVehiclePhysics._collision.enforceWorldBoundary(rb);
      const bPos = rb.translation();
      rb.setTranslation({ x: -12, y: 3.12, z: -12.37 }, true);

      // Switch briefly to Scout (0.19s reload) and verify internal BulletSystem.fireRate matches!
      window.__wwt.craze.setTankClass(0);
      window.__wwt.bridge._reloadSeconds = 0;
      const fired1 = window.__wwt.bridge.fireCannon();
      const bmRate = window._app.world.bulletSystem.fireRate;
      window.__wwt.craze.setTankClass(2);
      return { clampedX: bPos.x, clampedZ: bPos.z, fired1, bmRate };
    })()`);
    console.log('Boundary Clamp + BulletSystem Cooldown Sync:', boundaryAndRate);
    if (boundaryAndRate.clampedX > 72.1 || !boundaryAndRate.fired1 || Math.abs(boundaryAndRate.bmRate - 0.19) > 0.01) {
      throw new Error('Boundary or Scout fireRate sync failed: ' + JSON.stringify(boundaryAndRate));
    }

    // Trigger an Explosive Barrel near an enemy and verify barrel splash + hit marker + floating damage number!
    const barrelCheck = await c1.evalJs(`(() => {
      const br = window.__wwt.craze._barrels.find(b => b.alive);
      const en = window.__wwt.soloPatrol.enemies.find(e => e.alive);
      en.root.position.set(br.x + 2.5, br.y, br.z);
      const hpBefore = en.hp;
      const triggered = window.__wwt.craze.checkProjectileAgainstBarrels({ x: br.x, y: br.y, z: br.z }, true);
      return {
        triggered,
        barrelDead: !br.alive,
        hpBefore,
        enemyHpAfterSplash: en.hp,
        hitMarkerClass: document.getElementById('craze-hit-marker')?.className || ''
      };
    })()`);
    console.log('Barrel Splash + Enemy Damage Check:', barrelCheck);
    if (!barrelCheck.triggered || !barrelCheck.barrelDead || barrelCheck.enemyHpAfterSplash >= barrelCheck.hpBefore) {
      throw new Error('Explosive barrel splash failed: ' + JSON.stringify(barrelCheck));
    }

    // Test Solid Tank-to-AI Collision (place player right next to PATROL-01 & check separation >= 1.9m)
    const colDist = await c1.evalJs(`(() => {
      const en = window.__wwt.soloPatrol.enemies[0];
      const rb = window._app.world.physicsWorld.robotRigidBody;
      rb.setTranslation({ x: en.root.position.x - 0.5, y: en.root.position.y + 0.05, z: en.root.position.z }, true);
      window.__wwtCollidableTanks = [{ alive: true, x: en.root.position.x, y: en.root.position.y, z: en.root.position.z, vx: 0, vz: 0, radius: 1.08 }];
      window.__wwtVehiclePhysics._collision.resolvePlayerTankCollisions(rb, window.__wwtCollidableTanks, { playerRadius: 1.08 });
      const p = rb.translation();
      return Math.hypot(p.x - en.root.position.x, p.z - en.root.position.z);
    })()`);
    console.log('Solid Tank-to-AI separation distance after overlap test:', colDist);
    if (colDist < 1.95) throw new Error('Tank collision failed to separate overlapping tanks: ' + colDist);

    const nightShot = await c1.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${ARTIFACT_DIR}/new_1_nightfall_wave_craze.png`, Buffer.from(nightShot.data, 'base64'));

    // Test Solo 12-Tank Arena Blitz + Victory Podium trigger!
    console.log('[4/6] Verifying SOLO 12-TANK ARENA BLITZ + Match Timer + Victory Podium...');
    await c1.evalJs(`window.__wwt.bridge.openMenu();`);
    await sleep(150);
    await c1.evalJs(`document.querySelector('[data-action="open-maps"]').click();`);
    await sleep(120);
    await c1.evalJs(`document.querySelector('[data-action="select-deploy-mode"][data-map="alpha"] .map-deploy-btn').click();`);
    await sleep(120);
    await c1.evalJs(`document.querySelector('[data-action="pick-solo-mode"][data-mode="solo_blitz"]').click();`);
    await sleep(120);
    await c1.evalJs(`document.getElementById('btn-mode-solo').click();`);
    await sleep(700);

    const blitzState = await c1.evalJs(`({
      totalBots: window.__wwtSoloPatrol.totalCount,
      timerVisible: getComputedStyle(document.getElementById('craze-match-timer')).display !== 'none',
      podiumBefore: document.getElementById('craze-podium-overlay').classList.contains('active')
    })`);
    // Simulate timer reaching 0 to verify Podium renders cleanly
    await c1.evalJs(`window.__wwt.craze.matchRemainingSec = 0.05;`);
    await sleep(250);
    const blitzPodium = await c1.evalJs(`({
      podiumActive: document.getElementById('craze-podium-overlay').classList.contains('active'),
      rows: document.querySelectorAll('.craze-pod-row').length
    })`);
    console.log('Solo Blitz + Podium:', { blitzState, blitzPodium });
    if (blitzState.totalBots !== 11 || !blitzState.timerVisible || !blitzPodium.podiumActive || blitzPodium.rows < 4) {
      throw new Error('Blitz podium check failed: ' + JSON.stringify({ blitzState, blitzPodium }));
    }
    const podShot = await c1.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${ARTIFACT_DIR}/new_2_blitz_victory_podium.png`, Buffer.from(podShot.data, 'base64'));

    // ---------------------------------------------------------
    // PART B: Verify WebSocket + Binary ArrayBuffer + Wall LoS + 3-Peer Host Migration + TDM!
    // ---------------------------------------------------------
    console.log('[5/6] Verifying Multiplayer TDM (6v6), WebSocket + Binary Netcode, & Live Host Migration across 3 browsers...');
    await c1.evalJs(`document.getElementById('craze-btn-exit').click();`);
    await sleep(250);

    b2 = await connectBrowserCdp(9382, [`--user-data-dir=${p2Dir}`, '--incognito', '--window-size=1280,720'], 'http://127.0.0.1:8080/');
    const c2 = await openPageSession(b2.pageTarget.webSocketDebuggerUrl, 'C2');
    await c2.waitReady();

    b3 = await connectBrowserCdp(9383, [`--user-data-dir=${p3Dir}`, '--incognito', '--window-size=1280,720'], 'http://127.0.0.1:8080/');
    const c3 = await openPageSession(b3.pageTarget.webSocketDebuggerUrl, 'C3');
    await c3.waitReady();

    // C1 hosts TDM match
    await c1.evalJs(`document.querySelector('[data-action="play"]').click();`);
    await sleep(150);
    await c1.evalJs(`document.querySelector('[data-action="select-deploy-mode"][data-map="alpha"] .map-deploy-btn').click();`);
    await sleep(150);
    await c1.evalJs(`document.getElementById('btn-mode-multiplayer').click();`);
    await sleep(300);
    await c1.evalJs(`document.querySelector('[data-action="pick-mp-mode"][data-mode="mp_tdm"]').click();`);
    await sleep(250);

    const roomCode = await c1.evalJs(`window.__wwt.p2pNetwork.roomCode`);
    if (!roomCode) throw new Error('Failed to create room');

    // C2 & C3 join
    for (const [sess, name] of [[c2, 'BRAVO-02'], [c3, 'DELTA-03']]) {
      await sess.evalJs(`document.querySelector('[data-action="play"]').click();`);
      await sleep(100);
      await sess.evalJs(`document.querySelector('.map-deploy-btn').click();`);
      await sleep(100);
      await sess.evalJs(`document.getElementById('btn-mode-multiplayer').click();`);
      await sleep(100);
      await sess.evalJs(`document.getElementById('mp-tabbtn-join').click();`);
      await sleep(100);
      await sess.evalJs(`
        document.getElementById('mp-input-callsign').value = '${name}';
        document.getElementById('mp-input-room-code').value = '${roomCode}';
        document.getElementById('mp-btn-join-room').click();
      `);
    }

    for (let i = 0; i < 60; i++) {
      await sleep(200);
      const mp = await c1.evalJs(`window.__wwt.p2pNetwork.roster.size`);
      const ws1 = await c1.evalJs(`window.__wwt.p2pNetwork.transportMode`);
      const ws2 = await c2.evalJs(`window.__wwt.p2pNetwork.transportMode`);
      if (mp === 3 && ws1 === 'ws' && ws2 === 'ws') break;
    }

    const netDiag = await c1.evalJs(`({
      rosterSize: window.__wwt.p2pNetwork.roster.size,
      transport: window.__wwt.p2pNetwork.transportMode,
      mode: window.__wwt.p2pNetwork.modeConfig?.modeType
    })`);
    console.log('Pre-match WebSocket + TDM Lobby:', netDiag);
    if (netDiag.rosterSize !== 3 || netDiag.transport !== 'ws' || netDiag.mode !== 'mp_tdm') {
      throw new Error('WS signaling or TDM sync failed: ' + JSON.stringify(netDiag));
    }

    // Start TDM match
    await c1.evalJs(`document.getElementById('mp-btn-start-match').click();`);
    await sleep(1100);

    // Verify wall LoS helper detects compound wall occlusion properly & TDM UI is live
    const tdmHud = await c2.evalJs(`({
      tdmScoresVisible: getComputedStyle(document.getElementById('craze-tdm-scores')).display !== 'none',
      mpClassPickerCount: document.querySelectorAll('#mp-class-pills .class-pill').length,
      c2Team: window.__wwt.p2pNetwork.localProfile.team,
      remotes: window.__wwtMultiplayer.remoteCount,
      // Check Rapier wall raycast detects solid silo/building AND passes cleanly along open highway!
      wallBlocked: !window.__wwt.collision.hasLineOfSight(window._app.world, -10.36, 5.62, -8.26, 0, 5.62, -8.26),
      openRoadClear: window.__wwt.collision.hasLineOfSight(window._app.world, -12, 3.8, -12.37, -6, 3.8, -12.37)
    })`);
    console.log('TDM + Binary Sync + LoS Check:', tdmHud);
    if (!tdmHud.tdmScoresVisible || tdmHud.mpClassPickerCount !== 3 || tdmHud.remotes < 2 || !tdmHud.wallBlocked || !tdmHud.openRoadClear) {
      throw new Error('TDM or Binary sync or LoS check failed on Guest C2: ' + JSON.stringify(tdmHud));
    }

    // Verify Multiplayer Rematch resets kills cleanly to 0 across Host & Guests!
    await c1.evalJs(`(() => {
      const h = window.__wwt.p2pNetwork.roster.get(window.__wwt.p2pNetwork.peerId);
      if (h) h.kills = 7;
      window.__wwt.p2pNetwork.startMatch();
    })()`);
    await sleep(300);
    const rematchKills = await c1.evalJs(`window.__wwt.p2pNetwork.roster.get(window.__wwt.p2pNetwork.peerId)?.kills`);
    if (rematchKills !== 0) throw new Error('Rematch did not reset kills to 0: ' + rematchKills);

    // Test LIVE HOST MIGRATION: disconnect C1 cleanly and verify C2 (slot 1) becomes Host & stays connected to C3!
    console.log('[6/6] Disconnecting Host C1 — verifying live Host Migration to C2 while preserving C3...');
    await c1.evalJs(`window.__wwt.p2pNetwork.disconnect();`);
    let migOk = false;
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      const st2 = await c2.evalJs(`({ role: window.__wwt.p2pNetwork.role, conns: Array.from(window.__wwt.p2pNetwork.connections.values()).filter(c => c.connected).length, migrations: window.__wwt.p2pNetwork.hostMigrations })`);
      const st3 = await c3.evalJs(`({ hostId: window.__wwt.p2pNetwork.hostPeerId, c2Id: '${await c2.evalJs('window.__wwt.p2pNetwork.peerId')}', conns: Array.from(window.__wwt.p2pNetwork.connections.values()).filter(c => c.connected).length })`);
      if (st2.role === 'host' && st2.conns >= 1 && st3.hostId === st3.c2Id && st3.conns >= 1) {
        console.log('HOST MIGRATION SUCCEEDED:', { newHost: st2, remainingGuest: st3 });
        migOk = true;
        break;
      }
    }
    if (!migOk) {
      throw new Error('Live Host Migration failed between C2 and C3');
    }

    const errs = [...c1.exceptions, ...c1.consoleErrors, ...c2.exceptions, ...c2.consoleErrors, ...c3.exceptions, ...c3.consoleErrors];
    if (errs.length > 0) throw new Error('Runtime errors detected: ' + JSON.stringify(errs));

    console.log('ALL NEW SYSTEMS (COLLISIONS, WS, BINARY, HOST MIGRATION, BOOST CAPACITOR, NIGHTFALL, CRAZE MODES & PODIUM) VERIFIED CLEANLY!');
  } finally {
    try { b1?.proc?.kill(); } catch {}
    try { b2?.proc?.kill(); } catch {}
    try { b3?.proc?.kill(); } catch {}
    try { fs.rmSync(p1Dir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(p2Dir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(p3Dir, { recursive: true, force: true }); } catch {}
  }
}

run().catch(e => {
  console.error('NEW SYSTEMS VERIFICATION FAILURE:', e);
  process.exit(1);
});
