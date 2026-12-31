import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { parseURI, parseFeed, uri, exportNodes, formatFor, publicIP } from '../lib/nodes.mjs';
import { fresh, merge, Sync, cachedCandidates, fetchFeed } from '../lib/sync.mjs';
import { target, verified } from '../lib/check.mjs';

// Synthetic data only. No network requests or access to the user's cache.
const b64 = s => Buffer.from(s).toString('base64');
const id = '12345678-4321-4680-8abc-123456789abc';
const samples = [
  `ss://${b64('aes-256-gcm:example:pass')}@ss.example.org:8888#one`,
  'vmess://' + b64(JSON.stringify({ v: '2', add:'vm.example.org', port:'443', id, net:'ws', type:'none', host:'example.org', path:'/socket?x=1', tls:'tls', aid:0 })),
  `vless://${id}@vl.example.org:443?security=tls&type=grpc&serviceName=demo&sni=example.org`,
  'trojan://test%3Ap%40ss@tr.example.org:443?type=ws&path=%2Fsocket&host=example.org',
  'hy2://test%2Bvalue@hy.example.org:443?sni=example.org'
];
const nodes = samples.map((line,i) => ({ name: `示例 ${i+1}`, p: parseURI(line) }));
for (const [i,type] of ['ss','vmess','vless','trojan','hysteria2'].entries()) {
  test(`${type} URI round trip`, () => {
    const { p, name } = nodes[i];
    assert.equal(p?.type, type);
    assert.deepEqual(parseURI(uri(p, name)), p);
  });
}
test('Ignore aliases and duplicates within and across feeds', () => {
  const text = [...samples,samples[0].replace('#one','#two'),'unknown://abc'].join('\r\n');
  const plain = parseFeed(text);
  assert.equal(plain.length, 5);
  assert.deepEqual(parseFeed(b64(text)), plain);
  assert.equal(merge([plain,plain]).length, 5);
});
test('Reject non-public destinations, broken configs and unsupported transports', () => {
  for (const addr of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','::1','fc00::1','::ffff:127.0.0.1']) {
    assert.equal(publicIP(addr), false);
    assert.equal(parseURI(`trojan://demo@${addr.includes(':')?'['+addr+']':addr}:443`), null);
  }
  for (const line of ['this is invalid','vmess://xxx','ss://bad','trojan://test@localhost:443',`vless://${id}@example.org:443?security=unknown`, `vless://${id}@example.org:443?type=unsupported`]) assert.equal(parseURI(line),null);
});
test('Client auto-detection and explicit override', () => {
  for (const [client, expected] of [['Clash.Meta','meta'],['Clash Verge','meta'],['Clash/1.0','clash'],['v2rayN','base64'],['Shadowrocket','base64'],['unknown','meta']]) assert.equal(formatFor('auto', client),expected);
  assert.equal(formatFor('plain','Clash.Meta'),'plain');
});
test('Clash YAML references only compatible proxies; empty exports are refused', () => {
  for (const fmt of ['meta','clash']) {
    const data = parse(exportNodes(nodes,fmt));
    assert.deepEqual(data.proxies.map(p=>p.type),fmt==='meta'?['ss','vmess','vless','trojan','hysteria2']:['ss','vmess','trojan']);
    assert.deepEqual(data['proxy-groups'][0].proxies,data.proxies.map(p=>p.name));
    assert.equal(data['allow-lan'],false);
  }
  assert.equal(exportNodes([nodes[2]],'clash'),null);
  assert.equal(exportNodes([],'meta'),null);
});
test('Base64 and TXT preserve connection fields', () => {
  for (const fmt of ['plain','base64']) assert.deepEqual(parseFeed(exportNodes(nodes,fmt)),nodes.map(n=>n.p));
});
test('Delay alone is insufficient: require matching HTTPS 204 result', () => {
  const history = delay => ({extra:{[target]:{history:[{delay}]}}});
  assert.equal(verified(103,history(103)),true);
  assert.equal(verified(103,history(0)),false);
  assert.equal(verified(103,{}),false);
  assert.equal(verified(0,history(0)),false);
});
test('Only fresh passing checks are exported, sorted by latency', () => {
  const now = Date.now();
  const entry = {status:'ok', time:now-2, delay:80};
  assert.equal(fresh(entry,now),true);
  const list = [entry,{...entry,delay:42},{...entry,time:now-70*60000},{...entry,time:now+60000},{...entry,delay:null},...['pending','failed','skipped'].map(status=>({...entry,status}))];
  const sync = Object.assign(Object.create(Sync.prototype),{nodes:list});
  assert.deepEqual(sync.usable.map(n=>n.delay),[42,80]);
});
test('Temporary failure falls back to the same file on GitHub Contents API', async () => {
  const feed = { url:'https://raw.githubusercontent.com/demo/repo/main/path/sub' };
  const seen = [];
  const result = await fetchFeed(feed, async (url, options) => {
    seen.push(url);
    if (seen.length === 1) throw new TypeError('network unavailable');
    assert.equal(options.headers.Accept, 'application/vnd.github.raw+json');
    return new Response(samples[0]);
  });
  assert.deepEqual(seen,[feed.url,'https://api.github.com/repos/demo/repo/contents/path/sub?ref=main']);
  assert.deepEqual(result,[nodes[0].p]);
});
test('Failed source cache is scoped, bounded, and produces only pending candidates', () => {
  const now = Date.now(), feed = {url:'https://raw.githubusercontent.com/demo/repo/main/sub'};
  const cached = {url:feed.url,time:now-60000,data:nodes.map(n=>n.p)};
  const error = new TypeError('network unavailable');
  const candidates = merge([cachedCandidates(feed,cached,error,now)]);
  assert.equal(candidates.length,5);
  assert.ok(candidates.every(n=>n.status==='pending' && !fresh(n)));
  assert.deepEqual(cachedCandidates(feed,cached,error,now+6*3600000),[]);
  assert.deepEqual(cachedCandidates(feed,cached,Error('HTTP 404'),now),[]);
  assert.deepEqual(cachedCandidates({url:'other'},cached,error,now),[]);
});
test('Source quality counts include shared nodes without repeating checks', async () => {
  const { sourceResults } = await import('../lib/sync.mjs');
  const groups = [[nodes[0].p], [nodes[0].p, nodes[1].p], []];
  const all = merge(groups);
  assert.equal(all.length, 2);
  assert.deepEqual(sourceResults(groups, all.slice(0,1)), [1,1,0]);
});
test('DNS aliases share one export and check, but different connection parameters stay separate', async () => {
  const { uniqueResolved, sourceResults } = await import('../lib/sync.mjs');
  const groups = [[nodes[0].p], [{ ...nodes[0].p, server: 'alias.example.org' }, { ...nodes[0].p, port: 8443 }]];
  const resolved = merge(groups).map(n => ({ ...n, name: n.id, p: { ...n.p, server: '8.8.8.8' } }));
  const unique = uniqueResolved(resolved);
  assert.equal(unique.length, 2);
  assert.deepEqual(sourceResults(groups, unique), [1, 2]);
  assert.equal(parseFeed(exportNodes(unique, 'base64')).length, 2);
  assert.equal(parse(exportNodes(unique, 'meta')).proxies.length, 2);
});
test('Private source configuration is required, ordered and limited to GitHub paths', async t => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { loadSources } = await import('../lib/sources.mjs');
  const work = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'neko-config-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const file = join(work, 'sources.json');
  assert.throws(() => loadSources(file), /sources\.json/);
  const sample = 'example-owner/example-repo/main/path/sub.txt';
  for (const paths of [[], {}, [sample, sample], ['https://example.org/a/b'], ['a/b/main/../sub'], [null]]) {
    writeFileSync(file, JSON.stringify(paths));
    assert.throws(() => loadSources(file), /sources\.json/);
  }
  writeFileSync(file, '\uFEFF' + JSON.stringify([sample, 'example-owner/another/main/list']));
  const sources = loadSources(file);
  assert.deepEqual(sources.map(s => s.name), ['example-owner/example-repo', 'example-owner/another']);
  assert.equal(sources[0].url, `https://raw.githubusercontent.com/${sample}`);
});
