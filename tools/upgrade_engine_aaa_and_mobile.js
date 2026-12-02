import fs from 'fs';

function replaceNorm(str, target, replacement, label) {
  const nl = str.includes('\r\n') ? '\r\n' : '\n';
  const t = target.replace(/\r?\n/g, nl);
  const r = replacement.replace(/\r?\n/g, nl);
  if (!str.includes(t)) {
    console.error('FAILED TO FIND:', label);
    process.exit(1);
  }
  console.log('SUCCESS:', label);
  return str.replace(t, r);
}

// 1. BlAypStk.js: Remove premature render pause block in initRenderLoop so startup & 3D hangar initialize 100% reliably
let bl = fs.readFileSync('assets/BlAypStk.js', 'utf8');
bl = replaceNorm(
  bl,
  'e.on(`animate`,()=>{if(this.isRenderPaused||(window.isGameMenuOpen&&this._hasRenderedOnce))return;this._hasRenderedOnce=!0;',
  'e.on(`animate`,()=>{if(this.isRenderPaused)return;',
  'BlAypStk clean animate loop'
);
fs.writeFileSync('assets/BlAypStk.js', bl, 'utf8');

// 2. vYUQZzfX.js: Remove old portfolio "PORTRAIT ONLY" rotate modal (new g)
let vy = fs.readFileSync('assets/vYUQZzfX.js', 'utf8');
vy = replaceNorm(
  vy,
  'i(),h(),o(),new g,await a();',
  'i(),h(),o(),await a();',
  'vYUQZzfX disable portrait-only overlay'
);
fs.writeFileSync('assets/vYUQZzfX.js', vy, 'utf8');

// 3. CQl67Veh.js: Live 3D Hangar framing in menu + clean gameplay camera switch
let cql = fs.readFileSync('assets/CQl67Veh.js', 'utf8');
cql = replaceNorm(
  cql,
  `    // Hero Showcase camera orbit when in Home Menu
    if(window.isGameMenuOpen){
        this._targetOrbitYaw = (this._targetOrbitYaw || 0) + 0.12 * e;
        this._targetOrbitPitch = 0.14;
        this._targetOrbitDistance = 6.4;
    }

    let damp = 1 - Math.exp(-18 * e);
    this._orbitYaw += (this._targetOrbitYaw - this._orbitYaw) * damp;
    this._orbitPitch += (this._targetOrbitPitch - this._orbitPitch) * damp;
    this._orbitDistance += (this._targetOrbitDistance - this._orbitDistance) * damp;

    let cosP = Math.cos(this._orbitPitch);
    let sinP = Math.sin(this._orbitPitch);
    let sinY = Math.sin(this._orbitYaw);
    let cosY = Math.cos(this._orbitYaw);

    let isAimNow = this.isAiming || this.isAimFixed;
    this._userZoomAim = this._userZoomAim || 4.2;
    this._userZoomDrive = this._userZoomDrive || 6.8;
    let targetDist = isAimNow ? this._userZoomAim : this._userZoomDrive;
    this._targetOrbitDistance += (targetDist - this._targetOrbitDistance) * Math.min(1.0, 10 * e);`,
  `    // Hero Showcase camera orbit when in Lobby Menu
    if(window.isGameMenuOpen){
        if(!this._hangarInit){
            this._hangarInit = true;
            this._targetOrbitYaw = 2.35;
            this._orbitYaw = 2.35;
        }
        this._targetOrbitYaw = (this._targetOrbitYaw || 2.35) + 0.14 * e;
        this._targetOrbitPitch = 0.18;
        this._targetOrbitDistance = 5.3;
    } else {
        this._hangarInit = false;
        let isAimNow = this.isAiming || this.isAimFixed;
        this._userZoomAim = this._userZoomAim || 4.2;
        this._userZoomDrive = this._userZoomDrive || 6.8;
        let targetDist = isAimNow ? this._userZoomAim : this._userZoomDrive;
        this._targetOrbitDistance += (targetDist - this._targetOrbitDistance) * Math.min(1.0, 10 * e);
    }

    let damp = 1 - Math.exp(-18 * e);
    this._orbitYaw += (this._targetOrbitYaw - this._orbitYaw) * damp;
    this._orbitPitch += (this._targetOrbitPitch - this._orbitPitch) * damp;
    this._orbitDistance += (this._targetOrbitDistance - this._orbitDistance) * damp;

    let cosP = Math.cos(this._orbitPitch);
    let sinP = Math.sin(this._orbitPitch);
    let sinY = Math.sin(this._orbitYaw);
    let cosY = Math.cos(this._orbitYaw);`,
  'CQl67Veh Hangar Showcase orbit'
);

