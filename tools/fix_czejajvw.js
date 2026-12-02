import fs from 'fs';
let cz = fs.readFileSync('assets/CZejaJVW.js', 'utf8');
cz = cz.replace('/assets/work/${e.folder}/mobile/${i}', '/assets/work/${e.folder}/${i}');
fs.writeFileSync('assets/CZejaJVW.js', cz, 'utf8');
console.log('Fixed CZejaJVW.js');
