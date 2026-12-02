import fs from 'fs';

console.log('--- 1. Updating assets/B1Nq4Kq6.js ---');
let b1 = fs.readFileSync('assets/B1Nq4Kq6.js', 'utf8');

// A. Clean up handlePointerVisual
const pointerVisualStart = 'handlePointerVisual(e,t){';
const pointerVisualEnd = '}handleTouchVisual(e,t){';

const idxStart = b1.indexOf(pointerVisualStart);
const idxEnd = b1.indexOf(pointerVisualEnd);

if (idxStart === -1 || idxEnd === -1) {
  console.error('ERROR: Could not locate handlePointerVisual in assets/B1Nq4Kq6.js');
  process.exit(1);
}

const newHandlePointerVisual = `handlePointerVisual(e,t){
  // 1. Crosshair NDC: screen center (0, 0) when pointer-locked, or mouse position when free
  let isLocked = !!document.pointerLockElement;
  let aimNDC = isLocked ? { x: 0, y: 0 } : (e && e.mouse ? e.mouse : { x: 0, y: 0 });

  // 2. High-performance, rock-solid 3D target point calculation
  let hitPoint = null;
  if(this.camera && this.camera.instance){
    let camInstance = this.camera.instance;
    this.rayCaster.setFromCamera(aimNDC, camInstance);
    let ray = this.rayCaster.ray;

    this.turret.getWorldPosition(this.turretPos);
    this.cameraForward = this.cameraForward || new V();
    camInstance.getWorldDirection(this.cameraForward);

    // Compute horizontal forward direction of camera
    let camFwdX = this.cameraForward.x;
    let camFwdZ = this.cameraForward.z;
    let camFwdLen = Math.hypot(camFwdX, camFwdZ) || 1.0;
    camFwdX /= camFwdLen;
    camFwdZ /= camFwdLen;

    // Step A: Fast check against active enemy tanks in front of player
    let enemyMgr = this.world && this.world.enemyManager;
    if(enemyMgr && enemyMgr.enemies){
      let closestDist = Infinity;
      for(let i = 0; i < enemyMgr.enemies.length; i++){
        let en = enemyMgr.enemies[i];
        if(en.isActive && en.health > 0 && en.mesh){
          let hits = this.rayCaster.intersectObject(en.mesh, true);
          if(hits.length > 0 && hits[0].distance < closestDist){
            let toHitX = hits[0].point.x - this.turretPos.x;
            let toHitZ = hits[0].point.z - this.turretPos.z;
            if(toHitX * camFwdX + toHitZ * camFwdZ > 1.5){
              closestDist = hits[0].distance;
              hitPoint = hits[0].point.clone();
            }
          }
        }
      }
    }

    // Step B: Ground plane intersection (only if in front of the tank along camera look)
    if(!hitPoint){
      let groundY = (this.turretPos.y > 4.0) ? (this.turretPos.y - 1.0) : 0.0;
      this.groundPlane.constant = -groundY;
      if(ray.intersectPlane(this.groundPlane, this.intersectPoint)){
        let toHitX = this.intersectPoint.x - this.turretPos.x;
        let toHitZ = this.intersectPoint.z - this.turretPos.z;
        let forwardProj = toHitX * camFwdX + toHitZ * camFwdZ;
        if(forwardProj > 2.0){
          hitPoint = this.intersectPoint.clone();
        }
      }
    }

    // Step C: Horizon projection fallback - ALWAYS forward in camera look direction (never backwards!)
    if(!hitPoint){
      hitPoint = this.turretPos.clone();
      hitPoint.x += camFwdX * 80.0;
      hitPoint.z += camFwdZ * 80.0;
      hitPoint.y = (this.turretPos.y > 4.0) ? (this.turretPos.y - 1.0) : 0.0;
    }
  }

  // 3. Store target point for BulletSystem precision shooting
  if(hitPoint){
    this.currentAimTargetPoint = hitPoint;
    if(this.world) this.world.crosshairWorldTarget = hitPoint;
    if(this.robotInstance) this.robotInstance.crosshairWorldTarget = hitPoint;
  }

  // 4. TURRET TRACKING: Turret ALWAYS aims directly at target point in front with zero latency!
  if(hitPoint){
    this.turret.getWorldPosition(this.turretPos);
    this.aimDir.set(hitPoint.x - this.turretPos.x, 0, hitPoint.z - this.turretPos.z);
    if(this.aimDir.lengthSq() > this.aimLengthEpsilon){
      this.aimDir.normalize();
      let n = this.getTurretTargetQuat(this.aimDir);
      this.applyTurretAim(n, t);
    }

    // Barrel pitch: align elevation / depression with the 3D target point
    if(this.robotInstance && this.robotInstance.model && this.robotInstance.model.barrel){
      let horizDist = Math.hypot(hitPoint.x - this.turretPos.x, hitPoint.z - this.turretPos.z);
      let dy = hitPoint.y - this.turretPos.y;
      let targetPitch = Math.atan2(dy, Math.max(1.0, horizDist));
      let clampedPitch = Math.max(-0.24, Math.min(0.44, targetPitch));
      let barrel = this.robotInstance.model.barrel;
      barrel.rotation.z += (clampedPitch - barrel.rotation.z) * Math.min(1.0, t * 140.0);
    }
  }

  this.aimRaycastAccumulator += t;
  this.aimRaycastAccumulator >= .02 && (this.aimRaycastAccumulator = 0, this.handleAiming(this.rayCaster));
}`;

