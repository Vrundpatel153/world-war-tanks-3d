import fs from 'fs';

const targetPath = 'C:\\Users\\Vrund Patel\\Desktop\\clone-game\\assets\\B1Nq4Kq6.js';
let src = fs.readFileSync(targetPath, 'utf8');

const oldBlock = `if(window.__mobileDriveState&&window.__mobileDriveState.active){let ms=window.__mobileDriveState;let s=ms.throttle||0,l=ms.steer||0;if(ms.boost){n={...n,boost:!0}}if(s<-0.05&&l!==0){l=-l}let u=Math.abs(s)>0.05||Math.abs(l)>0.05;if(c=Math.abs(l)>0.05,u!==this.wasMoving&&(this.wasMoving=u,e.emit(\`robot:moving\`,u)),Math.abs(s)>0.05){let m=(s<0?0.68:1)*Math.min(1,Math.abs(s));o?this.applyAirMove(r,i,p,f,Math.sign(s),t,m):this.applyDriveMove(r,i,p,f,Math.sign(s),t,m)}else o||this.applyMoveFriction(r,i,f,t);if(Math.abs(l)>0.05){let e=o?this.airRotationControlFactor:1;this.applyDriveRotation(r,a,!!ms.boost,l,t,e)}else this.applyRotationDamping(r,a,t)}`;

const newBlock = `if(window.__mobileDriveState&&window.__mobileDriveState.active){let ms=window.__mobileDriveState;let hasDiscrete=!!(ms.forward||ms.backward||ms.left||ms.right);let s=hasDiscrete?((ms.forward?1:0)-(ms.backward?1:0)):(ms.throttle||0);let l=hasDiscrete?((ms.left?1:0)-(ms.right?1:0)):(ms.steer||0);if(ms.boost){n={...n,boost:!0}}if(s<-0.05&&l!==0){l=-l}let u=Math.abs(s)>0.05||Math.abs(l)>0.05;if(c=Math.abs(l)>0.05,u!==this.wasMoving&&(this.wasMoving=u,e.emit(\`robot:moving\`,u)),Math.abs(s)>0.05){let m=(s<0?0.68:1)*Math.min(1,Math.abs(s));o?this.applyAirMove(r,i,p,f,Math.sign(s),t,m):this.applyDriveMove(r,i,p,f,Math.sign(s),t,m)}else o||this.applyMoveFriction(r,i,f,t);if(Math.abs(l)>0.05){let e=o?this.airRotationControlFactor:1;this.applyDriveRotation(r,a,!!ms.boost,l,t,e)}else this.applyRotationDamping(r,a,t)}`;

if (!src.includes(oldBlock)) {
  throw new Error('Could not find oldBlock in B1Nq4Kq6.js');
}

src = src.replace(oldBlock, newBlock);
fs.writeFileSync(targetPath, src, 'utf8');
console.log('Successfully updated B1Nq4Kq6.js mobile WASD/car driving block.');
