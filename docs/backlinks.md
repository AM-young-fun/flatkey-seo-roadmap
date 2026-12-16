# 外链建设

登录 SEO 平台后，打开主导航的「外链建设」（`/backlinks`）。所有操作只记录内部决定或已经发生的事件。系统不会发邮件、发起投稿、付款、预约或调用付费查询。

## 新增和导入

单个发布方用「新增来源」。批量登记用「导入名单」选择 UTF-8 JSON 文件，每批不超过 100 条、126 KB。金额用美元分表示。首次导入可以一并设置月度参考额和总上限。已有预算不会被再次导入覆盖，未启用预算时可以先走免费建联。请在确认框核对金额。真实名单、预算、联系稿及付款证据仅限内部台账，不提交到仓库。

示例仅展示字段格式，使用虚构域名和金额。

```json
{
  "budget": { "referenceCents": 70000, "ceilingCents": 90000 },
  "items": [
    {
      "id": "example-review",
      "name": "Example Review",
      "market": "US",
      "category": "gateway",
      "channel": "editorial",
      "keyword": "gateway",
      "sourceUrl": "https://publisher.example/comparison",
      "targetUrl": "https://flatkey.ai/gateway",
      "contact": "",
      "pitch": "",
      "draft": ""
    }
  ]
}
```

- 新线索限西语 `ES` 和英语 `US`，其余市场仅保留历史。方向可用 `gateway`、`token`、`directory`、`gpu`、`other`。渠道为编辑正文合作 `editorial`、免费自荐 `free`、建联调研 `research`。历史 `sponsor` 停用。
- `rivalUrl`、`materials`、`owner`、`taskId` 选填。不导入公开标价 `priceCents`。旧标价仅在详情追溯，不计入正文报价。编辑线索可先保存相关文章和站方联系表单，暂缺编辑邮箱或回价时保留待核。原任务只读取标题和状态，未读到时保留原 ID。工作任务中的外链审核记录可以反向打开对应来源。
- 按主机名去掉 www. 后去重，GitHub 按仓库区分。导入跳过相同发布方。已审核资料需退回再修改。送审和通过时另核同一投稿表单或同一编辑邮箱的在途记录。共享表单服务不同地址、不同表单编号分别判断。

## 审核、费用与复查

1. 先找自主投稿入口，确认免费可投的走免费流程。核实没有自主入口，且找到相关原文和编辑邮箱时，才准备询问在该文正文加入一条相关链接的价格。登记具体文章、拟放段落、落点、编辑邮箱、联系稿与依据。排除投流、广告位、赞助套餐、加急审核和付费置顶。发信和付款各自需明确授权。从详情提交内部审核，记录经办人及凭证。原任务仍沿原审批。GPU 只准备材料。
2. 在「资料与建联」登记实际联系和回复。收到编辑书面报价后，在「报价与费用」选择费用归属月，填写回信邮箱和凭证，确认无自助投稿且仅报价单条正文链接，附所在段落、保留期限、链接属性、含税报价、额外费用及预计转化依据。未回复时不估价。历史待审费用缺少上述确认时只可取消，已付和已承诺照原账保留。按北京时间自然月汇总。参考额可突破，硬上限覆盖已承诺和已付费用。核准时占用预算，登记已付只转换状态。跨月续费按所属月份另计，已解除的承诺可登记取消。预算与审批采用全局版本校验，若提示冲突，请刷新核对最新记录。
3. 实际联系或投稿后记录日期和凭证。免费投稿从次日起按工作日逐日核查，其他联系默认七天后跟进。验收前人工打开发布页，核对正文位置、目标、锚文本及链接属性。付费合作要有 sponsored 标记。
4. 第 7、14、28、30、90 天的复查在「到期跟进」中显示。按同一批访客填累计去重访问、注册和首次付费量，没有可靠数据就用跟进记录说明缺口。

## 选词与范围

