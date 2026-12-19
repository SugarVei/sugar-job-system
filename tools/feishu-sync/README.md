# 飞书校招公司库自动同步

公司名单与三张招聘明细表共用一次飞书 Excel 导出。详见[生产同步维护说明](./recruitment-maintenance.md)。

从「📁2027校招汇总表」（原「26、27校招汇总表」）导出完整工作簿。公司名单沿用 27 届筛选、去重与字段合并规则。源表未出现的公司不会删除。

## 云端执行

### 执行时间和凭据

- 公司的云端任务为 `Feishu company catalog sync`，每天美东时间 08:17 触发。面经任务每小时第 43 分钟触发。GitHub 排队可能推迟执行。
- 两个任务复用 `feishu-source-sync.yml`。同一来源的同步任务串行执行，面经与公司名单各自运行。招聘官方 API 工作流仅保留手动入口。
- `FEISHU_SESSION_CIPHER_KEY` 是独立的 32 字节 Base64 AES-256-GCM 密钥，保存在 GitHub Secret。每次成功读取后保存更新的登录状态，仅将认证加密后的密文缓存到 GitHub Actions；不公开 Cookies、登录证明、密码、Excel 或原始浏览器状态。
- `FEISHU_SESSION_GENERATION` 是仓库 Variable。手动登录续期并更新 `FEISHU_SESSION_GZIP_B64` 后，同时把它改为一个新的版本号，例如日期时间，以跳过旧会话缓存。
- `FEISHU_RESOURCE_SYNC_URL` 指向 `feishu-resource-sync` Edge Function。`FEISHU_EXPERIENCE_SYNC_ENABLED=true` 开启面经同步。
- 面经入口从侧栏“💎面经分享”实时发现，校验文档标题，连续滚动收集完整正文。按来源记录 ID 保持稳定，不把目录当成正文，不生成或改写原文。空内容、采集缺块或篇数大幅减少均拒绝发布。
- `public.feishu_sync_resources` 提供只读共享快照和最近成功/失败时间。RLS 开启，网页账号不能写入；所有写入由签名 Edge Function 完成。失败只更新状态，保留上次正文和成功时间。
- 网站分别显示招聘和面经同步状态，面经按云端快照读取，失败时保留已有内容。原文修改日期与同步检查日期分开显示。
- 登录续期仍受飞书有效期、设备/IP 校验和下载权限约束；任务不能绕过扫码、验证码或平台账号验证。
- `FEISHU_ACCOUNT_DISPLAY_NAME` 记录用户已授权账号在飞书账号选择器中的显示名。当访问令牌失效时，自动点击登录并选择这个账号，通过已有 SSO 授权续登录；账号不唯一、授权失效或出现验证要求时停止，不尝试其他账号。

部署资源函数：`npm run build:resource-sync`，将 `node_modules/.resource-sync/index.js` 部署为 Supabase `feishu-resource-sync`。与原公司库同步使用相同的 Ed25519 请求验证；平台 JWT 校验关闭，因为函数自行认证。

工作流为 `.github/workflows/feishu-catalog-sync.yml`，每天美东时间 08:17 运行，时区为 `America/New_York`，随夏令时调整；电脑无需开机。执行可能受 GitHub 队列影响。

- `FEISHU_SESSION_GZIP_B64`：独立飞书登录会话，保存在 GitHub 加密 Secret。
- `FEISHU_SYNC_SIGNING_KEY` 用于为同步请求签名，保存在 GitHub 加密 Secret。
- `FEISHU_CATALOG_SYNC_URL`：同步函数地址，保存在仓库 Variable。
- `FEISHU_CATALOG_SYNC_ENABLED=true`：首次云端验证后开启每日运行。

安装依赖时不提供凭据。下载步骤只获得飞书会话；写入步骤只获得签名私钥。数据库管理密钥留在 Supabase 函数内部，不传给 GitHub。工作流不上传登录状态、Excel 或浏览器跟踪作为公开产物。

