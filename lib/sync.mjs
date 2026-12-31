import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { parseFeed, idFor } from './nodes.mjs';
import { loadSources } from './sources.mjs';
import { locate, check } from './check.mjs';

const dir = process.env.NEKO_DATA || join(import.meta.dirname, '..', '.data');
const mins = 60_000;
export const intervals = [5, 15, 30, 60];
const ttl = 70 * mins;
function load(name, fallback) {
  try { return JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { return fallback; }
}
function save(name, data) {
  const path = join(dir, name);
  writeFileSync(path + '.tmp', JSON.stringify(data), { mode: 0o600 });
  renameSync(path + '.tmp', path);
}
function transient(e) {
  return e instanceof TypeError || e.name === 'TimeoutError' || /^HTTP (403|408|429|5\d\d)$/.test(e.message);
}
export async function fetchFeed(feed, request = fetch) {
  try { return await readFeed(feed.url, request); }
  catch (e) {
    if (!transient(e)) throw e;
    const [,owner,repo,ref,...file] = new URL(feed.url).pathname.split('/');
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${file.join('/')}?ref=${ref}`;
    return readFeed(url, request, { Accept: 'application/vnd.github.raw+json' });
  }
}
export function cachedCandidates(feed, entry, error, now = Date.now()) {
  if (!transient(error) || entry?.url !== feed.url || !Array.isArray(entry.data)) return [];
  const age = now - entry.time;
  return age >= 0 && age < 360 * mins ? entry.data : [];
}
async function readFeed(url, request, headers = {}) {
  const r = await request(url, { headers, redirect: 'error', signal: AbortSignal.timeout(18000) });
  if (!r.ok) { await r.body?.cancel(); throw Error(`HTTP ${r.status}`); }
  const chunks = [];
  let length = 0;
  for await (const chunk of r.body) {
    length += chunk.length;
    if (length > 2_000_000) throw Error('文件超过 2 MB');
    chunks.push(chunk);
  }
  const list = parseFeed(Buffer.concat(chunks).toString());
  if (!list.length) throw Error('没有可解析的节点');
  return list.slice(0, 500);
}
export function merge(groups) {
  const all = new Map();
  for (const [index, group] of groups.entries()) for (const p of group) {
    const id = idFor(p);
    if (!all.has(id)) all.set(id, { id, p, source: index, status: 'pending', delay: null });
  }
  return [...all.values()];
}
// Different hostnames can resolve to exactly the same connection. Preserve the
// original IDs for per-feed reporting without retesting or exporting aliases.
export function uniqueResolved(nodes) {
  const unique = new Map();
  for (const node of nodes) {
    const key = idFor(node.p);
    const first = unique.get(key);
    if (!first) unique.set(key, node);
    else (first.aliases ??= []).push(node.id);
  }
  return [...unique.values()];
}
export function sourceResults(groups, usable) {
  const passed = new Set(usable.flatMap(n => [n.id, ...(n.aliases || [])]));
  return groups.map(group => group.filter(p => passed.has(idFor(p))).length);
}
export function fresh(n, now = Date.now()) {
  return n.status === 'ok' && n.delay > 0 && n.time > now - ttl && n.time <= now;
}
export class Sync {
  constructor(notify) {
    const feeds = loadSources(process.env.NEKO_SOURCES_FILE || join(dir, 'sources.json'));
    this.feeds = feeds;
    mkdirSync(dir, { recursive: true });
    this.notify = notify;
    const conf = load('settings.json', {});
    this.token = conf.token || randomBytes(18).toString('base64url');
    this.interval = intervals.includes(conf.interval) ? conf.interval : 15;
    this.enabled = feeds.map((_, i) => conf.enabled?.[i] !== false);
    this.persist();
    const saved = load('snapshot.json', {});
    this.nodes = uniqueResolved(saved.nodes || []);
    this.history = saved.history || [];
    this.last = saved.last || null;
    this.sources = feeds.map(({ name }, i) => ({ name, ...saved.sources?.[i] }));
    this.busy = false;
    this.next = 0;
    this.error = '';
    this.finished = 0;
    this.total = 0;
    this.phase = '';
  }
  persist() {
    const { token, interval, enabled } = this;
    save('settings.json', { token, interval, enabled });
  }
  rotateToken() {
    this.token = randomBytes(32).toString('base64url');
    this.persist();
    this.notify();
  }
  saveSnapshot() {
    const { nodes, history, last, sources } = this;
    save('snapshot.json', { nodes, history, last, sources });
  }
  schedule() {
    clearTimeout(this.timer);
    this.next = Date.now() + this.interval * mins;
    this.timer = setTimeout(() => this.run(), this.interval * mins);
  }
  configure({ interval, enabled }) {
    if (this.busy || !intervals.includes(interval) || !Array.isArray(enabled) || enabled.length !== this.feeds.length || !enabled.some(Boolean) || enabled.some(v => typeof v !== 'boolean')) return false;
    const changed = this.enabled.some((v, i) => v !== enabled[i]);
    this.enabled = enabled;
    this.interval = interval;
    this.persist();
    if (changed) {
      this.nodes = this.nodes.filter(n => enabled[n.source]);
      this.saveSnapshot();
      this.run();
    } else { this.schedule(); this.notify(); }
    return true;
  }
  get usable() { return this.nodes.filter(n => fresh(n)).sort((a,b) => a.delay - b.delay); }
  state() {
    const { last, next, phase, finished, total, error, busy, interval, enabled, sources, history } = this;
    const nodes = this.nodes.map(({ id, p, source, code, region, status, time, delay }) => ({
      id, source, code, region, time, delay, ip: p.server, port: p.port, type: p.type,
      status: status === 'ok' && !fresh({ status, time, delay }) ? 'stale' : status,
      classic: ['ss','vmess','trojan'].includes(p.type) && p.network !== 'grpc'
    }));
    return { last, next, phase, finished, total, error, busy, interval, enabled, sources, history, nodes, path: `/sub/${this.token}` };
  }
  async run() {
    if (this.busy) return;
    clearTimeout(this.timer);
    this.busy = true;
    this.phase = '同步订阅源';
    this.error = '';
    this.finished = this.total = this.next = 0;
    this.notify();
    try {
      const cache = load('feeds.json', {});
      const groups = await Promise.all(this.feeds.map(async (feed, i) => {
        if (!this.enabled[i]) {
          delete cache[i];
          this.sources[i] = { name: feed.name };
          return [];
        }
        const status = this.sources[i] = { name: feed.name, count: 0, error: '' };
        try {
          const data = await fetchFeed(feed);
          status.count = data.length;
          cache[i] = { url: feed.url, time: Date.now(), data };
          return data;
        } catch (e) {
          status.error = /^HTTP \d+|^没有|^文件/.test(e.message) ? e.message : '网络异常或请求超时';
          const candidates = cachedCandidates(feed, cache[i], e);
          if (candidates.length) {
            status.cached = true;
            status.count = candidates.length;
            status.error = `源暂不可用，复检缓存 ${status.count} 条`;
          } else delete cache[i];
          return candidates;
        } finally { status.time = Date.now(); this.notify(); }
      }));
      save('feeds.json', cache);
      const raw = merge(groups);
      if (!raw.length) throw Error('订阅源均未返回有效数据，请检查 GitHub 连接。');
      this.total = raw.length;
      this.phase = '解析归属地';
      this.notify();
      await locate(raw);
      const nodes = uniqueResolved(raw);
      this.total = nodes.length;
      this.phase = '检测节点';
      this.finished = nodes.filter(n => n.status === 'skipped').length;
      const prev = new Map(this.usable.map(n => [n.id, n]));
      const candidates = nodes.filter(n => n.status === 'pending').sort((a,b) => (prev.get(a.id)?.delay || Infinity) - (prev.get(b.id)?.delay || Infinity));
      // Keep only recently verified entries while their new checks are pending.
      this.nodes = nodes.map(n => {
        const old = prev.get(n.id);
        return n.status === 'pending' && !this.sources[n.source].cached && old?.p.server === n.p.server
          ? { ...n, time: old.time, delay: old.delay, status: 'ok' } : n;
      });
      const index = new Map(nodes.map((n,i) => [n.id,i]));
      this.notify();
      await check(candidates, (n, delay, status) => {
        Object.assign(n, { delay, status, time: Date.now() });
        this.nodes[index.get(n.id)] = n;
        this.finished++;
        this.notify();
      });
      this.last = Date.now();
      const ok = this.usable;
      sourceResults(groups, ok).forEach((passed, i) => {
        if (this.enabled[i]) this.sources[i].passed = passed;
      });
      const avg = ok.length ? Math.round(ok.reduce((a,n) => a+n.delay,0) / ok.length) : null;
      this.history = [...this.history, { time: this.last, total: nodes.length, ok: ok.length, regions: new Set(ok.map(n => n.code).filter(v => v !== 'ZZ')).size, avg }].slice(-24);
      this.saveSnapshot();
      console.log(`${new Date().toLocaleTimeString()} 同步完成：${ok.length}/${nodes.length} 通过 HTTPS 验证`);
    } catch (e) {
      this.error = /^(订阅源|检测内核|Mihomo|上游)/.test(e.message) ? e.message : '本轮更新失败，请检查本地文件权限和检测环境。';
      console.warn(this.error);
    } finally {
      this.phase = '';
      this.busy = false;
      this.schedule();
      this.notify();
    }
  }
}