[选词与范围](/backlinks?view=scope) 默认显示美国英语和西班牙西语的核心词与本站自然前十词。登录后用「添加西语核心词」粘贴 JSON 数组，每项只接受 keyword、url、basis、sample 四个非空文本字段。每批最多 25 个词，原词重复会退回整批。西语费用词沿原 Token 分类，品类词支持 gateway de IA 对应 `/es/gateway`，integración de api de ia 对应 `/es/blog/ai-api-gateway`。url 为 https://flatkey.ai/es/ 下正式规范内页。basis 记录选词依据、市场、核查日期和缺口，sample 为可改写的西语稿。数据只存内部台账，不改变全站季度目标、网站或付费采集范围。无展示证据的业务词要标明来源。

只对美国英语和西班牙西语选词，保留其他语种的历史记录。复用现行总览与季度核心词，排除仅有测试页的项。自然排名只读最近已到采集时刻的原期次，逐词匹配市场、语种和实际命中页。前十词须有同词自然位 1–10 的有效回执。GSC 平均位置不作前十证明。核心与前十可能重合。匹配来源数按可送审的活跃记录算，实际效果另查「上线复查」。

英语优先 Token 费用和本站自然前十，西语优先核心词。免费自荐必须匹配目标词、市场、语种和指定内页才能送审或通过。保留历史记录，全球渠道须先明确面向哪个市场，首页只计品牌曝光。旧稿退回修改后方可补证。GPU 只调研，巴葡仅供查看。退回、备注、已实际发生的投稿登记和回访不依赖后续排名。

## 按词反查与日常发现

每条任务用一个主关键词 keyword。只在原稿与同一落点都能覆盖时，用 relatedKeywords 数组关联同市场、同页的其他原词。原词、对应页面和实际链接分别计数。一次联系、一个 URL、一次验收和一笔费用不会按关键词重复。来源页已有记录时沿用原 ID，不分词重复建单。

先读取 scope。每个目标的 serp.pages 对应该词的实际自然第 1–10 位。保留本站的位置，跳过本站的反查。缺完整回执的词标待补，历史前五、纠词、近似词、域名级引用均不能替代。按精确竞品 URL 关联已有导出和公开检索，记录实际指向该 URL 的站外文章。只有在线打开来源页并核到链接、锚文本、实际目标及 rel 后，才标 verified。历史抽样保留采集日期，不能视作当前存活量或全网总量。

对原词缺完整前十的当期目标，用 `node scripts/backlink-collection.mjs supplement results.json` 登记免费补查。文件外层为 period 与 items，客户端按接口上限和请求大小自动分批。每项用 keyword、market、checkedAt、queryUrl、pages，分别填写原词、US 或 ES、实际采集 UTC 时间、Google 原词搜索地址和按顺位 1 至 10 排列的十个不同公开页面（每页仅 position 与 url）。搜索地址仅保留 q、gl、hl、pws，英语用 us/en，西语用 es/es，pws 为 0。人工核实自然结果并排除广告、纠词和摘要。补查只用于当期竞品反查，正式排名回执优先，跨期需重查。

使用 compare 文件路径 保存逐页对比。文件外层为 period 和 items 数组，period 取 scope 当前期次。每项 url 为当期实际竞品页，checkedAt 为本次核对的 UTC 时间，sampled 是原始抽样条数，exact 是去重后精确落到该页的站外来源数，domains 是来源主机数。note 注明资料来源、原始日期、限制和排除原因。sources 写入全部已获取引用明细，不截取前几条。每项填 url、anchor、rel、verified。可另填 kind 标注来源原文的身份，official 为已证实官方自发，ad 为广告，independent 为独立来源，unknown 为待核。核对作者和原文，勿用被引页面的官网身份代替发文方身份。旧回执不必补写，新核对省略 kind 时沿用同页已知标记。独立教程引用官方文档可用，官方自发、同站自引和广告排除。已核赞助属性的样本不能证明免费入口。没有取到样本时分别写明已查未返回或根本未查，后者不提交比较。比较记录与投稿记录分开。只有真实已复核的样本才可新建竞品反查候选，sourceUrl 是该篇引用文章，rivalUrl 是该词排名页，profile.screening.origin 为 rival。另附 competitor 对象，填主词 keyword、排名 position、竞品 url、serp 的 period 和 checkedAt。

