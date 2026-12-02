import fs from 'fs';
import vm from 'vm';

let b1 = fs.readFileSync('assets/B1Nq4Kq6.js', 'utf8');
const bad = 'if(c.addAssign(u.mul(e.blackColor));let y=e?e.uHatchingEnabled:B(0);if(this.hasLightBounce){';
const good = 'c.addAssign(u.mul(e.blackColor));let y=e?e.uHatchingEnabled:B(0);if(this.hasLightBounce){';

if (!b1.includes(bad)) {
  console.error('Bad string not found!');
  process.exit(1);
}

b1 = b1.replace(bad, good);
fs.writeFileSync('assets/B1Nq4Kq6.js', b1, 'utf8');
console.log('Replaced syntax error in assets/B1Nq4Kq6.js');

// Validate ESM syntax via vm.SourceTextModule if available or acorn/node check
try {
  new vm.SourceTextModule(b1);
  console.log('ESM syntax VALID!');
} catch (err) {
  console.error('ESM syntax INVALID:', err);
  process.exit(1);
}
