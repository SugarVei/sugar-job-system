# 招聘与面经数据维护

## 来源和证据

| 飞书入口 | 网站模块 | 类型和字段 | 读取与当前状态 |
|---|---|---|---|
| 📁26、27校招汇总表 · tblH4au5rnBcqHgJ | 招聘公告、来源公司目录 | 一条公告可含多岗位、城市、批次、届次、截止、公告和投递入口 | 已验证 11 月 4 日授权导出。官方 API 需要应用授权。 |
| 👩‍🎓实习汇总表 · tbl507pxNhre0z2l | 实习生、符合来源性质的央国企公告 | 独立数据表。公司、录入日期、岗位、工作地点、招聘类型、截止日期等 | 同上，已核对该表自身表头。 |
| 🚀央国企&事业单位名录 · tbllTNyaMiYmRlv4 | 单位名录 | 一行可并列多组单位名和链接，包含国家/地方招聘平台。无招聘人数和岗位字段 | 同上。逐单位保留原栏目和已给出的网址，目录行不计入在招数量。 |
| 📋校招面试通用常见问题及参考答案 · ldxWG0nO26ChTLe2 | 通用面试题 | 内嵌飞书文档。61 篇，720 个连续区块。该版本无可核实的绝对修改日期 | 通过已授权网页解析完整文档，以段落/标题区块 ID 关联。[原文](https://yal2at57cvq.feishu.cn/docx/Qkg2dwnISo6Jlqx5O16cSt1tnId) |
| 💎面经分享 · ldxZSCCFRUE0fSBp | 公司与岗位面经 | 内嵌飞书文档。82 篇，1,253 个连续区块。文档修改日为 2025-09-21 | 同上，保留原文、同标题不同区块与归属。[原文](https://yal2at57cvq.feishu.cn/docx/UHNMd1JBWonKQFxONCecVMFfnNG) |

[原始多维表格](https://yal2at57cvq.feishu.cn/base/GtSLbyyR3aCENOsJYC6cdlsVnih)

## 从登录会话导入最新工作簿

适用于尚未接入飞书官方 API 的招聘数据。管理员从原始多维表格导出完整 Excel，并保留最新线上有效记录的三份私有 JSON 作为比对基线。基线文件名为 `campus.json`、`internship.json`、`directory.json`，沿用上次发布的记录 ID 和字段。

```sh
python tools/feishu-sync/recruitment_workbook.py latest.xlsx baseline prepared --export-date YYYY-MM-DD --campus-table tblH4au5rnBcqHgJ --internship-table tbl507pxNhre0z2l --directory-table tbllTNyaMiYmRlv4
node tools/feishu-sync/apply-reviewed-workbook.mjs preview latest.xlsx prepared
node tools/feishu-sync/apply-reviewed-workbook.mjs apply latest.xlsx prepared
node tools/feishu-sync/apply-reviewed-workbook.mjs verify latest.xlsx prepared
```

在受控服务端环境设置 `SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`。检查 `prepared/report.json` 的新增、变动、匹配歧义和缺席记录，并核对原工作表。正式导入一次提交三个类别，保留缺席记录的归档，网站显示该工作簿的导出日期。核验会从数据库重新读取全部有效记录，逐条检查 ID 和字段。任一类别已有官方 API 成功记录时，工作簿写入会停止。面经文档另由面经同步任务更新。

2026-11-30 美东验收时，旧校招库 11 月 4 日最后成功。11 月 29 日云端和本次本机的 Excel 导出均要求飞书交互验证。11 月 4 日私有导出已按独立档案编号导入登录可读的 Supabase。8,585 条校招公告、4,920 条实习公告及 135 个单位/平台入口。官网原标准公司库、用户收藏和投递数据与明细独立。新公司目录由公告按原始公司名聚合，本次 9,758 个不同名称。

## 服务和配置

共享表格使用 `feishu-catalog-sync.yml` 每天美东时间 08:17 的完整 Excel 导出。公司名单合并后，`cloud-workbook.mjs` 通过签名接口按每页 500 条读取当前招聘基线，使用 `recruitment_workbook.py --automatic` 校验差异，按每批 250 条暂存。三类明细通过 `feishu_apply_workbook` 一次提交，再读回每条记录核验。自动流程禁止删除。发现歧义、缺失或异常变化时保留原明细并要求复核。预览模式不写入业务数据。导出日期按北京时间计算。

`feishu-experience-sync.yml` 每小时第 43 分钟读取两个面经文档。GitHub 排队可能推迟执行。检查 Excel 导入结果时使用 `source_export_date`、`status` 和 `revision`。`last_success_at` 只记录官方 API 的成功时间。

官方 API 仅保留手动入口 `feishu-recruitment-sync.yml`。只有表格管理员已授权应用读取三张完整表，且配置好 FEISHU_APP_ID 和 FEISHU_APP_SECRET 后才可切换。官方 API 首次成功会阻止 Excel 覆盖，切换前需调整每日任务。FEISHU_SYNC_SIGNING_KEY 用于 Ed25519 签名。SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY 留在 Edge 环境内。

面经复用已配置的 FEISHU_SESSION_GZIP_B64、FEISHU_SESSION_CIPHER_KEY、FEISHU_SYNC_SIGNING_KEY（Actions Secrets），以及 FEISHU_EXPERIENCE_SYNC_ENABLED、FEISHU_SESSION_GENERATION、FEISHU_ACCOUNT_DISPLAY_NAME 和 FEISHU_RESOURCE_SYNC_URL（GitHub Variables）。旧公司库另使用 FEISHU_CATALOG_SYNC_URL、FEISHU_CATALOG_SYNC_ENABLED。人工重新验证导出会话的步骤见同目录 README。招聘官方 API 授权与浏览器导出授权独立。

## 发布、失败和恢复

- 签名 Edge Function feishu-recruitment-sync 将每个数据源的批次写入私有 staging。完整分页通过计数和 ID 唯一性校验后，单个 PostgreSQL 事务发布数据、变更数和版本。首次 API 成功发布同步归档该类档案。Excel 没有源记录 ID，归档键只代表固定快照中的行与列。
- 官方 API 请求固定为对应 Base 和数据表的全表接口。没有 view_id。缺少记录时再次读取该记录，只对明确的 RecordIdNotFound 归档。短时间大幅缩量、并发、授权失败、异常空表、断页或损坏结果均保留原内容。重新出现的已确认源 ID 可以恢复。未知截止保留原值。目录并排单位的编号包括稳定飞书字段 ID。
- feishu_recruitment_runs 记录每类来源的开始、结束、状态、增改归档数和脱敏错误类别。feishu_recruitment_status 提供上次官方成功时间和内容版本，档案导入不推进该成功时间。feishu_recruitment_companies 是受相同 RLS 控制的公司名聚合。客户端不能写这组对象，无需访问用户个人数据。
- 首次接入时，先检查官方开发者后台列出的权限和表中授权，再设置 Secrets，手动运行新工作流，核对三类成功、数量和修订号。Supabase SQL 可查询 `select kind,status,started_at,finished_at,added,modified,archived,error_code from public.feishu_recruitment_runs order by started_at desc limit 12`。Actions 的缺凭证运行与文章发布成功是不同结果。
- 暂停故障任务可在 GitHub Actions 对应工作流选择 Disable；回滚前端可由 Vercel 恢复上一个已验收部署。恢复函数时从已验证的 Git 版本运行 `node scripts/build-recruitment-sync.mjs` 或 `npm run build:resource-sync`，用原函数名与相同 Ed25519 校验配置部署产物。保留所有数据表，不执行数据库重置。数据库的备份/恢复遵循现有项目保留策略；新官方版本可修复后重跑。详细来源档案使用受限存储，勿公开提交。
- 本次导出 SHA-256 与清洗程序内置校验一致。需要在新环境恢复该档案时，先用 prepare-november-archive.py 从授权原件重新生成三个私有 JSON，再用 `node tools/feishu-sync/recruitment-publish.mjs historical 本地私有目录` 签名导入。已发布官方数据的类别拒绝历史覆盖。若需回看旧档案，管理员可查询归档记录。

## 抽验

校招抽查中国煤炭地质总局、阿巴马、罗氏。实习抽查 21DAYS、深蔚、马士基。名录抽查人力资源和社会保障部、国务院国资委、中国核工业集团。逐项比较受控导出映射与数据库中全部可展示字段，九条全部一致。原截止“尽快投递”“招满即止”保留原文。来源公告链接针对微信/小红书直达请求未成功；两个政务网站返回 502，中核返回 412。保留原始入口，外部正文可达性未核实。

通用题抽查“请简单介绍一下自己”“为什么选择我们公司？”“你的优缺点是什么？”。面经抽查“美团 产品运营一面”“滴滴产品与用户运营岗”“Anker网站运营专员二面”。对照本次从完整文档采集的区块 ID、标题、正文、公司、岗位与已发布数据，6 条一致。文档可经登录后正常打开，文档日期与面试日期分别处理。

运行 `npm ci --prefix tools/feishu-sync` 和 `npm test --prefix tools/feishu-sync` 可复验。隔离 PostgreSQL 测试使用同一迁移和发布器，覆盖新增、修改、带双重分类的数据、重复同步、断页、权限错误、异常空源、并发竞争和有依据的归档。一次本地测试观测两个新增记录到可查询耗时 95.5 ms，更新到可查询耗时 15.0 ms。该计时仅覆盖隔离测试进程内的发布和查询。

应用须同时具备读取多维表格的接口权限和该资料的访问授权。若启用高级权限，请让资料管理员核实应用可见的行和字段。[飞书云文档接入流程](https://open.feishu.cn/document/server-docs/docs/docs-overview?lang=zh-CN) · [多维表格权限排查](https://open.feishu.cn/document/docs/bitable-v1/faq?lang=zh-CN)
