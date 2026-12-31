import { randomBytes } from 'node:crypto';
import { resolve4, resolve6 } from 'node:dns/promises';
import { createServer, isIP } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { Reader } from 'mmdb-lib';
import { exe, runtime, geoFile } from '../setup.mjs';
import { publicIP } from './nodes.mjs';

export const target = 'https://www.gstatic.com/generate_204';
const regions = new Intl.DisplayNames(['zh-CN'], { type: 'region' });
export async function pool(items, size, work) {
  let pos = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (pos < items.length) await work(items[pos++]);
  }));
}
async function lookup(server) {
  if (isIP(server)) return publicIP(server) ? server : null;
  const addresses = await Promise.race([
    resolve4(server).catch(() => resolve6(server)).catch(() => []),
    sleep(3500, [], { ref: false })
  ]);
  return addresses.find(publicIP);
}
export async function locate(nodes) {
  let db;
  try { db = new Reader(await readFile(geoFile)); } catch { /* 地区未知 */ }
  const hosts = new Map(nodes.map(n => [n.p.server, null]));
  await pool([...hosts.keys()], 12, async h => hosts.set(h, await lookup(h)));
  for (const n of nodes) {
    const ip = hosts.get(n.p.server);
    const iso = ip && db?.get(ip)?.country?.iso_code;
    n.code = /^[A-Z]{2}$/.test(iso) ? iso : 'ZZ';
    n.region = n.code === 'ZZ' ? '未知地区' : regions.of(n.code);
    n.name = `${n.region} · ${n.p.type.toUpperCase()} · ${n.id.slice(0,6).toUpperCase()}`;
    if (ip) n.p = { ...n.p, server: ip };
    else n.status = 'skipped';
  }
}
async function sparePort() {
  const srv = createServer().listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const { port } = srv.address();
  srv.close();
  return port;
}
const children = new Set();
export function stopChecks() { for (const c of children) c.kill(); }
process.once('exit', stopChecks);
export function verified(delay, info) {
  const last = info?.extra?.[target]?.history?.at(-1);
  return Number.isInteger(delay) && delay > 0 && last?.delay === delay;
}
// A short-lived, loopback-only controller. No proxy listener or system network changes.
export async function check(nodes, onResult, timeout = 4500) {
  if (!nodes.length) return;
  const addr = `127.0.0.1:${await sparePort()}`;
  const secret = randomBytes(32).toString('hex');
  const dir = await mkdtemp(join(runtime, 'run-'));
  const file = join(dir, 'check.yaml');
  const config = { 'external-controller': addr, secret, 'log-level': 'error', 'allow-lan': false, 'unified-delay': false, 'geo-auto-update': false, rules: ['MATCH,REJECT'] };
  const query = new URLSearchParams({ url: target, expected: '204', timeout });
  async function api(path, ms = 1200) {
    const r = await fetch(`http://${addr}/${path}`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(ms), redirect: 'error' });
    if (!r.ok) { await r.body?.cancel(); return null; }
    return r.json();
  }
  let child, exited;
  try {
    const valid = [...nodes];
    for (let attempt = 0; attempt < 12; attempt++) {
      config.proxies = valid.map(n => ({ ...n.p, name: n.id }));
      if (!valid.length) return;
      await writeFile(file, JSON.stringify(config), { mode: 0o600 });
      child = spawn(exe, ['-d', dir, '-f', file], { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
      children.add(child);
      let log = '', ended = false;
      const capture = chunk => { log = (log + chunk).slice(-6000); };
      child.stdout.on('data', capture);
      child.stderr.on('data', capture);
      child.on('error', () => { ended = true; });
      exited = new Promise(resolve => child.once('close', () => { children.delete(child); ended = true; resolve(); }));
      let started = false;
      for (let i = 0; i < 50 && !ended; i++) {
        await sleep(100);
        const info = await api('version').catch(() => null);
        if (info?.version) { started = true; break; }
      }
      if (!started) {
        const bad = log.match(/proxy\s+(\d+)\s*:/i);
        if (!bad || !ended || +bad[1] >= valid.length) throw Error('Mihomo 启动失败，请检查内核或本地端口');
        onResult(valid.splice(+bad[1], 1)[0], null, 'skipped');
        continue;
      }
      await rm(file, { force: true });
      await pool(valid, 10, async n => {
        const path = `proxies/${n.id}`;
        let delay = null;
        try {
          const test = await api(`${path}/delay?${query}`, timeout + 1500);
          if (test?.delay && verified(test.delay, await api(path))) delay = test.delay;
        } catch { /* 检测超时或控制器无响应 */ }
        if (!ended) onResult(n, delay, delay ? 'ok' : 'failed');
      });
      if (ended) throw Error('检测内核意外退出');
      return;
    }
    throw Error('上游不兼容配置过多');
  } finally {
    if (child) { child.kill(); await exited; }
    await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
}
