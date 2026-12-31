import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { stringify } from 'yaml';

const b64 = s => Buffer.from(s).toString('base64');
const un64 = s => Buffer.from(s, 'base64').toString('utf8');
const enc = encodeURIComponent;
const unbracket = s => String(s).replace(/^\[|\]$/g, '');
const brace = s => isIP(s) === 6 ? `[${s}]` : s;
const ciphers = new Set(['aes-128-gcm','aes-192-gcm','aes-256-gcm','chacha20-ietf-poly1305','xchacha20-ietf-poly1305']);
const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 20);
export const idFor = p => hash(JSON.stringify(p));
export function publicIP(value) {
  if (!isIP(value)) return false;
  const ip = ipaddr.parse(value);
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3));
}
function host(value) {
  const h = unbracket(value).toLowerCase();
  if (publicIP(h)) return h;
  if (!isIP(h) && h.length < 254 && /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/.test(h) && !/\.(local|localhost|internal|lan|test|invalid|home|arpa)$/.test(h)) return h;
  throw Error('非公网地址');
}
function text(x, max = 256) {
  if (typeof x !== 'string' || !x || x.length > max || /[\x00-\x1F\x7F]/.test(x)) throw Error('非法参数');
  return x;
}
function base(type, server, port) {
  port = Number(port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('端口错误');
  return { type, server: host(server), port };
}
function transport(p, q) {
  const trojan = p.type === 'trojan';
  if (q.security && !['tls', 'reality', 'none'].includes(q.security)) throw Error('不支持的安全参数');
  if (p.type === 'vless' && q.encryption && q.encryption !== 'none') throw Error('不支持的加密方式');
  const tls = trojan || ['tls','reality'].includes(q.security);
  const net = q.type || 'tcp';
  if (!['tcp','ws','grpc'].includes(net) || (q.headerType && q.headerType !== 'none')) throw Error('不支持的传输');
  if (!trojan) p.tls = tls;
  if (tls) {
    const sni = q.sni || q.host || (!isIP(p.server) && p.server);
    if (sni) p[trojan ? 'sni' : 'servername'] = host(sni);
    if (q.fp && /^[a-z0-9_-]{1,25}$/i.test(q.fp)) p['client-fingerprint'] = q.fp;
    if (q.alpn) p.alpn = text(q.alpn).split(',').map(v => v.trim());
  }
  if (q.security === 'reality') {
    if (p.type !== 'vless' || !/^[\w-]{43}$/.test(q.pbk || '') || !/^(?:[0-9a-f]{2}){0,8}$/i.test(q.sid || '')) throw Error('Reality 参数不完整');
    p['reality-opts'] = { 'public-key': q.pbk, 'short-id': q.sid || '' };
    p['client-fingerprint'] ||= 'chrome';
  }
  if (q.flow) {
    if (p.type !== 'vless' || q.flow !== 'xtls-rprx-vision') throw Error('不支持的 flow');
    p.flow = q.flow;
  }
  p.network = net;
  if (net === 'ws') {
    const h = q.host || (!isIP(p.server) && p.server) || q.sni;
    p['ws-opts'] = { path: text(q.path || '/', 1024), ...(h && { headers: { Host: host(h) } }) };
  }
  if (net === 'grpc') p['grpc-opts'] = { 'grpc-service-name': text(q.serviceName || q.path || '/').replace(/^\//, '') };
  return p;
}
export function parseURI(input) {
  try {
    const line = input.trim().split('#')[0];
    if (line.length > 4096) return null;
    const separator = line.indexOf('://');
    if (separator <= 0 || /[\x00-\x1f]/.test(line)) return null;
    let type = line.slice(0, separator), body = line.slice(separator + 3);
    if (type === 'hy2') type = 'hysteria2';
    if (type === 'ss') {
      body = body.split('?')[0];
      if (!body.includes('@')) body = un64(body);
      const end = body.lastIndexOf('@');
      if (end < 1) return null;
      const url = new URL('ss://' + body.slice(end + 1));
      let auth = decodeURIComponent(body.slice(0, end));
      if (!auth.includes(':')) auth = un64(auth);
      const cipher = auth.split(':')[0];
      if (!ciphers.has(cipher) || /[?&]plugin=/.test(line)) return null;
      return { ...base(type, url.hostname, url.port), cipher, password: text(auth.slice(cipher.length + 1)) };
    }
    let p, q;
    if (type === 'vmess') {
      const v = JSON.parse(un64(body));
      p = base(type, v.add, v.port);
      p.uuid = text(v.id);
      p.alterId = Number(v.aid || 0);
      if (!Number.isInteger(p.alterId) || p.alterId < 0 || p.alterId > 64) return null;
      p.cipher = ['aes-128-gcm','chacha20-poly1305'].includes(v.scy) ? v.scy : 'auto';
      q = { ...v, type: v.net, security: v.tls, headerType: v.type };
    } else {
      if (!['vless','trojan','hysteria2'].includes(type)) return null;
      const u = new URL(line);
      p = base(type, u.hostname, u.port || 443);
      q = Object.fromEntries(u.searchParams);
      const user = text(decodeURIComponent(u.username));
      if (type === 'hysteria2') {
        p.password = u.password ? text(user + ':' + decodeURIComponent(u.password)) : user;
        if (q.sni || !isIP(p.server)) p.sni = host(q.sni || p.server);
        if (q.obfs === 'salamander') { p.obfs = q.obfs; p['obfs-password'] = text(q['obfs-password']); }
        return p;
      }
      if (type === 'trojan') p.password = u.password ? text(user + ':' + decodeURIComponent(u.password)) : user;
      else if (!u.password) p.uuid = user;
      else return null;
    }
    if (p.uuid && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p.uuid)) return null;
    return transport(p, q);
  } catch { return null; }
}
export function parseFeed(data) {
  const decoded = data.includes('://') ? data : un64(data);
  const nodes = new Map();
  for (const line of decoded.split(/\r?\n/, 3000)) {
    const p = parseURI(line);
    if (p) nodes.set(idFor(p), p);
  }
  return [...nodes.values()];
}
export function uri(p, name) {
  const addr = `${brace(p.server)}:${p.port}`;
  const tag = '#' + enc(name);
  if (p.type === 'ss') return `ss://${Buffer.from(p.cipher + ':' + p.password).toString('base64url')}@${addr}${tag}`;
  const ws = p['ws-opts'], grpc = p['grpc-opts'], reality = p['reality-opts'];
  const extra = { sni: p.sni || p.servername, fp: p['client-fingerprint'], alpn: p.alpn?.join(','), host: ws?.headers?.Host };
  if (p.type === 'vmess') return 'vmess://' + b64(JSON.stringify({ v: '2', ps: name, add: p.server, port: String(p.port), id: p.uuid, aid: String(p.alterId), scy: p.cipher, net: p.network, type: 'none', tls: p.tls ? 'tls' : '', path: ws?.path || grpc?.['grpc-service-name'], ...extra }));
  const q = { ...extra, type: p.network, flow: p.flow, path: ws?.path, serviceName: grpc?.['grpc-service-name'], pbk: reality?.['public-key'], sid: reality?.['short-id'], obfs: p.obfs, 'obfs-password': p['obfs-password'] };
  if (p.type === 'vless') q.encryption = 'none';
  if (p.type !== 'hysteria2') q.security = reality ? 'reality' : (p.tls || p.type === 'trojan' ? 'tls' : 'none');
  const query = new URLSearchParams(Object.entries(q).filter(([,v]) => v != null)).toString();
  return `${p.type}://${enc(p.uuid || p.password)}@${addr}${query ? '?' + query : ''}${tag}`;
}
export function formatFor(format, ua = '') {
  if (format !== 'auto') return format;
  if (/mihomo|clash[ ._-]?(meta|verge)|flclash|stash/i.test(ua)) return 'meta';
  if (/clash/i.test(ua)) return 'clash';
  if (/v2ray|shadowrocket|hiddify|nekobox|v2box|happ|quantumult|surfboard/i.test(ua)) return 'base64';
  return 'meta';
}
export const formats = ['auto','meta','clash','base64','plain'];
export function exportNodes(nodes, format) {
  const supported = format === 'clash' ? nodes.filter(n => ['ss','vmess','trojan'].includes(n.p.type) && n.p.network !== 'grpc') : nodes;
  if (!supported.length) return null;
  if (format === 'meta' || format === 'clash') {
    const proxies = supported.map(n => {
      const p = { name: n.name, ...n.p };
      if (format === 'clash') delete p['client-fingerprint'];
      return p;
    });
    return stringify({ mode: 'rule', 'allow-lan': false, proxies, 'proxy-groups': [{ name: 'NekoLink', type: 'select', proxies: proxies.map(p => p.name) }], rules: ['MATCH,NekoLink'] }, { lineWidth: 0 });
  }
  const result = supported.map(n => uri(n.p, n.name)).join('\n');
  return format === 'base64' ? b64(result) : result;
}
