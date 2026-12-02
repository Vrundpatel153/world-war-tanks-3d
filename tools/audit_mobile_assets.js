import fs from 'fs';

const files = fs.readdirSync('assets').filter(f => f.endsWith('.js'));
const missing = new Set();

for (const f of files) {
  const code = fs.readFileSync('assets/' + f, 'utf8');
  const matches = code.match(/(?:\/assets|assets|\/model|model)\/[a-zA-Z0-9_.\-\/]+\.(?:webp|ktx2|glb|png|jpg|svg|mp3|json)/g) || [];
  for (const m of matches) {
    const clean = m.startsWith('/') ? m.slice(1) : m;
    if (!fs.existsSync(clean)) {
      missing.add(f + ' -> ' + m);
    }
  }
}

console.log('Missing local assets referenced in assets/*.js:');
console.log([...missing].join('\n'));