`node scripts/backlink-collection.mjs compare samples.json` 可直接读取全量文件或本次新增明细。按期次、竞品页和引用原文 URL 合并。每个页面的 sampled、exact 和 domains 均填该期去重后的页面累计统计（sampled 为原始条数）。同一次核查分片共用 checkedAt 和整页统计，不能用分片行数代替总数。命令自动拆分超大页面，单次请求最多 40 个页面分片及 128 KiB。中断后可用原文件重跑，已存的相同证据不重复写入，不删除未附的旧来源。版本冲突时先重新读取，核实冲突后再续传。新复查只更新本次附上的原文证据，原审核与提交状态保持。

用 scope 中的 storedSources 与 exactSources 核对各排名页已存和应存明细数。命令返回本批涉及页面的已存总数 stored 及剩余总数 remaining。只有剩余为零才能把已发现来源记为全部回填，不能据此推断已覆盖全网。下例只示意一页的第一批，余下一条用同一统计和日期补入另一来源。实际期次、排名页和时间均取真实回执。

```json
{
  "period": "2026-12-01",
  "items": [{
    "url": "https://vendor.example/guide",
    "checkedAt": "2026-12-10T12:00:00Z",
    "sampled": 3, "exact": 2, "domains": 2,
    "note": "已核到的两条独立来源，分批回填",
    "sources": [{"url":"https://publisher.example/review","anchor":"Gateway","rel":"nofollow","verified":true,"kind":"independent"}]
  }]
}
```

日常发现的免费渠道可以独立送审，沿同一套语种、落点和免费条件审核，不写 competitor，不计入有竞品引用的来源。审核通过后仍须分别登记实际提交和上线。impact 命令只返回当天到期、人工验收上线的免费来源及公开落点。按上线日跟进第 7、14、28、30、90 天的存活、引荐、注册、首次有效调用、付费或有效询价。来源无法确证时标明归因缺口，不按主副词分别累加。周四复盘将自然搜索与非广告引荐分开，转化沿同一页面、市场和窗口统计。

## 免费投稿与两项独立采集

先用 `node scripts/backlink-collection.mjs scope` 读取有资格的目标，返回本期日期、提示及原词、市场、语言、链接和可用名次，不返回内部稿件、GSC 数据、审核意见和任务标识。取 US/en 和 ES/es，核心词或本站已核自然前十词按语种主市场去重。用 queue 保存当日去重快照，再在本机运行 `node scripts/backlink-library.mjs queue.json prior.json`。仅在已安装 seo-ai-link 的本机读取线索，可用 `--user-library 目录` 指定用户修正库，默认及 `--limit all` 均显示所有合格线索。手动预览可显式指定 `--limit 1` 至 `--limit 25`。按行业、投稿方式、可用性及既往提交筛选。输出只供复核，不直接导入，不执行第三方脚本，不复制或分发原库。

北京时间每个工作日 10:35 扫描原单，先续未结可执行原单，再按品类及 Token 核心、本站前十、其余核心推进。同级按入队时间逐条处理。遇到依赖记录原因，继续下一条。跨日跨周保留原单顺序，未核明的投稿不得重复发送。每周首个工作日反查所有目标词的自然前十页面，其余工作日补查缺口。仅对本轮开始前用户已批准的具体免费表单或站方免费投稿接口逐条投稿，不自动发邮件、注册、提 PR 或付款，新增免费候选和正文询价稿均先送审，日常发现单列。核实时对照既有名单、历史投稿和公开产品页。逐一打开官方入口，确认免费档、业务相关性、收录方式和所需材料。有强制回链、付费、互赞、密钥测试或条件不明的先排除。按本站已确认的[冷启动素材](flatkey-cold-start/README.md)和各站的语言、长度、分类限制分别写稿。竞品页面仅作示例，实际链接属性以上线验收为准。保留原始来源和核对日，不把第三方资源库打包进产品。

用上面的导入字段，去掉 budget，在外层加 `"review":true`。每项用稳定的 free- 前缀 ID、free 渠道、非 GPU 方向，附 contact、pitch、draft 和以下 profile。method 可用 form、account、manual、pr、email、content。名单只进入[免费待审](/backlinks?view=free-review)，审批、登记实际提交和验收仍需分别操作。