b1 = b1.substring(0, idxStart) + newHandlePointerVisual + b1.substring(idxEnd);
console.log('SUCCESS: replaced handlePointerVisual');

// B. Clean up getTurretTargetQuat - Remove turretManualOffset completely
const targetQuatSearch = 'getTurretTargetQuat(e){';
const idxQuat = b1.indexOf(targetQuatSearch);
if (idxQuat !== -1) {
  const quatEnd = b1.indexOf('}applyTurretAim(', idxQuat);
  const cleanQuatCode = `getTurretTargetQuat(e){(this.turret.parent||this.robotInstance.model.object3D).getWorldQuaternion(this.rootWorldQuat),this.rootInverse.copy(this.rootWorldQuat).invert(),this.localAimDir.copy(e).applyQuaternion(this.rootInverse);let t=Math.atan2(-this.localAimDir.z,this.localAimDir.x);return this.targetTurretQuat.setFromAxisAngle(this.yAxis,t),this.targetTurretQuat}`;
  b1 = b1.substring(0, idxQuat) + cleanQuatCode + b1.substring(quatEnd);
  console.log('SUCCESS: cleaned getTurretTargetQuat (removed manual offset)');
}

// C. Responsive applyTurretAim
const targetApplySearch = 'applyTurretAim(e,t){';
const idxApply = b1.indexOf(targetApplySearch);
if (idxApply !== -1) {
  const applyEnd = b1.indexOf('}getCurrentGuideDirection(){', idxApply);
  const cleanApplyCode = `applyTurretAim(e,t){if(this.turret.userData.aimQuat||(this.turret.userData.aimQuat=this.turret.quaternion.clone()),e){let n=120.0,r=Math.min(1.0,1-Math.exp(-n*t));this.turret.userData.aimQuat.slerp(e,r)}let n=this.turret.userData.recoilTiltZ||0;this.tiltQuat.setFromAxisAngle(this.zAxis,n),this.turret.quaternion.copy(this.turret.userData.aimQuat).multiply(this.tiltQuat)}`;
  b1 = b1.substring(0, idxApply) + cleanApplyCode + b1.substring(applyEnd);
  console.log('SUCCESS: updated applyTurretAim with 120.0 responsiveness');
}

fs.writeFileSync('assets/B1Nq4Kq6.js', b1, 'utf8');
console.log('assets/B1Nq4Kq6.js saved.');

console.log('\n--- 2. Updating index.html ---');
let html = fs.readFileSync('index.html', 'utf8');

// A. Storage migration
const searchStorage = 'const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);';
const idxStorage = html.indexOf(searchStorage);
if (idxStorage !== -1) {
  const storageEnd = html.indexOf('window._gameSettings = currentSettings;', idxStorage);
  const newStorageCode = `const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (!parsed || parsed.v60fps !== 'v3.5' || parsed.shadowQuality !== 'off' || parsed.bloomStrength > 0.05) {
            // Force clean 60 FPS HD profile and migrate
            currentSettings = { ...defaultSettings, v60fps: 'v3.5' };
            localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(currentSettings));
          } else {
            currentSettings = { ...defaultSettings, ...parsed };
          }
        }
      } catch(e) {}
      `;
  html = html.substring(0, idxStorage) + newStorageCode + html.substring(storageEnd);
  console.log('SUCCESS: updated settings storage migration');
}

