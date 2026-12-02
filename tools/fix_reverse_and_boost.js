import fs from 'fs';

let b1 = fs.readFileSync('assets/B1Nq4Kq6.js', 'utf8');
const t = 'if(s>0&&l!==0){l=-l}let u=s!==0||l!==0;if(c=l!==0,u!==this.wasMoving&&(this.wasMoving=u,e.emit(`robot:moving`,u)),s!==0){let m=s>0?0.68:1;o?this.applyAirMove(r,i,p,f,s,t,m):this.applyDriveMove(r,i,p,f,s,t,m)}';
const r = 'if(s<0&&l!==0){l=-l}let u=s!==0||l!==0;if(c=l!==0,u!==this.wasMoving&&(this.wasMoving=u,e.emit(`robot:moving`,u)),s!==0){let m=s<0?0.68:1;o?this.applyAirMove(r,i,p,f,s,t,m):this.applyDriveMove(r,i,p,f,s,t,m)}';

if (!b1.includes(t)) {
  console.error('B1Nq4Kq6 target missing');
  process.exit(1);
}
b1 = b1.replace(t, r);
fs.writeFileSync('assets/B1Nq4Kq6.js', b1, 'utf8');
console.log('SUCCESS: Fixed reverse sign (s < 0) in assets/B1Nq4Kq6.js');

let dpq = fs.readFileSync('assets/DPqB0RfP.js', 'utf8');
if (dpq.includes('this.isTouch||this.world.tutorial.hasCardAppeared(`boost`)||(i=!1),')) {
  dpq = dpq.replace('this.isTouch||this.world.tutorial.hasCardAppeared(`boost`)||(i=!1),', '');
  console.log('SUCCESS: Unlocked Shift boost in DPqB0RfP.js');
}
if (dpq.includes('if(!this.isTouch && this.world.tutorial && !this.world.tutorial.hasCardAppeared(shoot)) return true;')) {
  dpq = dpq.replace('if(!this.isTouch && this.world.tutorial && !this.world.tutorial.hasCardAppeared(shoot)) return true;', '');
  console.log('SUCCESS: Cleaned unquoted shoot tutorial check in DPqB0RfP.js');
}
fs.writeFileSync('assets/DPqB0RfP.js', dpq, 'utf8');
