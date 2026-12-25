import { observationStamp } from "@/lib/reporting-clock";
import type { ReplyDisplay } from "@/lib/backlink-receipts";
import { editorialLabels as copy } from "@/lib/editorial-labels";

export function PublisherReply({value}:{value?:ReplyDisplay}) {
  if(!value)return <p>{copy.noReply}</p>;
  return <section style={{borderInlineStart:"3px solid #89a4ef",paddingInlineStart:14,marginBlock:18,overflowWrap:"anywhere"}}>
    <h3>{copy.excerpt}</h3>
    <time dateTime={value.receivedAt}>{observationStamp(value.receivedAt)} 洛杉矶时间</time>
    <p dir="auto" style={{lineHeight:1.7}}>{value.excerpt}</p>
    {value.terms&&<p><b>{copy.terms}</b> · <bdi>{value.terms}</bdi></p>}
    {value.quote&&<p>{copy.quote} <strong>{value.quote}</strong> {value.currencyUnspecified&&copy.currency} · {copy.noOrder}</p>}
  </section>;
}
