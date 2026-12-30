import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const mime = { '.html':'text/html; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.svg':'image/svg+xml' };
const port = Number(process.env.PORT || 4173);
const server = createServer((req,res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const relative = pathname === '/' ? 'sandbox/index.html' : pathname.slice(1);
    const file = resolve(root, relative);
    if (!file.startsWith(root.endsWith(sep)?root:root+sep) || relative.split('/').some(x => x.startsWith('.')) || !statSync(file).isFile()) throw Error('not found');
    res.writeHead(200, {'Content-Type':mime[extname(file)]||'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404); res.end('Not found'); }
});
server.listen(port,'127.0.0.1',() => console.log(`rs2b2t-HD sandbox: http://127.0.0.1:${port}`));
