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

- 市场可用 `US`、`BR`、`GLOBAL`。方向可用 `gateway`、`token`、`directory`、`gpu`、`other`。渠道可用 `editorial`、`free`、`sponsor`、`research`。
- `rivalUrl`、`materials`、`priceCents`、`owner`、`taskId` 选填。公开标价只供参考。原任务只读取标题和状态，未读到时保留原 ID。工作任务中的外链审核记录可以反向打开对应来源。
- 按主机名去掉 www. 后去重，GitHub 按仓库区分。导入跳过相同发布方。已审核资料需退回再修改。

## 审核、费用与复查

1. 核对原文、联系入口、推广页、切入点、联系稿与依据。从详情提交内部审核，记录经办人及凭证。原任务仍沿原审批。GPU 只准备材料。
2. 收到书面报价后，在「报价与费用」选择费用归属月，填含税报价、额外费用及预计转化依据。按北京时间自然月汇总。参考额可突破，硬上限覆盖已承诺和已付费用。核准时占用预算，登记已付只转换状态。跨月续费按所属月份另计，已解除的承诺可登记取消。预算与审批采用全局版本校验，若提示冲突，请刷新核对最新记录。
3. 实际联系或投稿后记录日期和凭证，默认七天后再跟进。验收前人工打开发布页，核对正文位置、目标、锚文本及链接属性。付费合作要有 sponsored 标记。
4. 第 7、14、28、30、90 天的复查在「到期跟进」中显示。按同一批访客填累计去重访问、注册和首次付费量，没有可靠数据就用跟进记录说明缺口。当前没有额外的通知或调度。

## 存储

登录用户通过 `/api/seo/backlinks` 访问台账。写请求必须同源并带最新版本号。服务端使用独立的 `SeoWorkflowRecord` 类型，保留原工作流的任务、审批、租约与排期。部署预览禁止写入正式数据。本机开发预览有独立的 `.local/seo-backlinks` 目录，可用 `SEO_BACKLINKS_PREVIEW_DIR` 指向隔离的绝对路径。
