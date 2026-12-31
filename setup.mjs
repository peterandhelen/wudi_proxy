import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { Reader } from 'mmdb-lib';
import { join } from 'node:path';

export const runtime = process.env.NEKO_RUNTIME || join(import.meta.dirname, '.runtime');
export const exe = process.env.MIHOMO_PATH || join(runtime, 'mihomo-1.19.36.exe');
export const geoFile = join(runtime, 'country.mmdb');
const sha = data => createHash('sha256').update(data).digest('hex');
const zipHash = 'db4f54de11ebc2e8dcfeb1fe5bee722a4cdcafe66c5f79fc652a55ad98911609';
const binaryHash = 'b52a72e207ada0074425e75e7bdf8c0cfdf30d5db507a6d9bc52acd7efa1a74b';
async function download(url, digest) {
  const cached = process.env.NEKO_SETUP_DIR && join(process.env.NEKO_SETUP_DIR, url.endsWith('.zip') ? 'mihomo.zip' : 'country.mmdb');
  let data;
  if (cached && existsSync(cached)) data = readFileSync(cached);
  else {
    const res = await fetch(url, { signal: AbortSignal.timeout(240000) });
    if (!res.ok) throw Error('GitHub 下载失败：' + res.status);
    data = Buffer.from(await res.arrayBuffer());
  }
  if (digest !== sha(data)) throw Error('文件 SHA-256 校验失败，请重新安装');
  return data;
}
function store(path, data) {
  writeFileSync(path + '.tmp', data, { mode: 0o600 });
  renameSync(path + '.tmp', path);
}
async function core() {
  if (process.env.MIHOMO_PATH) {
    if (!existsSync(exe)) throw Error('请检查 MIHOMO_PATH');
    return;
  }
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('此平台请设置 MIHOMO_PATH 为本机 Mihomo 可执行文件路径');
  if (existsSync(exe) && sha(readFileSync(exe)) === binaryHash) return;
  console.log('正在从 MetaCubeX/mihomo 下载 v1.19.36…');
  const zip = await download('https://github.com/MetaCubeX/mihomo/releases/download/v1.19.36/mihomo-windows-amd64-compatible-v1.19.36.zip', zipHash);
  const files = unzipSync(zip);
  const binary = files[Object.keys(files).find(k => /^mihomo-[\w.-]+\.exe$/.test(k))];
  if (!binary || sha(binary) !== binaryHash) throw Error('内核程序校验失败');
  store(exe, binary);
  console.log('Mihomo 下载并校验成功');
}
async function geo(force) {
  if (!force && existsSync(geoFile)) return;
  console.log('正在安装 DB-IP Country Lite…');
  const res = await fetch('https://api.github.com/repos/sapics/ip-location-db/releases/tags/latest', { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Error('数据库发布信息不可用');
  const asset = (await res.json()).assets.find(a => a.name === 'dbip-country.mmdb');
  const data = await download('https://github.com/sapics/ip-location-db/releases/download/latest/dbip-country.mmdb', asset.digest.split(':')[1]);
  new Reader(data);
  store(geoFile, data);
  console.log('归属地数据库校验成功');
}
export async function setup(forceGeo = false) {
  mkdirSync(runtime, { recursive: true });
  await Promise.all([core(), geo(forceGeo).catch(err => console.warn('归属地库暂不可用，将显示未知：' + err.message))]);
}
if (import.meta.main) await setup(process.argv.includes('--geo'));
