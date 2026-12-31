import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { dirname } from 'node:path';
import { mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { adminFile, createAdmin } from './lib/auth.mjs';

let email, password;
if (process.stdin.isTTY) {
  let mute = false;
  const output = new Writable({ write(chunk, encoding, callback) { if (!mute) process.stdout.write(chunk); callback(); } });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  try {
    email = await rl.question('管理员邮箱：');
    process.stdout.write('新密码（输入不回显）：');
    mute = true;
    password = await rl.question('');
    process.stdout.write('\n确认密码：');
    if (password !== await rl.question('')) throw Error('两次输入的密码不一致');
    console.log();
  } finally { rl.close(); }
} else {
  let input = '';
  for await (const part of process.stdin) input += part;
  ({ email, password } = JSON.parse(input));
}
const admin = await createAdmin(email, password);
mkdirSync(dirname(adminFile), { recursive: true, mode: 0o700 });
writeFileSync(adminFile + '.tmp', JSON.stringify(admin), { mode: 0o600, flag: 'wx' });
renameSync(adminFile + '.tmp', adminFile);
console.log('管理员已配置，重启后生效。');
