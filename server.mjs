import http from 'node:http';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { isIP } from 'node:net';
import { setup } from './setup.mjs';
import { Sync } from './lib/sync.mjs';
import { exportNodes, formats, formatFor, uri } from './lib/nodes.mjs';
import { stopChecks } from './lib/check.mjs';
import { Auth, readAdmin } from './lib/auth.mjs';

const port = Number(process.env.PORT || 17890);
const local = `http://127.0.0.1:${port}`;
const origin = process.env.NEKO_ORIGIN || local;
const { host, protocol } = new URL(origin);
const secure = protocol === 'https:';
if (new URL(origin).origin !== origin || (!secure && origin !== local)) throw Error('NEKO_ORIGIN 应为完整 HTTPS 来源，不带末尾斜线');
const openBrowser = () => {
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', origin], { windowsHide: true }, err => {
      if (err) console.warn(`请手动打开 ${origin}`);
    });
  }
};
let alreadyRunning = false;
if (process.argv.includes('--open')) {
  const resp = await fetch(`${local}/healthz`, { redirect: 'error', signal: AbortSignal.timeout(1500) }).catch(() => null);
  alreadyRunning = resp?.ok && await resp.text() === 'NekoLink';
  if (alreadyRunning) {
    console.log(`NekoLink 已在运行：${origin}`);
    openBrowser();
  }
}
if (!alreadyRunning) await start();

async function body(req) {
  const chunks = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > 4096) throw Error('请求过长');
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function mimeTypes() { return { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml' }; }
async function start() {
  const auth = new Auth(readAdmin(), secure);
  const clients = new Map();
  function publish(message) {
    for (const [client, cookie] of clients) {
      if (!auth.session(cookie)) client.end('event: expired\ndata: logout\n\n');
      else client.write(message);
    }
  }
  let broadcast;
  const sync = new Sync(() => {
    broadcast ??= setTimeout(() => {
      broadcast = null;
      publish('data: changed\n\n');
    }, 900);
  });
  const publicFiles = new Set(['/login.js', '/login.css', '/style.css', '/hero.webp', '/logo.svg']);
  const privateFiles = new Set(['/app.js', '/icons.js']);
  const mime = mimeTypes();
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    function send(code, value, type='text/plain; charset=utf-8') { res.writeHead(code, { 'Content-Type': type }); res.end(value); }
    function json(data) { send(200, JSON.stringify(data), 'application/json; charset=utf-8'); }
    function redirect(path) { res.writeHead(303, { Location: path }); res.end(); }
    try {
      if (req.headers.host !== host || (secure && req.headers['x-forwarded-proto'] !== 'https')) return send(403, '来源不匹配');
      const { pathname, searchParams } = new URL(req.url, origin);
      const sid = auth.session(req.headers.cookie);
      if (req.method === 'POST') {
        if (req.headers.origin !== origin || req.headers['x-nekolink'] !== 'local' || req.headers['content-type']?.split(';')[0] !== 'application/json') return send(403, '拒绝请求');
        if (pathname === '/api/login') {
          const ip = secure && isIP(req.headers['x-real-ip']) ? req.headers['x-real-ip'] : req.socket.remoteAddress;
          const result = await auth.login(await body(req), ip);
          if (result.status === 429) { res.setHeader('Retry-After','600'); return send(429,'尝试过于频繁，请稍后再试'); }
          if (result.status !== 200) return send(401, '邮箱或密码不正确');
          auth.logout(sid);
          res.setHeader('Set-Cookie', auth.cookie(result.sid));
          return json({ ok: true });
        }
        if (pathname === '/api/logout') {
          auth.logout(sid);
          res.setHeader('Set-Cookie', auth.cookie(''));
          publish(': session check\n\n');
          return json({ ok: true });
        }
        if (!sid) return send(401, '请先登录');
        if (pathname === '/api/rotate') { sync.rotateToken(); return json({ ok: true }); }
        if (sync.busy) return send(409, '正在同步，请稍后再试');
        if (pathname === '/api/refresh') { sync.run(); return json({ ok: true }); }
        if (pathname === '/api/settings') {
          if (!sync.configure(await body(req))) return send(400,'请选择有效的间隔并至少保留一个订阅源');
          return json({ ok: true });
        }
        return send(404,'Not found');
      }
      if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'Method not allowed');
      if (pathname === '/healthz') return send(200,'NekoLink');
      // Subscription clients cannot use a browser session. A revocable URL grants read-only export only.
      if (pathname.startsWith('/sub/')) {
        if (pathname !== `/sub/${sync.token}`) return send(404,'Not found');
        const fmt = formatFor(searchParams.get('format') || 'auto', req.headers['user-agent']);
        if (!formats.includes(fmt)) return send(400, '不支持的订阅格式');
        const data = exportNodes(sync.usable, fmt);
        if (!data) return send(503, '暂无可用且兼容的节点，请稍后再试。');
        const yaml = ['meta','clash'].includes(fmt);
        res.setHeader('Vary', 'User-Agent');
        res.setHeader('Profile-Title', 'NekoLink');
        res.setHeader('Content-Disposition', `attachment; filename="NekoLink.${yaml ? 'yaml' : 'txt'}"`);
        return send(200, data, yaml ? 'application/yaml; charset=utf-8' : undefined);
      }
      if (pathname.startsWith('/api/')) {
        if (!sid) return send(401, '请先登录');
        if (pathname === '/api/state') return json(sync.state());
        if (pathname === '/api/events' && req.method === 'GET') {
          if (clients.size >= 64) return send(429,'实时连接过多');
          res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
          res.write('retry: 3000\ndata: connected\n\n');
          clients.set(res, req.headers.cookie);
          res.on('close', () => clients.delete(res));
          return;
        }
        if (pathname.startsWith('/api/copy/')) {
          const n = sync.usable.find(n => n.id === pathname.slice('/api/copy/'.length));
          return n ? send(200, uri(n.p, n.name)) : send(404, '此节点当前不可用');
        }
        return send(404,'Not found');
      }
      let path = pathname;
      if (path === '/' || path === '/index.html') {
        if (!sid) return redirect('/login');
        path = '/index.html';
      } else if (path === '/login' || path === '/login.html') {
        if (sid) return redirect('/');
        path = '/login.html';
      } else if (!publicFiles.has(path) && !(sid && (privateFiles.has(path) || /^\/flags\/[A-Z]{2}\.svg$/.test(path)))) return send(404,'Not found');
      const flag = path.startsWith('/flags/');
      const file = flag ? join(import.meta.dirname, 'node_modules/country-flag-icons/3x2', path.slice(7)) : join(import.meta.dirname, 'public', path);
      const bytes = await readFile(file);
      if (flag || path.endsWith('.webp')) res.setHeader('Cache-Control', 'public, max-age=86400');
      return send(200, bytes, mime[extname(path)]);
    } catch (e) { if (!res.headersSent) send(e.code === 'ENOENT' ? 404 : 400, '请求失败'); }
  });
  setInterval(() => publish(': keepalive\n\n'), 20000).unref();
  server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `端口已占用，请访问 ${origin} 或设置 PORT。` : e.message); process.exit(1); });
  await setup();
  server.listen(port, '127.0.0.1', () => {
    console.log(`NekoLink 已启动：${origin}`);
    openBrowser();
    sync.run();
  });
  for (const sig of ['SIGINT','SIGTERM']) process.on(sig, () => { stopChecks(); server.close(); setTimeout(() => process.exit(), 900).unref(); });
}
