/**
 * Локальный статический сервер без зависимостей.
 * Нужен, чтобы проверить сайт так же, как он работает на GitHub Pages
 * (ES-модули и fetch не работают через file://).
 *
 * Запуск:  npm start   (или PORT=8080 node scripts/serve.mjs)
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);
// На GitHub Pages project-сайт живёт в подпапке /<repo>/. Локальный сервер
// повторяет это поведение, чтобы 404.html с <base href="/scp-foundation/"> работал так же.
const BASE_PATH = (process.env.BASE_PATH ?? '/scp-foundation').replace(/\/+$/, '');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function resolveRequestPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const target = resolve(ROOT, `.${decoded.startsWith('/') ? decoded : `/${decoded}`}`);
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null;
  return target;
}

async function resolveFile(pathname) {
  const target = resolveRequestPath(pathname);
  if (!target) return { file: null, status: 403 };

  const candidates = pathname.endsWith('/') ? [resolve(target, 'index.html')] : [target, resolve(target, 'index.html')];
  for (const candidate of candidates) {
    if (candidate !== ROOT && !candidate.startsWith(ROOT + sep)) continue;
    try {
      const info = await stat(candidate);
      if (info.isFile()) return { file: candidate, status: 200 };
    } catch {
      // пробуем следующий вариант
    }
  }
  return { file: null, status: 404 };
}

async function send(response, status, file, method) {
  const body = await readFile(file);
  const ext = extname(file).toLowerCase();
  response.writeHead(status, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  if (method === 'HEAD') response.end();
  else response.end(body);
}

const server = createServer(async (request, response) => {
  const method = request.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Method Not Allowed');
    return;
  }

  try {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    let pathname = url.pathname;
    if (BASE_PATH && (pathname === BASE_PATH || pathname.startsWith(`${BASE_PATH}/`))) {
      pathname = pathname.slice(BASE_PATH.length) || '/';
    }
    const { file, status } = await resolveFile(pathname);
    if (file) {
      await send(response, 200, file, method);
      return;
    }
    const notFound = resolve(ROOT, '404.html');
    if (status === 404) await send(response, 404, notFound, method);
    else {
      response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Forbidden');
    }
  } catch (error) {
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(`Internal Server Error: ${error.message}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Фонд SCP · локальный сервер: http://${HOST}:${PORT}/`);
  console.log(`Корень сайта: ${ROOT}`);
});
