import puppeteer from 'puppeteer';
import fs from 'fs';

async function run() {
  console.log('Launching test browser on isolated port 9346...');
  const browser = await puppeteer.launch({
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-gpu-watchdog',
      '--use-gl=angle',
      '--use-angle=d3d11',
      '--remote-debugging-port=9346'
    ],
    defaultViewport: { width: 1280, height: 720 }
  });

  const page = await browser.newPage();

  page.on('console', msg => {
    const text = msg.text();
    if (text.includes('FPS') || text.includes('ERROR') || text.includes('WARN')) {
      console.log('[BROWSER]', text);
    }
  });

  console.log('Navigating to http://localhost:8080/ ...');
  await page.goto('http://localhost:8080/', { waitUntil: 'domcontentloaded' });

  // Wait for game to initialize
  await new Promise(r => setTimeout(r, 4000));

  // Dismiss intro modal
  await page.evaluate(() => {
    const btn = document.querySelector('.startup-intro__enter') || document.querySelector('#intro-overlay button') || document.querySelector('.menu-modal-overlay button');
    if (btn) btn.click();
    const intro = document.getElementById('intro-overlay');
    if (intro) intro.style.display = 'none';
  });

  await new Promise(r => setTimeout(r, 2000));

  // Check initial state
  const state = await page.evaluate(() => {
    const app = window._app;
    return {
      hasApp: !!app,
      hasWorld: !!(app && app.world),
      hasRobot: !!(app && app.world && app.world.robot),
      hasTurret: !!(app && app.world && app.world.mechanism && app.world.mechanism.turret),
      shadowEnabled: !!(app && app.renderer && app.renderer.shadowMap && app.renderer.shadowMap.enabled),
      pixelRatio: app && app.renderer ? app.renderer.getPixelRatio() : null,
      settings: window._gameSettings
    };
  });
  console.log('Game state:', JSON.stringify(state, null, 2));

  // Test 1: Record 60 frames of stationary FPS
  console.log('Measuring stationary FPS for 60 frames...');
  const fpsStationary = await page.evaluate(async () => {
    return new Promise(resolve => {
      let count = 0;
      let start = performance.now();
      function step() {
        count++;
        if (count >= 60) {
          let elapsed = performance.now() - start;
          resolve({ fps: Math.round((count * 1000) / elapsed), elapsed });
        } else {
          requestAnimationFrame(step);
        }
      }
      requestAnimationFrame(step);
    });
  });
  console.log('Stationary FPS:', fpsStationary);

  // Test 2: Drive with 'KeyW' and rotate mouse, measuring FPS and checking turret angle
  console.log('Driving with KeyW and rotating camera...');
  await page.keyboard.down('KeyW');

  // Move mouse
  for (let i = 0; i < 20; i++) {
    await page.mouse.move(400 + i * 20, 300);
    await new Promise(r => setTimeout(r, 50));
  }

  const fpsMoving = await page.evaluate(async () => {
    return new Promise(resolve => {
      let count = 0;
      let start = performance.now();
      let frametimes = [];
      let last = performance.now();
      function step() {
        count++;
        let now = performance.now();
        frametimes.push(now - last);
        last = now;
        if (count >= 60) {
          let elapsed = now - start;
          frametimes.sort((a,b) => a - b);
          let p99 = frametimes[Math.floor(frametimes.length * 0.99)];
          resolve({
            fps: Math.round((count * 1000) / elapsed),
            minFps: Math.round(1000 / frametimes[frametimes.length - 1]),
            p99Ms: p99.toFixed(2),
            maxMs: frametimes[frametimes.length - 1].toFixed(2)
          });
        } else {
          requestAnimationFrame(step);
        }
      }
      requestAnimationFrame(step);
    });
  });
  console.log('Moving FPS benchmark:', fpsMoving);

  await page.keyboard.up('KeyW');

  // Capture screenshot of turret and tank
  await page.screenshot({ path: 'test_turret_aim.png' });
  console.log('Screenshot saved to test_turret_aim.png');

  // Check turret rotation angles vs camera
  const angles = await page.evaluate(() => {
    const m = window._app && window._app.world ? window._app.world.mechanism : null;
    const c = window._app ? window._app.camera : null;
    if (!m || !c) return null;
    return {
      turretYaw: m.turret ? m.turret.rotation.y : null,
      turretPos: m.turretPos,
      aimDir: m.aimDir,
      intersectPoint: m.intersectPoint,
      orbitYaw: c._orbitYaw,
      orbitPitch: c._orbitPitch
    };
  });
  console.log('Angles and vectors:', JSON.stringify(angles, null, 2));

  await browser.close();
  console.log('Test completed.');
}

run().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
