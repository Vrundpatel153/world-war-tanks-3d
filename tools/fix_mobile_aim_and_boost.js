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

// 1. assets/B1Nq4Kq6.js:
//    a) Always aim turret at screen-center crosshair {x: 0, y: 0}
//    b) Boost ramp + boostSpeed = 1.75 + merge mobile boost BEFORE player:boost emit
//    c) Make BoostEngine flame prominent & responsive on both PC and Mobile
let b1 = fs.readFileSync('assets/B1Nq4Kq6.js', 'utf8');

b1 = replaceNorm(
  b1,
  `  // 1. Crosshair NDC: screen center (0, 0) when pointer-locked, or mouse position when free
  let isLocked = !!document.pointerLockElement;
  let aimNDC = isLocked ? { x: 0, y: 0 } : (e && e.mouse ? e.mouse : { x: 0, y: 0 });`,
  `  // 1. Crosshair NDC: ALWAYS screen center (0, 0) where #aim-circle reticle sits on both Desktop & Mobile!
  let aimNDC = { x: 0, y: 0 };`,
  'Turret always aims at center crosshair'
);

b1 = replaceNorm(
  b1,
  'this.speed=8.5,this.boostSpeed=1.55,this.rotationSpeed=1.75,this.boostRotationMultiplier=1.12',
  'this.speed=8.5,this.boostSpeed=1.75,this.rotationSpeed=1.8,this.boostRotationMultiplier=1.18',
  'Tune boostSpeed multiplier to 1.75'
);

b1 = replaceNorm(
  b1,
  'let r=this.physicsWorld.robotRigidBody,i=r.linvel(),a=r.angvel(),o=this.robotInstance.isAirborne,s=!!n.boost;s!==this.wasBoosting&&(e.emit(`player:boost`,s),this.wasBoosting=s);let c=!1,l=this.robotInstance.speed,u=l*this.robotInstance.boostSpeed,d=(u-l)*(n.boost?1:-10)*t;this.robotInstance.currentSpeed=E.clamp(this.robotInstance.currentSpeed+d,l,u);',
  'let r=this.physicsWorld.robotRigidBody,i=r.linvel(),a=r.angvel(),o=this.robotInstance.isAirborne,mobBoost=!!(window.__mobileDriveState&&window.__mobileDriveState.boost),s=!!(n.boost||mobBoost);s!==this.wasBoosting&&(e.emit(`player:boost`,s),this.wasBoosting=s);document.body.classList.toggle(`is-boosting`,s);let c=!1,l=this.robotInstance.speed,u=l*this.robotInstance.boostSpeed,d=(u-l)*(s?5.0:-10)*t;this.robotInstance.currentSpeed=E.clamp(this.robotInstance.currentSpeed+d,l,u);',
  'Fix PC & Mobile boost ramp and player:boost sync'
);

b1 = replaceNorm(
  b1,
  'this.intensityLerpSpeed=8,this.flameHeight=1.9,this.flameWidth=.75',
  'this.intensityLerpSpeed=14,this.flameHeight=2.45,this.flameWidth=1.05',
  'Enhance BoostEngine flame dimensions & responsiveness'
);

b1 = replaceNorm(
  b1,
  't&&(this.targetIntensity=+!!t.getInput().boost);',
  'let mobB=!!(window.__mobileDriveState&&window.__mobileDriveState.boost);this.targetIntensity=+(!!(t&&t.getInput().boost)||mobB);',
  'Sync BoostEngine targetIntensity with PC + Mobile boost'
);

b1 = replaceNorm(
  b1,
  'let r=Math.max(this.boneScale.x,this.boneScale.y,this.boneScale.z)*(1+(Math.random()-.5)*.1*this.intensity)*.8*this.intensity;',
  'let r=Math.max(this.boneScale.x,this.boneScale.y,this.boneScale.z)*(1+(Math.random()-.5)*.14*this.intensity)*1.35*this.intensity;',
  'Scale BoostEngine flame prominently'
);

fs.writeFileSync('assets/B1Nq4Kq6.js', b1, 'utf8');

// 2. assets/DPqB0RfP.js: Allow mobile boost flag cleanly in getInput()
let dpq = fs.readFileSync('assets/DPqB0RfP.js', 'utf8');
dpq = replaceNorm(
  dpq,
  'let u=o.lengthSq()>this.movementThreshold*this.movementThreshold;return this.isTouch&&u&&this.moveJoystickDragStartTime!==null&&(performance.now()-this.moveJoystickDragStartTime)*.001>4&&(i=!0),i&&=u,',
  'let u=o.lengthSq()>this.movementThreshold*this.movementThreshold;if(window.__mobileDriveState&&window.__mobileDriveState.boost){i=!0}else{i&&=u}return this.isTouch&&u&&this.moveJoystickDragStartTime!==null&&(performance.now()-this.moveJoystickDragStartTime)*.001>4&&(i=!0),',
  'Allow mobile boost & clean PC Shift+WASD boost in DPqB0RfP'
);
fs.writeFileSync('assets/DPqB0RfP.js', dpq, 'utf8');

// 3. assets/CQl67Veh.js:
//    a) Ignore touch pointer events in CQl67Veh onDown/onMove/onUp so desktop mouse look NEVER fights mobile HUD sticks/buttons
//    b) Add slight dynamic camera pull-back during boost for visceral speed feel
let cql = fs.readFileSync('assets/CQl67Veh.js', 'utf8');
cql = replaceNorm(
  cql,
  '        const onDown = ev => {\n            if(window.isGameMenuOpen) return;',
  '        const onDown = ev => {\n            if(window.isGameMenuOpen || window.__mobileProControlsActive || ev.pointerType === "touch") return;',
  'CQl67Veh onDown ignore touch'
);
cql = replaceNorm(
  cql,
  '        const onMove = ev => {\n            if(window.isGameMenuOpen) return;',
  '        const onMove = ev => {\n            if(window.isGameMenuOpen || window.__mobileProControlsActive || ev.pointerType === "touch") return;',
  'CQl67Veh onMove ignore touch'
);
cql = replaceNorm(
  cql,
  '        let targetDist = isAimNow ? this._userZoomAim : this._userZoomDrive;',
  '        let isBoostNow = document.body.classList.contains("is-boosting");\n        let targetDist = isAimNow ? this._userZoomAim : (this._userZoomDrive + (isBoostNow ? 0.85 : 0));',
  'CQl67Veh boost camera pull-back'
);
fs.writeFileSync('assets/CQl67Veh.js', cql, 'utf8');

console.log('ALL ENGINE TURRET, BOOST, AND MOBILE CAMERA FIXES APPLIED!');