cql = replaceNorm(
  cql,
  `let isAim = this.isAiming || this.isAimFixed;
let camDist = this._orbitDistance || (isAim ? 4.2 : 6.8);
let pivotY = 1.0;
let camH = isAim ? 1.1 : 1.45;
let focusDist = 35.0;

let cosP = Math.cos(this._orbitPitch);
let sinP = Math.sin(this._orbitPitch);
let sinY = Math.sin(this._orbitYaw);
let cosY = Math.cos(this._orbitYaw);

let rx = camDist * cosP * sinY;
let ry = Math.max(0.5, camDist * sinP) + camH;
let rz = camDist * cosP * cosY;

this.angle.value.set(rx, ry, rz);
this.forwardVec.set(-sinY * cosP, -sinP, -cosY * cosP).normalize();

this.viewAPosition.copy(this.targetEased).add(this.mousePanOffset).add(this.panViewOffset).add(this.recoilOffset);
this.viewAPosition.x += rx;
this.viewAPosition.y += pivotY + ry;
this.viewAPosition.z += rz;

this.viewAFocus.copy(this.targetEased);
this.viewAFocus.y += pivotY;
this.viewAFocus.addScaledVector(this.forwardVec, focusDist);`,
  `let isAim = this.isAiming || this.isAimFixed;
let isMenu = !!window.isGameMenuOpen;
let camDist = this._orbitDistance || (isMenu ? 5.3 : (isAim ? 4.2 : 6.8));
let pivotY = isMenu ? 0.65 : 1.0;
let camH = isMenu ? 0.85 : (isAim ? 1.1 : 1.45);
let focusDist = isMenu ? 1.2 : 35.0;

let cosP = Math.cos(this._orbitPitch);
let sinP = Math.sin(this._orbitPitch);
let sinY = Math.sin(this._orbitYaw);
let cosY = Math.cos(this._orbitYaw);

let rx = camDist * cosP * sinY;
let ry = Math.max(0.5, camDist * sinP) + camH;
let rz = camDist * cosP * cosY;

this.angle.value.set(rx, ry, rz);
this.forwardVec.set(-sinY * cosP, -sinP, -cosY * cosP).normalize();

this.viewAPosition.copy(this.targetEased).add(this.mousePanOffset).add(this.panViewOffset).add(this.recoilOffset);
this.viewAPosition.x += rx;
this.viewAPosition.y += pivotY + ry;
this.viewAPosition.z += rz;

this.viewAFocus.copy(this.targetEased);
this.viewAFocus.y += pivotY;
this.viewAFocus.addScaledVector(this.forwardVec, focusDist);
if(isMenu){
    // Shift camera target left of tank so the 3D tank displays cleanly right-of-center in lobby
    this.viewAFocus.x -= cosY * 1.15;
    this.viewAFocus.z += sinY * 1.15;
}`,
  'CQl67Veh Hangar right-of-center focus framing'
);
fs.writeFileSync('assets/CQl67Veh.js', cql, 'utf8');

// 4. B1Nq4Kq6.js: Pro Mobile Analog Drive + Touch-Drag Center Aim + Direct Firing
let b1 = fs.readFileSync('assets/B1Nq4Kq6.js', 'utf8');

