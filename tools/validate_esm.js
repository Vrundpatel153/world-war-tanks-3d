import fs from 'fs';
import vm from 'vm';

for (const f of ['assets/B1Nq4Kq6.js', 'assets/BlAypStk.js', 'assets/CQl67Veh.js']) {
  const code = fs.readFileSync(f, 'utf8');
  new vm.SourceTextModule(code);
  console.log(f, '-> ESM syntax VALID!');
}
