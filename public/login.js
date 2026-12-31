const form = document.getElementById('login');
const status = document.getElementById('warning');
const password = document.getElementById('password');
const toggle = document.getElementById('reveal');
const button = document.getElementById('enter');

toggle.addEventListener('click', () => {
  const show = password.type === 'password';
  password.type = show ? 'text' : 'password';
  toggle.setAttribute('aria-pressed', String(show));
  toggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
});
form.addEventListener('submit', async e => {
  e.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = '';
  try {
    const res = await fetch('/api/login', {
      method: 'POST', headers: { 'Content-Type':'application/json', 'X-NekoLink':'local' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))), signal: AbortSignal.timeout(15000)
    });
    if (res.ok) { location.replace('/'); return; }
    status.textContent = res.status === 429 ? '尝试过于频繁，请 10 分钟后再试。' : res.status === 401 ? '邮箱或密码不正确，请重试。' : '登录失败，请刷新后重试。';
    password.value = '';
    password.focus();
  } catch { status.textContent = '暂时无法连接服务，请检查网络。'; }
  finally { button.disabled = false; }
});
