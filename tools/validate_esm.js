import fs from 'fs';
import path from 'path';
import vm from 'vm';

function collectJsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(full.replace(/\\/g, '/'));
    }
  }
  return results;
}

const files = [
  'assets/B1Nq4Kq6.js',
  'assets/BlAypStk.js',
  'assets/CQl67Veh.js',
  'assets/DPqB0RfP.js',
  ...collectJsFiles('src')
];

for (const f of files) {
  const code = fs.readFileSync(f, 'utf8');
  new vm.SourceTextModule(code);
  console.log(f, '-> ESM syntax VALID!');
}