```json
{
  "method": "form",
  "evidenceUrl": "https://publisher.example/submission-policy",
  "checkedAt": "2026-12-16",
  "requirements": "官网免费档，需短描述与分类",
  "turnaround": "未披露",
  "caution": "不选择加速服务",
  "screening": {
    "origin": "search", "availability": "free", "access": "direct",
    "type": "community", "industry": "tech", "destination": "deep",
    "language": "es", "draftLanguage": "es", "rel": "unknown", "indexing": "unknown",
    "exampleUrl": "https://publisher.example/similar",
    "fit": "同类西语教程允许标注来源，投稿稿件展示了指定页面的费用计算方法。"
  }
}
```

origin 选 skill、rival、search 或 manual，竞品线索还需附 rivalUrl。access 选 direct 或 account，PR 和账号投稿选 account。type 选 directory、community、owned 或 editorial。industry 选 ai、tech 或 general。只有核实 availability 为 free、destination 为 deep 才能送审。language 选 en、es 或 both，draftLanguage 须匹配对应市场。由核验人阅读原稿确认语言及内容，系统核对标注和稿内的目标链接。rel 可选 editorial、nofollow、ugc、sponsored、both 或 unknown。indexing 可选 allowed、noindex 或 unknown。禁止索引或仅有赞助链接的示例不通过。保留材料日期、竞品证据和限制，示例属性不代表最终上线结果。

北京时间每个工作日 10:50 核对全部来源状态，复查已上线链接，无变化时也记录复盘。免费投稿从有实际提交凭证的次日起安排到期回访，只读检查。优先查产品页、站内检索和目录。找到指向目标的实际链接记 found，附同一发布方的公开地址，转人工验收。明确拒绝记 rejected，查无展示记 waiting，受限或无法判断记 unknown。前两种或累计七次有效核查即暂停，unknown 不计有效次数。排队超过七天的可按站方周期另作人工跟进。第三方展示和 Google 索引是两项不同结果。[投稿回访](/backlinks?view=visits) 可查看每次证据。

两个本机任务从项目根目录运行 `node scripts/backlink-collection.mjs queue`，只返回版本、北京时间日期、发布方去重键和到期的公开查证目标。用 `propose 文件路径` 逐条送审免费候选，按发布方去重并读回，不设日周数量目标。每个工作日用 `observe 文件路径` 记录查证（格式见下）。脚本复用原采集凭据，只请求正式平台的 /api/seo/backlinks/collection，写后重读。遇到版本冲突重读再核，不覆盖。采集端无权读取完整台账、修改已有文案、变更审批、确认上线或操作费用。

```json
{"today":"2026-12-16","checks":[{"id":"free-example","result":"found","url":"https://publisher.example/item/example","note":"已核对公开详情页的官网链接和目标"}]}
```

## 存储

登录用户通过 `/api/seo/backlinks` 访问台账。写请求必须同源并带最新版本号。服务端使用独立的 `SeoWorkflowRecord` 类型，保留原工作流的任务、审批、租约与排期。部署预览禁止写入正式数据。本机开发预览有独立的 `.local/seo-backlinks` 目录，可用 `SEO_BACKLINKS_PREVIEW_DIR` 指向隔离的绝对路径。

## 英西语建设清单与付费次序

美国英语和西班牙西语取全部核心词及本站有证据的自然前十词，按市场和原词去重，保留不同实际命中页。免费渠道覆盖全清单。付费优先级 P0 为 Token 核心词与本站前十词的并集，P1 为其余核心词。GPU 计入研究，仍只备料。每个发布方按主词和确切落点评估一次，关联词不提升报价优先级。已核准费用、已发生事实与当前排名独立记账。付费正文链接用 sponsored，按可验证引荐和获客成本评估，禁止购买排名承诺。

采集端用 \`node scripts/backlink-collection.mjs retain audit.json\` 对同一期的英西语目标保存原址 HTTP、语言、规范链接及可抓取性。仅服务端可从已保存回执推导前十词的最新历史绑定。换期时，历史命中保留并标待查，不继承当期名次或预算资格。核实有跳转、规范地址不符、语言不符或禁止抓取与索引的目标，先复核原页再重新送审，旧回执不得覆盖新检查。未取到数据保留缺口。候选、人工验收上线和实际效果分别统计。impact 读取两市场已验收的免费、编辑及赞助记录，不附带金额与联系信息。