// B. Presets: Ensure shadowQuality is always 'off'
html = html.replace("currentSettings.shadowQuality = 'low';", "currentSettings.shadowQuality = 'off';");
html = html.replace("currentSettings.shadowQuality = 'med';", "currentSettings.shadowQuality = 'off';");
html = html.replace(/currentSettings\.shadowQuality = 'ultra';/g, "currentSettings.shadowQuality = 'off';");
html = html.replace("currentSettings.bloomStrength = 0.3;", "currentSettings.bloomStrength = 0.0;");
html = html.replace("currentSettings.bloomStrength = 0.6;", "currentSettings.bloomStrength = 0.0;");
html = html.replace("currentSettings.bloomStrength = 0.8;", "currentSettings.bloomStrength = 0.0;");
console.log('SUCCESS: updated presets to lock shadowQuality off and bloom 0.0');

// C. UI active classes in HTML
html = html.replace('id="btn-shadow-ultra" onclick="window.setShadowQuality(\'ultra\')">ULTRA (2048px)</button>', 'id="btn-shadow-ultra" onclick="window.setShadowQuality(\'ultra\')">ULTRA (2048px)</button>');
html = html.replace('<button class="opt-btn" id="btn-shadow-off"', '<button class="opt-btn active" id="btn-shadow-off"');
html = html.replace('<button class="opt-btn active" id="btn-shadow-ultra"', '<button class="opt-btn" id="btn-shadow-ultra"');
console.log('SUCCESS: set btn-shadow-off as active in UI');

// D. Always keep app.renderer.shadowMap.enabled = false in applyAllSettings
const searchShadowApply = 'if (app.renderer && app.renderer.shadowMap) {';
const idxShadowApply = html.indexOf(searchShadowApply);
if (idxShadowApply !== -1) {
  const shadowApplyEnd = html.indexOf('// 3. Bloom', idxShadowApply);
  const newShadowApply = `if (app.renderer && app.renderer.shadowMap) {
          try {
            app.renderer.shadowMap.enabled = false;
            app.renderer.shadowMap.autoUpdate = false;
          } catch(e) {}
        }

        `;
  html = html.substring(0, idxShadowApply) + newShadowApply + html.substring(shadowApplyEnd);
  console.log('SUCCESS: locked renderer.shadowMap to false in applyAllSettings');
}

// E. Prevent accidental shooting when clicking UI buttons
const searchMousedown = "window.addEventListener('mousedown', function (e) {";
const idxMousedown = html.indexOf(searchMousedown);
if (idxMousedown !== -1) {
  const mousedownEnd = html.indexOf('});', idxMousedown) + 3;
  const newMousedown = `window.addEventListener('mousedown', function (e) {
        if (window.isGameMenuOpen) return;
        if (e.target && e.target.closest('button, a, input, select, textarea, .game-home-screen, .menu-modal-overlay, .game-command-deck, .tactical-spec-card, #settings-modal, #hud-modal-layer')) return;
        if (e.button === 0) {
          if (reloadTimer <= 0) {
            triggerShoot();
          }
        }
      });`;
  html = html.substring(0, idxMousedown) + newMousedown + html.substring(mousedownEnd);
  console.log('SUCCESS: protected mousedown shooting against UI clicks');
}

// F. Bump cache buster to v=3.6.0
html = html.replaceAll('/assets/vYUQZzfX.js?v=3.5.0', '/assets/vYUQZzfX.js?v=3.6.0');
html = html.replaceAll('/assets/vYUQZzfX.js?v=3.4.0', '/assets/vYUQZzfX.js?v=3.6.0');
html = html.replaceAll('v60fps: \'v3.5\'', 'v60fps: \'v3.6\'');

fs.writeFileSync('index.html', html, 'utf8');
console.log('index.html fully updated with v=3.6.0');
