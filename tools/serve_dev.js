// Development server for CT71.A5.S360SCP: serves the folder and lets the page save images into images/.
// Not needed to run the app (open index.html directly). Usage: node tools/serve_dev.js [port]
// (c) 2026 Michael Wahrman. All rights reserved.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), PORT = +process.argv[2] || 8775;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/plain', '.txt': 'text/plain', '.css': 'text/css' };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (req.method === 'POST' && url.startsWith('/save/')) {
    const name = path.basename(url.slice(6)).replace(/[^\w.\-]/g, '_');
    if (!/\.(png|jpg)$/.test(name)) { res.writeHead(400); return res.end('bad name'); }
    const chunks = []; req.on('data', c => chunks.push(c));
    req.on('end', () => { const b64 = Buffer.concat(chunks).toString().replace(/^data:image\/\w+;base64,/, ''); fs.writeFileSync(path.join(ROOT, 'images', name), Buffer.from(b64, 'base64')); res.end('saved ' + name); });
    return;
  }
  const p = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log('serving on http://127.0.0.1:' + PORT));
