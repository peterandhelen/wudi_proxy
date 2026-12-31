import { icon } from './icons.js';
const $ = id => document.getElementById(id);
const escaped = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const clock = t => t ? new Date(t).toLocaleTimeString('zh-CN', { hour12: false }) : '—';
const date = t => t ? new Date(t).toLocaleDateString('zh-CN',{ month:'2-digit', day:'2-digit' }) + ' ' + clock(t) : '—';
const protocols = { ss:'SS', vmess:'VMess', vless:'VLESS', trojan:'Trojan', hysteria2:'Hysteria2' };
const labels = { ok:'可用', pending:'待检测', skipped:'已跳过', stale:'已过期', failed:'不可用' };
const reasons = { ok:'已通过 HTTPS 204 检测', pending:'尚未完成验证', skipped:'地址解析失败、非公网或内核不兼容', stale:'检测记录超过 70 分钟', failed:'请求超时、转发失败或未返回 204' };
const formats = { auto:'自动识别客户端', meta:'Clash Meta / Mihomo · YAML', clash:'传统 Clash · YAML', base64:'V2Ray / Shadowrocket · Base64', plain:'通用链接列表 · TXT' };
const favorite = new Set(JSON.parse(localStorage.getItem('neko-stars') || '[]'));
const size = 10;
let state = { nodes:[], sources:[], history:[], enabled:[], busy:true }, online = false;
let starred = false, page = 1, order = 1, toastTimer, request = 0;
let format = localStorage.getItem('neko-format') || 'auto';
if (!Object.hasOwn(formats, format)) format = 'auto';
const usable = () => state.nodes.filter(n => n.status === 'ok');
const supported = () => usable().filter(n => format !== 'clash' || n.classic);
const sub = () => `${location.origin}${state.path}?format=${format}`;
const address = n => `${n.ip.includes(':') ? '['+n.ip+']' : n.ip}:${n.port}`;
for (const i of document.querySelectorAll('[data-icon]')) i.outerHTML = icon(i.dataset.icon);
function theme(dark) {
  document.documentElement.classList.toggle('dark', dark);
  $('theme').innerHTML = icon(dark ? 'sun' : 'moon');
  localStorage.setItem('neko-theme', dark ? 'dark' : 'light');
}
theme(localStorage.getItem('neko-theme') === 'dark');
$('theme').onclick = () => theme(!document.documentElement.classList.contains('dark'));
function toast(msg) {
  const el = $('toast');
  ($('modal').open ? $('modal') : document.body).append(el);
  el.hidden = false;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.hidden = true, 2700);
}
function modal(title, body) {
  $('dialogTitle').textContent = title;
  $('body').innerHTML = body;
  if (!$('modal').open) $('modal').showModal();
  $('modal').scrollTop = 0;
}
$('close').onclick = () => $('modal').close();
$('modal').onclick = e => {
  if (e.target !== $('modal')) return;
  const { left, right, top, bottom } = e.target.getBoundingClientRect();
  if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) $('modal').close();
};
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch {
    modal('手动复制', '<p>浏览器未授予剪贴板权限，请复制下方已选中的内容。</p><textarea id="manual" readonly></textarea>');
    $('manual').value = text;
    $('manual').select();
  }
}
async function post(url, data = {}) {
  const r = await fetch('/api/' + url, { method:'POST', headers:{ 'X-NekoLink':'local', 'Content-Type':'application/json' }, body:JSON.stringify(data) });
  if (r.status === 401) return expired();
  if (!r.ok) throw Error(await r.text());
  await update();
}
function stats() {
  const ok = usable();
  const avg = ok.length ? Math.round(ok.reduce((sum,n) => sum+n.delay,0)/ok.length) : '—';
  const items = [
    ['server','收集节点',state.nodes.length, '解析并去重后的节点数量'],
    ['activity','可用节点',ok.length, '通过 HTTPS 转发验证的节点'],
    ['globe','覆盖地区',new Set(state.nodes.map(n => n.code).filter(c => c !== 'ZZ')).size,'所有已收集节点的服务器 IP 归属地，不代表出口地址'],
    ['bolt','平均延迟',avg,'可用节点的平均 HTTPS 检测耗时']
  ];
  $('stats').innerHTML = items.map(([key,label,value,hint]) => `<article class="${key}" title="${hint}"><div class="statIcon">${icon(key)}</div><div class="statText"><span>${label}</span><strong>${value}${key === 'bolt' ? '<small>ms</small>' : ''}</strong></div><div class="stamp">${icon(key)}</div></article>`).join('');
}
function options(id, first, items) {
  const el = $(id);
  const html = `<option value="">${first}</option>` + items.map(([key,label]) => `<option value="${escaped(key)}">${escaped(label)}</option>`).join('');
  if (el.innerHTML === html) return;
  const value = el.value;
  el.innerHTML = html;
  el.value = items.some(([k]) => k === value) ? value : '';
}
function drawFilters() {
  const base = state.nodes.filter(n => (!starred || favorite.has(n.id)) && (!$('only').checked || n.status === 'ok'));
  const regions = new Map(base.map(n => [n.code,n.region]));
  options('region','全部地区',[...regions].sort((a,b) => a[1].localeCompare(b[1], 'zh-CN')));
  options('protocol','全部协议',[...new Set(base.map(n => n.type))].sort().map(k => [k,protocols[k]]));
}
function signal(delay) {
  if (!delay) return '—';
  const level = delay < 400 ? 'fast' : delay < 1000 ? 'mid' : 'slow';
  return `<span class="delay ${level}"><i><b></b><b></b><b></b><b></b></i>${delay} ms</span>`;
}
function row(n) {
  const fav = favorite.has(n.id), ok = n.status === 'ok';
  const flag = n.code === 'ZZ' ? icon('globe') : `<img src="/flags/${n.code}.svg" alt="">`;
  return `<tr data-id="${n.id}">
    <td><button class="place" title="查看节点详情">${flag}<span>${escaped(n.region)}</span></button></td>
    <td class="address"><button class="endpoint" title="${escaped(address(n))} · 点击查看详情">${escaped(address(n))}</button></td>
    <td><span class="protocol ${n.type}">${protocols[n.type]}</span></td><td>${signal(ok ? n.delay : null)}</td>
    <td class="status"><span class="${n.status}" title="${reasons[n.status]}"><em></em>${labels[n.status]}</span></td>
    <td class="time" title="${date(n.time)}">${clock(n.time)}</td>
    <td><div class="rowActions"><button class="square fav ${fav ? 'saved' : ''}" title="${fav ? '取消收藏':'收藏节点'}" aria-label="${fav ? '取消收藏':'收藏节点'}">${icon('star')}</button><button class="copy" ${ok && online ? '' : 'disabled'} title="${ok ? '复制完整节点链接' : reasons[n.status]}" aria-label="复制节点">${icon('copy')}<span>复制</span></button></div></td></tr>`;
}
function table(reset = false) {
  if (reset) page = 1;
  const q = $('query').value.trim().toLowerCase();
  const matches = state.nodes.filter(n => (!starred || favorite.has(n.id)) && (!$('only').checked || n.status === 'ok') && (!$('region').value || n.code === $('region').value) && (!$('protocol').value || n.type === $('protocol').value) && [address(n), n.code, n.type, n.region, state.sources[n.source]?.name].join(' ').toLowerCase().includes(q));
  matches.sort((a,b) => (b.status === 'ok') - (a.status === 'ok') || order * ((a.delay || 0)-(b.delay || 0)));
  const count = matches.length, pages = Math.max(1, Math.ceil(count / size));
  page = Math.min(pages, Math.max(1,page));
  $('heading').textContent = starred ? '我的收藏' : '节点列表';
  $('badge').textContent = count;
  $('rows').innerHTML = matches.slice((page-1)*size,page*size).map(row).join('');
  $('empty').hidden = !!count;
  if (!count) {
    const filtered = q || $('region').value || $('protocol').value;
    const message = filtered ? '没有符合筛选条件的节点' : starred ? '暂无匹配的收藏，点击星标收藏节点' : state.busy ? `${state.phase || '加载中'}，通过验证后将在这里显示` : '暂无通过验证的节点，稍后再试或关闭「仅看可用」';
    $('empty').innerHTML = `<img src="/logo.svg" alt=""><span>${message}</span>${filtered ? '<button id="clear">清空筛选</button>':''}`;
    if (filtered) $('clear').onclick = resetFilters;
  }
  $('range').textContent = `共 ${count} 个节点`;
  const nums = [1,...Array.from({length:3},(_,i)=>page+i-1),pages].filter((n,i,a) => n > 0 && n <= pages && a.indexOf(n) === i);
  $('pages').innerHTML = `<button data-page="${page-1}" aria-label="上一页" ${page===1?'disabled':''}>${icon('left')}</button>` + nums.map((n,i) => (n-nums[i-1]>1 ? '<span>…</span>' : '')+`<button data-page="${n}" class="${n === page ? 'current':''}">${n}</button>`).join('') + `<button data-page="${page+1}" aria-label="下一页" ${page===pages?'disabled':''}>${icon('right')}</button>`;
}
function resetFilters() {
  $('query').value = $('region').value = $('protocol').value = '';
  drawFilters(); table(true);
}
function view(stars) {
  starred = stars;
  $('stars').classList.toggle('active',stars);
  $('home').classList.toggle('active',!stars);
  resetFilters();
}
$('stars').onclick = () => view(true);
$('home').onclick = () => view(false);
$('only').onchange = () => { drawFilters(); table(true); };
$('query').oninput = $('region').onchange = $('protocol').onchange = () => table(true);
$('sort').onclick = () => {
  order *= -1;
  $('sort').parentElement.setAttribute('aria-sort',order > 0 ? 'ascending' : 'descending');
  $('sort').innerHTML = `延迟 ${order > 0 ? '↑' : '↓'}`;
  table(true);
};
$('pages').onclick = e => {
  const n = e.target.closest('[data-page]');
  if (n) { page = Number(n.dataset.page); table(); $('panel').scrollIntoView({ block:'start' }); }
};
async function copyNode(id) {
  try {
    const r = await fetch('/api/copy/' + id);
    if (r.status === 401) return expired();
    if (!r.ok) return toast('节点已失效，请重新选择');
    await copy(await r.text(),'已复制节点链接');
  } catch { toast('复制失败，请检查服务连接'); }
}
$('rows').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const id = b.closest('tr').dataset.id;
  const n = state.nodes.find(v => v.id === id);
  if (!n) return;
  if (b.classList.contains('fav')) {
    if (favorite.has(id)) favorite.delete(id); else favorite.add(id);
    localStorage.setItem('neko-stars', JSON.stringify([...favorite]));
    drawFilters(); table(); toast(favorite.has(id) ? '已添加到我的收藏' : '已取消收藏');
  } else if (b.classList.contains('copy')) copyNode(id);
  else {
    modal('节点详情', `<div class="detail">${[['服务器 IP 归属地',n.region],['地址',address(n)],['协议',protocols[n.type]],['来源',state.sources[n.source]?.name],['最近检测',date(n.time)],['结果',reasons[n.status]]].map(([k,v]) => `<p>${k}<b>${escaped(v)}</b></p>`).join('')}</div><p>归属地基于服务器 IP 推断，可能与实际出口位置不同。</p><button id="single" class="primary" ${n.status === 'ok'?'':'disabled'}>${icon('copy')}复制节点链接</button>`);
    $('single').onclick = () => copyNode(id);
  }
};
function subscriptionState() {
  const allowed = online && supported().length > 0;
  $('copySub').disabled = !allowed;
  $('copySub').title = `${formats[format]} · ${supported().length} 个节点`;
  if (!$('subLink')) return;
  $('subLink').value = state.path ? sub() : '';
  $('subCount').textContent = `${supported().length} 个兼容节点`;
  $('copyLink').disabled = $('download').disabled = !allowed;
  $('help').textContent = !supported().length ? '此格式暂无兼容节点，请尝试其他格式或等待更新。' : format === 'auto' ? '根据客户端请求自动返回 YAML 或 Base64，无法识别时默认返回 Mihomo YAML。' : format === 'clash' ? '仅保留兼容的 SS、VMess 和 Trojan 节点，不含 gRPC。' : '请确认客户端支持此格式以及节点所用协议。';
}
function subscriptions() {
  const scope = location.protocol === 'https:' ? '可在你的其他设备上导入。' : '本地地址仅限同一台电脑使用。';
  modal('订阅管理', `<div class="settingLine"><b>订阅格式</b><span id="subCount"></span></div><select id="format">${Object.entries(formats).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select><p id="help"></p><input id="subLink" aria-label="订阅地址" readonly><div class="buttons"><button id="copyLink" class="primary">${icon('copy')}复制订阅地址</button><button id="download">${icon('download')}下载配置</button></div><p>将地址粘贴到客户端的「订阅 / 从 URL 导入」。${scope}订阅包含全部已验证且兼容的节点，不受列表筛选影响。</p><p>持有链接即可读取订阅，请勿公开。若链接泄露，请重置。</p><button id="rotate">重置订阅地址</button>`);
  $('rotate').onclick = async () => {
    if (!confirm('重置后旧地址立即失效，所有设备需要重新导入。确定继续？')) return;
    try { await post('rotate'); toast('订阅地址已重置，请重新复制'); } catch (e) { toast(e.message); }
  };
  $('format').value = format;
  $('format').onchange = e => { format = e.target.value; localStorage.setItem('neko-format',format); subscriptionState(); };
  $('subLink').onclick = e => e.target.select();
  $('copyLink').onclick = copySub;
  $('download').onclick = () => {
    const a = document.createElement('a'); a.href = sub(); a.download = 'NekoLink.' + (['base64','plain'].includes(format) ? 'txt':'yaml'); a.click();
  };
  subscriptionState();
}
function copySub() { if (supported().length && online) copy(sub(), `订阅地址已复制 · ${formats[format]}`); }
$('copySub').onclick = copySub;
$('subscriptions').onclick = $('chooseFormat').onclick = subscriptions;
$('settings').onclick = () => {
  modal('同步设置', `<b>自动更新间隔</b><select id="interval">${[5,15,30,60].map(n => `<option value="${n}">每 ${n} 分钟</option>`).join('')}</select><div class="settingLine"><b>GitHub 公开订阅源</b><span>通过 / 候选</span></div><div id="feeds">${state.sources.map((s,i) => `<label><input type="checkbox" ${state.enabled[i]?'checked':''}><span>${escaped(s.name)}</span><small></small></label>`).join('')}</div><p>共享节点仅检测一次，各源分别计数。至少保留一个有权使用的来源。更改后立即同步，只有通过 HTTPS 204 检测的节点才会导出。</p><button class="primary" id="save">保存设置</button>`);
  $('interval').value = state.interval;
  saveState();
  $('save').onclick = async () => {
    const enabled = [...document.querySelectorAll('#feeds input')].map(c => c.checked);
    if (!enabled.some(Boolean)) return toast('请至少保留一个订阅源');
    try { await post('settings',{ enabled, interval:Number($('interval').value) }); $('modal').close(); toast('设置已保存'); }
    catch (e) { toast(e.message); }
  };
};
function saveState() {
  if (!$('save')) return;
  document.querySelectorAll('#feeds small').forEach((el,i) => {
    const s = state.sources[i];
    el.textContent = !state.enabled[i] ? '已停用' : s.cached ? `缓存 ${s.passed ?? '…'} / ${s.count}` : s.error || (s.time ? `${s.passed ?? '…'} / ${s.count}` : '同步中');
  });
  $('save').disabled = !online || state.busy;
  $('save').textContent = !online ? '服务未连接' : state.busy ? '检测完成后可保存' : '保存设置';
}
function logContent() {
  return `<p>${state.busy ? `${state.phase} ${state.finished}/${state.total}` : `下次更新 ${clock(state.next)}`} · 保留最近 24 轮完成记录</p><div class="log"><b>完成时间</b><b>可用 / 总数</b><b>平均延迟</b></div>${state.history.slice().reverse().map(x => `<div class="log"><span>${date(x.time)}</span><span>${x.ok} / ${x.total}</span><span>${x.avg ? x.avg+' ms' : '—'}</span></div>`).join('') || '<p>等待首次检测完成</p>'}`;
}
$('logs').onclick = () => modal('同步记录', `<div id="logContent">${logContent()}</div>`);
$('refresh').onclick = async () => {
  $('refresh').disabled = true;
  try { await post('refresh'); }
  catch (e) { toast(e.message); await update(); }
};
function render() {
  const { busy, phase, finished, total, interval, last, error } = state;
  $('service').classList.toggle('offline',!online);
  $('service').lastElementChild.textContent = online ? '服务在线' : '重新连接';
  $('refresh').disabled = !online || busy;
  $('refresh').classList.toggle('busy',busy && online);
  $('refresh').lastElementChild.textContent = busy && online ? '更新中' : '立即更新';
  $('refresh').setAttribute('aria-label', $('refresh').lastElementChild.textContent);
  $('updated').textContent = !online ? '服务未连接' : busy ? `${phase}${total ? ` ${finished}/${total}` : ''}` : last ? `上次更新 ${clock(last)}` : '尚未完成更新';
  $('schedule').textContent = interval ? `每 ${interval} 分钟自动更新` : '';
  const failed = state.sources.filter((s,i) => state.enabled[i] && s.error).length;
  const notice = !online ? '服务连接已中断，正在重连。' : error || (!busy && failed ? `${failed} 个订阅源未能同步，请在设置中查看。` : '');
  $('notice').textContent = notice;
  $('notice').hidden = !notice;
  stats(); drawFilters(); table(); subscriptionState(); saveState();
  if ($('logContent')) $('logContent').innerHTML = logContent();
}
async function update() {
  const seq = ++request;
  try {
    const res = await fetch('/api/state', { signal: AbortSignal.timeout(6000) });
    if (res.status === 401) return expired();
    if (!res.ok) throw Error();
    const data = await res.json();
    if (seq !== request) return;
    state = data; online = true;
  } catch { if (seq !== request) return; online = false; }
  render();
}
const stream = new EventSource('/api/events');
function expired() {
  stream.close();
  location.replace('/login');
}
stream.addEventListener('expired', expired);
$('logout').onclick = async () => {
  try {
    const res = await fetch('/api/logout', { method:'POST', headers:{ 'X-NekoLink':'local','Content-Type':'application/json' }, body:'{}' });
    if (res.ok) return expired();
    toast('退出失败，请重试');
  } catch { toast('请检查网络后重新退出'); }
};
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
stream.onmessage = update;
stream.onerror = () => { online = false; render(); };
setInterval(update, 30000);
update();
