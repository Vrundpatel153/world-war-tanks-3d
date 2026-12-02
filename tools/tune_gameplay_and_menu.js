import fs from 'fs';

console.log('--- 1. Tuning tank physics & turret in assets/B1Nq4Kq6.js ---');
let b1 = fs.readFileSync('assets/B1Nq4Kq6.js', 'utf8');

function replaceOrDie(str, target, replacement, label) {
  if (!str.includes(target)) {
    console.error('FAILED TO FIND:', label);
    process.exit(1);
  }
  console.log('SUCCESS:', label);
  return str.replace(target, replacement);
}

// A. Rebalance base speed, boost, rotationSpeed
b1 = replaceOrDie(
  b1,
  'this.frictionDecayRate=.1,this.speed=18,this.boostSpeed=1.75,this.rotationSpeed=3.6,this.boostRotationMultiplier=1.2',
  'this.frictionDecayRate=.1,this.speed=8.5,this.boostSpeed=1.55,this.rotationSpeed=1.75,this.boostRotationMultiplier=1.12',
  'Tank speed & rotationSpeed rebalance'
);

// B. Smooth drive & rotation lerp rates (weighty tank feel instead of instant snap)
b1 = replaceOrDie(
  b1,
  'this.driveLerpRate=38,this.forwardFrictionFactor=1.8,this.lateralFrictionFactor=20,this.airControlFactor=.45,this.airRotationControlFactor=.3,this.reverseDotThreshold=-.1,this.rotationLerpRate=85',
  'this.driveLerpRate=7.5,this.forwardFrictionFactor=1.2,this.lateralFrictionFactor=20,this.airControlFactor=.45,this.airRotationControlFactor=.3,this.reverseDotThreshold=-.1,this.rotationLerpRate=14',
  'Drive & rotation lerp rates'
);

// C. Fix Reverse Left (S+A) and Reverse Right (S+D) + realistic reverse speed scaling (0.68x)
b1 = replaceOrDie(
  b1,
  '/* natural steer */let u=s!==0||l!==0;if(c=l!==0,u!==this.wasMoving&&(this.wasMoving=u,e.emit(`robot:moving`,u)),s!==0&&(o?this.applyAirMove(r,i,p,f,s,t):this.applyDriveMove(r,i,p,f,s,t)),l!==0){let e=o?this.airRotationControlFactor:1;this.applyDriveRotation(r,a,n.boost,l,t,e)}',
  'if(s>0&&l!==0){l=-l}let u=s!==0||l!==0;if(c=l!==0,u!==this.wasMoving&&(this.wasMoving=u,e.emit(`robot:moving`,u)),s!==0){let m=s>0?0.68:1;o?this.applyAirMove(r,i,p,f,s,t,m):this.applyDriveMove(r,i,p,f,s,t,m)}if(l!==0){let e=o?this.airRotationControlFactor:1;this.applyDriveRotation(r,a,n.boost,l,t,e)}',
  'Natural reverse steering & reverse speed scale'
);

// D. Smooth hydraulic turret yaw & barrel elevation
b1 = replaceOrDie(
  b1,
  'barrel.rotation.z += (clampedPitch - barrel.rotation.z) * Math.min(1.0, t * 140.0);',
  'barrel.rotation.z += (clampedPitch - barrel.rotation.z) * Math.min(1.0, 1 - Math.exp(-14.0 * t));',
  'Smooth barrel elevation'
);

b1 = replaceOrDie(
  b1,
  'applyTurretAim(e,t){if(this.turret.userData.aimQuat||(this.turret.userData.aimQuat=this.turret.quaternion.clone()),e){let n=120.0,r=Math.min(1.0,1-Math.exp(-n*t));this.turret.userData.aimQuat.slerp(e,r)}',
  'applyTurretAim(e,t){if(this.turret.userData.aimQuat||(this.turret.userData.aimQuat=this.turret.quaternion.clone()),e){let n=11.0,r=Math.min(1.0,1-Math.exp(-n*t));this.turret.userData.aimQuat.slerp(e,r)}',
  'Weighted hydraulic turret traverse (11.0)'
);

fs.writeFileSync('assets/B1Nq4Kq6.js', b1, 'utf8');

console.log('\n--- 2. Tuning camera & mouse look in assets/CQl67Veh.js ---');
let cql = fs.readFileSync('assets/CQl67Veh.js', 'utf8');

cql = replaceOrDie(
  cql,
  'this.mousePanSensitivity=1.3,this.mousePanDampSpeed=16',
  'this.mousePanSensitivity=.35,this.mousePanDampSpeed=10',
  'Gentle mousePanSensitivity'
);

cql = replaceOrDie(
  cql,
  `        const onMove = ev => {
            const isLocked = !!document.pointerLockElement;`,
  `        const onMove = ev => {
            if(window.isGameMenuOpen) return;
            const isLocked = !!document.pointerLockElement;`,
  'Menu guard on pointermove'
);

cql = replaceOrDie(
  cql,
  'const sens = (isAimActive ? 0.0050 : 0.0068) * (window.gameMouseSensMultiplier || 1.0);',
  'const sens = (isAimActive ? 0.0012 : 0.0022) * (window.gameMouseSensMultiplier || 1.0);',
  'Smooth balanced mouse look sensitivity'
);

cql = replaceOrDie(
  cql,
  'let damp = 1 - Math.exp(-140 * e);',
  'let damp = 1 - Math.exp(-18 * e);',
  'Smooth camera orbit damping (18)'
);

fs.writeFileSync('assets/CQl67Veh.js', cql, 'utf8');

console.log('\n--- 3. Pausing background 3D render during opaque menus in assets/BlAypStk.js ---');
let bl = fs.readFileSync('assets/BlAypStk.js', 'utf8');

bl = replaceOrDie(
  bl,
  'e.on(`animate`,()=>{if(this.isRenderPaused)return;',
  'e.on(`animate`,()=>{if(this.isRenderPaused||(window.isGameMenuOpen&&this._hasRenderedOnce))return;this._hasRenderedOnce=!0;',
  'Pause 3D render behind opaque menu overlays'
);

fs.writeFileSync('assets/BlAypStk.js', bl, 'utf8');
console.log('ALL JS ENGINE TUNINGS APPLIED SUCCESSFULLY!');
