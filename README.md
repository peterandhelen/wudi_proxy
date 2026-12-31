# wudi_proxy · NekoLink 节点控制台

自动收集公开分享的节点，合并、检测并生成私有订阅。公共节点并不可信，请勿用于敏感业务。

## 运行和导入

先在项目目录创建 `.data/sources.json`（或用 `NEKO_SOURCES_FILE` 指定私有文件的绝对路径）。使用 UTF-8 JSON 数组，每项为 `所有者/仓库/分支/文件路径`。仅填写有权使用的 GitHub 公开文件路径，不要填写密码或令牌。下方为虚构示例，使用前请替换：

```json
[
  "example-owner/example-repo/main/path/sub.txt"
]
```

源列表和管理员配置不随源码分发。私有文件请放在 `.data` 或仓库外，切勿提交。修改来源后请重启服务。

1. Windows x64 推荐使用 Node.js 24 LTS，双击「启动NekoLink.cmd」。首次安装将提示设置唯一管理员邮箱和密码。命令行安装依次执行 `npm ci --ignore-scripts`、`node admin.mjs`、`npm start`。没有默认密码。
2. 本地打开 http://127.0.0.1:17890/ ，服务器部署则使用配置的 HTTPS 域名。登录后可查看已配置来源的同步进度。管理员会话有效期 12 小时，点击右上角退出。更换管理员请重新运行 `node admin.mjs` 并重启服务。
3. **Clash Verge / Mihomo**：在「订阅管理」中选择 Clash Meta / Mihomo，复制地址，粘贴到客户端「订阅 → 从 URL 导入」，启用配置并在 NekoLink 组选择节点。MATCH 规则指向所选节点，请按需设置分流。
4. **其他客户端**：自动模式按客户端 User-Agent 返回格式。传统 Clash 返回兼容子集，v2rayN、Shadowrocket 等返回 Base64，未知客户端默认返回 Mihomo YAML。识别错误时手动选格式并重新复制。也可以下载 YAML、Base64 或逐行 URI 的 TXT 文件，或点击单行「复制」导入一个完整节点。并非所有 VPN 软件都支持这些协议。
5. 本地版的订阅仅限同机使用；HTTPS 版可供自己的其他设备导入。订阅 URL 是独立的只读凭证，不要求浏览器登录。切勿公开，泄露时在「订阅管理」重置地址，旧链接立即失效。

## 更新与判断标准

- 右上角设置可启停公开源，选择每轮完成后 5、15（默认）、30 或 60 分钟再次同步。也可立即更新。网页通过 SSE 自动刷新进度，客户端自身仍需开启定时更新订阅。
- GitHub Raw 临时出错时自动改用 GitHub 官方 Contents API。两者都暂时不可用时，只对该源 6 小时内的本地候选缓存（`.data/feeds.json`）重新检测，不将缓存视为成功记录。源返回 404 时不启用候选缓存。
- 支持常见 SS、VMess、VLESS、Trojan、Hysteria2 分享链接及 Base64 链接集，不执行上游脚本或整份配置。未配置来源时不会启动抓取。请遵守各源许可和当地规定。
- 每源最多读取 2 MB、取前 500 个可解析候选，域名解析后再按完整配置去重。共享节点只检测一次，设置中的「通过 / 候选」按各源原始候选分别统计，不能简单求和。
- 按连接参数去重，拒绝非公网地址，解析域名并固定本轮使用的公网 IP。**覆盖地区**统计所有已定位候选节点，归属地是服务器 IP 的估计位置，不是实际出口。数据库不可用时显示未知。点击地区查看详情。
- 每个节点使用独立于用户客户端的 Mihomo 检测进程进行批量验证。通过节点对 `https://www.gstatic.com/generate_204` 发起 HTTPS HEAD，超时 4.5 秒，要求 204 且延迟记录匹配。延迟反映整次请求耗时，不是 ICMP ping、带宽或稳定性保证。测试目标受限时可能出现误判。
- 关闭「仅看可用」可查未通过、跳过及待检记录。筛选和收藏只影响列表，订阅始终导出全部未过期且兼容的可用节点。同步全失败时保留上次结果，检测记录超过 70 分钟不再导出。无兼容节点时返回 HTTP 503，避免用空配置覆盖订阅。
- 公开节点可能随时失效，测试通过不代表可信。请勿借助公共节点传输密码、支付信息或其他敏感数据。

## 维护

- `npm test`：离线回归测试，使用合成样例，不访问公网。`npm run setup`：安装或校验本地运行组件。`npm run setup -- --geo`：更新地区库，下一轮生效。首次安装需要能访问 npm 和 GitHub；若 GitHub 超时可稍后重试。
- 默认仅监听 127.0.0.1。端口冲突时可在 PowerShell 中运行 `$env:PORT='17891'; npm start`，使用新端口打开页面并重新复制订阅地址。不要对公网开放服务。
- `.data/settings.json` 保存订阅标识及设置，`.data/snapshot.json` 保存节点参数和最近 24 轮统计。收藏和主题保存在浏览器本地。换机器分发源码时排除 `.data`、`.runtime`、`node_modules`。
- 内核来自 [MetaCubeX/Mihomo v1.19.36](https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.36)，下载后校验 SHA-256。其他平台可通过 `MIHOMO_PATH` 指定可信且兼容的本地可执行文件。归属地数据：[DB-IP Country Lite](https://db-ip.com/)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，经 [sapics/ip-location-db](https://github.com/sapics/ip-location-db) 发布）；旗帜：country-flag-icons。

## Linux + Caddy

`deploy/nekolink.service` 是 systemd 示例。使用专用账户 `nekolink`；将应用和已安装的依赖置于 `/opt/nekolink/current`，将已校验的 Node 和 Mihomo 置于 `/opt/nekolink/bin`。应用只监听回环地址。`/var/lib/nekolink` 需归服务账户所有，模式 0700。管理员配置独立存放在 `/etc/nekolink/admin.json`，不要放入 web 目录。

部署前将模板中的 `proxy.example.com` 替换为自己的域名。示例服务从 `/etc/nekolink/sources.json` 读取私有来源，确保该文件与管理员配置均为 `root:nekolink`、权限 `0640`。升级旧版本时先准备该文件，并按原顺序迁移来源以保留开关设置。

在服务器上初始化或更换唯一管理员（配置目录应存在且仅 root 可写）：

```sh
cd /opt/nekolink/current
NEKO_ADMIN_FILE=/etc/nekolink/admin.json /opt/nekolink/bin/node admin.mjs
chown root:nekolink /etc/nekolink/admin.json
chmod 640 /etc/nekolink/admin.json
systemctl restart nekolink
```

将单元文件中的 `NEKO_ORIGIN` 与 `deploy/Caddyfile` 中的站点域名同时修改为自己的域名。合并站点配置而非覆盖现有 Caddyfile；验证后重新加载。仅在 Nginx 负责 80 端口、Caddy 的 HTTP 监听为 127.0.0.1:18980 时才使用 `deploy/nekolink-http.conf` 并添加对应的 Caddy 回环 HTTP 站点。避免记录订阅路径。使用 `systemctl status nekolink` 和 `journalctl -u nekolink` 检查运行情况。
