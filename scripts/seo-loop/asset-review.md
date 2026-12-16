# 模型详情与 Astra 交付复核

按北京时间执行。沿用原工作日入口，周末和法定假日跳过。上午读取前次验收的时间为 10:15 以后，09:00 不启动。19:30 在工作日的原任务、站点地图、多语与日常分析完成后执行。

## 原始证据

- 在现有本地脚本目录保留 `data/YYYY-MM-DD/` 历史文件。工作台首次建立的 `models.json`、`astra.json` 和 `model-lifecycle/receipt.json` 提供原始任务与版本。后续按实际日期向前查，不依赖某个固定日期。
- 今天必须有原日期与观察时刻一致的 `plans.json` 和当天的 `sitemap.json`。此前语言核对的当天原页记录可由 `locale-evidence.json` 读取。可选的 `asset-acceptance.json` 来自确切版本的官网发布验收。选择官网可信、干净的源码工作树，必须提供 `website/scripts/audit-model-examples.ts`。仓库素材检查仅证明该源码版本的本地作品。
- 上午沿原任务检查前一运行日的 `model-cycle/evidence.json`、`models.json` 和 `astra.json`。未匹配的历史型号先核目录、原地址与控制台实际状态。选题仅面向英西语，翻译按原任务核十语。通过公开地址不代替收录、授权、互动或已发布版本证明。

## 运行

在项目根目录执行。把 `WEBSITE` 指向本次待查的可信官网 website 子目录，本机原本地审计工作树位于 `/Users/mantou/.codex/worktrees/seo-model-lifecycle-1216/flatkey/website`。新版本启动时改用相应源码目录，不把该参考分支直接当作正式版。

```sh
rtk proxy node .local/seo-rank-loop/workday.cjs
```

只有输出 RUN 才继续。19:30 调用时同步到当日内部待上传目录。

```sh
rtk proxy python3 -B .local/seo-rank-loop/asset_review.py --website "$WEBSITE" --online --stage-reports
```

- 默认仅从本地材料离线分析，写入当日 `model-cycle/` 隔离目录。指定 `--day YYYY-MM-DD` 可离线复核历史日，`--root` 可指定已有脚本目录。离线复算不触发导入。
- `--online` 只读正式官网白名单内的原地址，不跟随跳转。每轮将实际读回的状态、canonical、语言、标题、noindex 与素材摘要保存在 `model-cycle/evidence.json`。网络失败时保留来源缺口。
- `--stage-reports` 要求当前工作日、当日原版材料、已运行本地审计和在线复核。仅在来源完整时写入当天的内部报告文件。核实退出码为零后，沿脚本最后一行输出的 `dashboard.cjs publish` 命令发送到内部平台，保留全部分片，逐份核对编号、任务和版本。不得同时运行旧 Astra 生成逻辑覆盖该报告。脚本不操作线上业务数据，不生成付费作品，不触发审批或官网发布。
- 没有素材检查器、未取得原任务、证据不足或传输失败时保留上次有效回执，沿原入口补核。不要使用过期结果代替当日证明。

## 正式验收接口

仅从已核实的真实生产回执映射字段，禁止手填通过。可选文件 `asset-acceptance.json` 的 `release` 是前后核过的正式部署完整 Git SHA，`checkedAt` 为带时区时间。按规范 URL 存在 `pages[url]`，其 `release` 与本次一致，`desktop` 和 `mobile` 及下列每项均为独立布尔结果。

| 范围 | 需要的版本和检查 |
|---|---|
| 历史模型详情 | 顶层 `lifecycleCommit` 等于原候选完整提交。逐页检查 `retainedDetail`、`consoleConfirmed`、`unsupportedOnlyWhenUnavailable`、`unknownNotBlocked` |
| 模型作品 | `models[型号]` 记录 `sourceCommit` 和 `mediaSha256`。对照同一候选与作品摘要，十语检查 `sevenScenes`、`generatorVerified`、`rights`、`costEvidence`、`renderedMedia` |
| Astra 工具 | 十语原地址检查 `input`、`boundary`、`error`、`copy`、`export`、`apiKey`、`directory`、`reciprocalLinks` |
| Astra 已发布博客 | 核原任务、原页、唯一已验收的 `contentVersion` 与当日基础页面证据。超出当前工作周时须另有 `blogVersions[url]` 匹配归档版本并核实 `cmsVersion`。沿同一原任务补证，避免重复发稿 |

完成一轮验收后仍按原发布时刻起算的第 7、14、28 天观察。模型、工具的正式发布和付费授权继续按原流程执行。
