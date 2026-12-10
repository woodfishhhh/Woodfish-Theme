const fs = require('node:fs');
const path = require('node:path');
const engine = require.resolve('webwallgl');
const license = fs.readFileSync(path.join(path.dirname(engine), 'LICENSE'), 'utf8');
const source = fs.readFileSync(engine, 'utf8');
const output = path.resolve(__dirname, '../out/woodfish-scene-engine.js');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `/*\n${license}\n*/\n${source}`);
console.log(output);
