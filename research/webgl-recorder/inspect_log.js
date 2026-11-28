const fs = require('fs');
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
console.log('startIndex', d.startIndex, 'meta', JSON.stringify(d.meta), 'mice', JSON.stringify(d.mice.slice(0, 8)));
console.log(JSON.stringify(d.log.slice(0, 22), null, 1));
console.log('--- frame part ---');
console.log(JSON.stringify(d.log.slice(d.startIndex, d.startIndex + 20), null, 1));
