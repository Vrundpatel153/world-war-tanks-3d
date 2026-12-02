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

console.log('--- Tuning camera & mouse look in assets/CQl67Veh.js ---');
let cql = fs.readFileSync('assets/CQl67Veh.js', 'utf8');

cql = replaceNorm(
  cql,
  'this.mousePanSensitivity=1.3,this.mousePanDampSpeed=16',
  'this.mousePanSensitivity=.35,this.mousePanDampSpeed=10',
  'Gentle mousePanSensitivity'
);

cql = replaceNorm(
  cql,
  `        const onMove = ev => {
            const isLocked = !!document.pointerLockElement;`,
  `        const onMove = ev => {
            if(window.isGameMenuOpen) return;
            const isLocked = !!document.pointerLockElement;`,
  'Menu guard on pointermove'
);

cql = replaceNorm(
  cql,
  'const sens = (isAimActive ? 0.0050 : 0.0068) * (window.gameMouseSensMultiplier || 1.0);',
  'const sens = (isAimActive ? 0.0012 : 0.0022) * (window.gameMouseSensMultiplier || 1.0);',
  'Smooth balanced mouse look sensitivity'
);

cql = replaceNorm(
  cql,
  'let damp = 1 - Math.exp(-140 * e);',
  'let damp = 1 - Math.exp(-18 * e);',
  'Smooth camera orbit damping (18)'
);

fs.writeFileSync('assets/CQl67Veh.js', cql, 'utf8');

console.log('\n--- Pausing background 3D render during opaque menus in assets/BlAypStk.js ---');
let bl = fs.readFileSync('assets/BlAypStk.js', 'utf8');

bl = replaceNorm(
  bl,
  'e.on(`animate`,()=>{if(this.isRenderPaused)return;',
  'e.on(`animate`,()=>{if(this.isRenderPaused||(window.isGameMenuOpen&&this._hasRenderedOnce))return;this._hasRenderedOnce=!0;',
  'Pause 3D render behind opaque menu overlays'
);

fs.writeFileSync('assets/BlAypStk.js', bl, 'utf8');
console.log('DONE CQl67Veh + BlAypStk');
