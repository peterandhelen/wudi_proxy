import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const adminFile = process.env.NEKO_ADMIN_FILE || join(import.meta.dirname, '..', '.data', 'admin.json');
const kdf = promisify(scrypt);
const derive = (password, salt) => kdf(password, salt, 64, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 });
const normalize = email => typeof email === 'string' ? email.trim().toLowerCase() : '';
const lifetime = 12 * 3600;

export async function createAdmin(email, password) {
  email = normalize(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw Error('管理员邮箱格式错误');
  if (typeof password !== 'string' || password.length < 10 || password.length > 256) throw Error('密码长度应为 10–256 位');
  const salt = randomBytes(24).toString('hex');
  return { email, salt, hash: (await derive(password, salt)).toString('hex') };
}
export function readAdmin() {
  try {
    const admin = JSON.parse(readFileSync(adminFile, 'utf8'));
    if (!admin.email || !/^[0-9a-f]{48}$/.test(admin.salt) || !/^[0-9a-f]{128}$/.test(admin.hash)) throw Error();
    return admin;
  } catch { throw Error('未配置管理员，请先运行 node admin.mjs'); }
}
export class Auth {
  #sessions = new Map();
  #limits = new Map();
  #busy = 0;
  #admin;
  constructor(admin, secure) {
    this.#admin = admin;
    this.secure = secure;
    this.name = secure ? '__Host-neko' : 'neko';
  }
  cookie(sid) {
    return `${this.name}=${sid}; Max-Age=${sid ? lifetime : 0}; Path=/; HttpOnly; SameSite=Strict${this.secure ? '; Secure' : ''}`;
  }
  session(cookie = '', now = Date.now()) {
    const key = this.name + '=';
    const sid = cookie.split(';').map(c => c.trim()).find(c => c.startsWith(key))?.slice(key.length);
    if (this.#sessions.get(sid) > now) return sid;
    this.#sessions.delete(sid);
    return null;
  }
  logout(sid) { this.#sessions.delete(sid); }
  async login(input, ip, now = Date.now()) {
    for (const [key, item] of this.#limits) if (item.until <= now) this.#limits.delete(key);
    const limit = this.#limits.get(ip) || { count: 0, until: now + 600000 };
    if (limit.count >= 5 || this.#busy >= 2 || this.#limits.size > 4096) return { status: 429 };
    limit.count++;
    this.#limits.set(ip, limit);
    const password = input?.password;
    if (typeof password !== 'string' || password.length > 256) return { status: 401 };
    this.#busy++;
    try {
      const hash = await derive(password, this.#admin.salt);
      if (!timingSafeEqual(hash, Buffer.from(this.#admin.hash, 'hex')) || normalize(input?.email) !== this.#admin.email) return { status: 401 };
      this.#limits.delete(ip);
      const sid = randomBytes(32).toString('base64url');
      if (this.#sessions.size >= 16) this.#sessions.delete(this.#sessions.keys().next().value);
      this.#sessions.set(sid, now + lifetime * 1000);
      return { status: 200, sid };
    } finally { this.#busy--; }
  }
}