在 Actions 页面选择 `company-catalog`。手动选择 `preview` 可查看公司与三类明细的增量，`apply` 执行导入。公司名单先独立合并，校招、实习、单位名录再一起校验和提交。若明细校验失败，已完成的公司名单导入仍然有效。详细数据和登录会话都不能上传为 Actions 产物。

## 本机验证与登录续期

在项目根目录运行 `npm ci --ignore-scripts`，在本目录运行 `npm ci`，本机需安装 Chrome。设置 `FEISHU_BROWSER_CHANNEL=msedge` 可使用 Edge。

1. 根目录运行 `node tools/feishu-sync/probe.mjs login`，在独立浏览器登录飞书，看到目标表后关闭窗口。
2. `node tools/feishu-sync/probe.mjs export`，真实导出并校验。
3. `node tools/feishu-sync/probe.mjs save-session`，生成供云端复用的压缩会话，包含独立浏览器的飞书 Cookies 及登录页面的校验信息（包括登录证明密钥），不包含缓存的表格数据。Cookies 单独复制可能只成功一次，随后出现账号校验异常；续期后应连续验证两次独立浏览器导出。
4. 用 PowerShell 更新云端会话：

   ```powershell
   Get-Content -LiteralPath "$env:USERPROFILE\.sugar-job-system\feishu-sync\session-gzip.b64" -Raw |
     gh secret set FEISHU_SESSION_GZIP_B64 --repo SugarVei/sugar-job-system
   ```

默认浏览器配置和结果位于用户主目录的 `.sugar-job-system/feishu-sync/`，在仓库之外。`FEISHU_SYNC_STATE_DIR` 可指定其他目录。不要提交该目录、私钥或登录状态。飞书注销、会话过期或下载权限改变后，需要重新登录并更新 Secret。

验证写入接口时，在根目录运行：

```powershell
$env:FEISHU_CATALOG_SYNC_URL = 'https://evnnkfclhxmjprttcmal.supabase.co/functions/v1/standard-company-catalog-sync'
node --experimental-strip-types --import ./scripts/register-ts-ext.mjs tools/feishu-sync/sync.mjs preview
```

## 服务端与维护

`server/_lib/standard-catalog-sync.ts` 验证签名及时间戳，完整分页读取现有公司，再用 `diffCatalog` 计算变化。`catalog-sync-public-key.ts` 是可公开的验证公钥；私钥仅在本机私有目录和 GitHub 加密 Secret 中。

`npm run build:catalog-sync` 将函数打包到 `node_modules/.catalog-sync/index.js`，再部署为 Supabase Edge Function `standard-company-catalog-sync`。函数自行验证 Ed25519 签名，因此平台 JWT 校验关闭；未签名、被篡改或时间戳超过 2 分钟的请求不能访问数据库。

沿用 `standard_companies` 和 `standard_company_import_runs`，没有新增数据库表。日志文件名为 `feishu-auto-YYYY-MM-DD.xlsx`，关联最近一次标准公司库导入的管理员。

导入与页面读取上限从 4,000 调整到 20,000，卡片继续沿用现有分页。源表超限时同步报错，避免静默截断。

热门公司的日期筛选按公司记录的 `source_update_date` 自动生成，并默认选择最新开招日期，不使用同步任务的执行日期。筛选值保留完整年月日，避免上一年同月同日的公司混入；下拉文案沿用“月日开招”。已打开的网页每 5 分钟、切回窗口或恢复联网时刷新公司库；刷新失败时保留上次成功加载的数据。用户手动选择历史日期或全部时继续保留选择。

## 验证命令

- 根目录 `npm test`：现有功能及同步签名、分页、字段保留、重复执行、失败停止。
- 本目录 `npm test` 覆盖工作簿完整性、签名校验、分页一致性和数据库事务回滚。安装 `requirements.txt` 的依赖后，用 `python -B -m unittest test_recruitment_workbook` 检查明细匹配和异常保护。
- 根目录 `npm run lint`、`npm run build`。

实现参考：[Playwright 登录状态](https://playwright.dev/docs/auth)、[下载事件](https://playwright.dev/docs/downloads)、[GitHub 定时工作流](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule)。