b1 = replaceNorm(
  b1,
  'if(this.controller.isTouch){let s=n.moveDirection,l=this.getTouchMoveDirection(s),u=s.length()>this.driveInputEpsilon&&l!==null;if(u!==this.wasMoving&&(this.wasMoving=u,e.emit(`robot:moving`,u)),u){c=!0;let e=s.length(),n=p.dot(l),a=e*Math.max(0,n);o?this.applyAirMove(r,i,p,f,a,t,this.touchMoveSpeedMultiplier):this.applyDriveMove(r,i,p,f,a,t,this.touchMoveSpeedMultiplier);let u=Math.atan2(-l.z,l.x),d=o?this.airRotationControlFactor:1;this.applyAbsoluteTouchRotation(r,u,t,d)}else o||this.applyMoveFriction(r,i,f,t),this.applyRotationDamping(r,a,t)}',
  'if(window.__mobileDriveState&&window.__mobileDriveState.active){let ms=window.__mobileDriveState;let s=ms.throttle||0,l=ms.steer||0;if(ms.boost){n={...n,boost:!0}}if(s<-0.05&&l!==0){l=-l}let u=Math.abs(s)>0.05||Math.abs(l)>0.05;if(c=Math.abs(l)>0.05,u!==this.wasMoving&&(this.wasMoving=u,e.emit(`robot:moving`,u)),Math.abs(s)>0.05){let m=(s<0?0.68:1)*Math.min(1,Math.abs(s));o?this.applyAirMove(r,i,p,f,Math.sign(s),t,m):this.applyDriveMove(r,i,p,f,Math.sign(s),t,m)}else o||this.applyMoveFriction(r,i,f,t);if(Math.abs(l)>0.05){let e=o?this.airRotationControlFactor:1;this.applyDriveRotation(r,a,!!ms.boost,l,t,e)}else this.applyRotationDamping(r,a,t)}else if(this.controller.isTouch&&!window.__useProMobileHUD){let s=n.moveDirection,l=this.getTouchMoveDirection(s),u=s.length()>this.driveInputEpsilon&&l!==null;if(u!==this.wasMoving&&(this.wasMoving=u,e.emit(`robot:moving`,u)),u){c=!0;let e=s.length(),n=p.dot(l),a=e*Math.max(0,n);o?this.applyAirMove(r,i,p,f,a,t,this.touchMoveSpeedMultiplier):this.applyDriveMove(r,i,p,f,a,t,this.touchMoveSpeedMultiplier);let u=Math.atan2(-l.z,l.x),d=o?this.airRotationControlFactor:1;this.applyAbsoluteTouchRotation(r,u,t,d)}else o||this.applyMoveFriction(r,i,f,t),this.applyRotationDamping(r,a,t)}',
  'B1Nq4Kq6 mobile analog tank stick physics'
);

b1 = replaceNorm(
  b1,
  'if(this.controller.isTouch){this.handleTouchVisual(e,t);',
  'if(this.controller.isTouch&&!window.__useProMobileHUD){this.handleTouchVisual(e,t);',
  'B1Nq4Kq6 use center crosshair aim for pro mobile HUD'
);

// Unblock desktop/mobile shooting without forcing right-click zoom
b1 = replaceNorm(
  b1,
  `  let cam = this.camera;
  let isAimActive = cam && (cam.isAiming || cam.isAimFixed);
  if(!isAimActive){
    if(this.controller.consumeShootRequest()){
      let alertEl = document.getElementById('aim-required-alert');
      if(alertEl){
        alertEl.style.opacity = '1';
        clearTimeout(window._aimAlertTimer);
        window._aimAlertTimer = setTimeout(() => { alertEl.style.opacity = '0'; }, 1800);
      }
    }
    return;
  }
  this.controller.consumeShootRequest() && e.emit(\`player:shoot-request\`);`,
  `  this.controller.consumeShootRequest() && e.emit(\`player:shoot-request\`);`,
  'B1Nq4Kq6 free fire unblocked'
);
fs.writeFileSync('assets/B1Nq4Kq6.js', b1, 'utf8');

// 5. DPqB0RfP.js: Allow free firing cleanly & suppress old portfolio touch overlay
let dpq = fs.readFileSync('assets/DPqB0RfP.js', 'utf8');
dpq = replaceNorm(
  dpq,
  'this.isTouch&&(this.initTouchUI(),this.initTouchListeners())',
  '(this.isTouch&&!window.__useProMobileHUD)&&(this.initTouchUI(),this.initTouchListeners())',
  'DPqB0RfP bypass legacy touch overlay when Pro Mobile HUD enabled'
);
dpq = replaceNorm(
  dpq,
  'if(cam && !cam.isAiming && !cam.isAimFixed) return true;',
  '// free fire allowed without forcing sniper scope',
  'DPqB0RfP allow firing unzoomed'
);
fs.writeFileSync('assets/DPqB0RfP.js', dpq, 'utf8');

console.log('\nALL ENGINE AAA & MOBILE UPDATES APPLIED CLEANLY!');
