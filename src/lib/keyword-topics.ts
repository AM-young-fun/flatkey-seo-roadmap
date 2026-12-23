// ICU ISO 3166 alpha-3 → alpha-2. Unknown country and a missing plan country
// have separate keys, so an unknown-market plan never acquires a GSC row.
const countries = new Map("ascAC andAD areAE afgAF atgAG aiaAI albAL armAM agoAO ataAQ argAR asmAS autAT ausAU abwAW alaAX azeAZ bihBA brbBB bgdBD belBE bfaBF bgrBG bhrBH bdiBI benBJ blmBL bmuBM brnBN bolBO besBQ braBR bhsBS btnBT bvtBV bwaBW blrBY blzBZ canCA cckCC codCD cafCF cogCG cheCH civCI cokCK chlCL cmrCM chnCN colCO cptCP crqCQ criCR cubCU cpvCV cuwCW cxrCX cypCY czeCZ deuDE dgaDG djiDJ dnkDK dmaDM domDO dzaDZ xeaEA ecuEC estEE egyEG eshEH eriER espES ethET finFI fjiFJ flkFK fsmFM froFO fraFR gabGA gbrGB grdGD geoGE gufGF ggyGG ghaGH gibGI grlGL gmbGM ginGN glpGP gnqGQ grcGR sgsGS gtmGT gumGU gnbGW guyGY hkgHK hmdHM hndHN hrvHR htiHT hunHU xicIC idnID irlIE isrIL imnIM indIN iotIO irqIQ irnIR islIS itaIT jeyJE jamJM jorJO jpnJP kenKE kgzKG khmKH kirKI comKM knaKN prkKP korKR kwtKW cymKY kazKZ laoLA lbnLB lcaLC lieLI lkaLK lbrLR lsoLS ltuLT luxLU lvaLV lbyLY marMA mcoMC mdaMD mneME mafMF mdgMG mhlMH mkdMK mliML mmrMM mngMN macMO mnpMP mtqMQ mrtMR msrMS mltMT musMU mdvMV mwiMW mexMX mysMY mozMZ namNA nclNC nerNE nfkNF ngaNG nicNI nldNL norNO nplNP nruNR niuNU nzlNZ omnOM panPA perPE pyfPF pngPG phlPH pakPK polPL spmPM pcnPN priPR psePS prtPT plwPW pryPY qatQA reuRE rouRO srbRS rusRU rwaRW sauSA slbSB sycSC sdnSD sweSE sgpSG shnSH svnSI sjmSJ svkSK sleSL smrSM senSN somSO surSR ssdSS stpST slvSV sxmSX syrSY swzSZ taaTA tcaTC tcdTD atfTF tgoTG thaTH tjkTJ tklTK tlsTL tkmTM tunTN tonTO turTR ttoTT tuvTV twnTW tzaTZ ukrUA ugaUG umiUM usaUS uryUY uzbUZ vatVA vctVC venVE vgbVG virVI vnmVN vutVU wlfWF wsmWS xkkXK yemYE mytYT zafZA zmbZM zweZW".split(" ").map(row => [row.slice(0,3),row.slice(3)]));
export const countryCode = (raw: string) => countries.get(raw) ?? raw;
const names = new Intl.DisplayNames(["zh-CN"], { type: "region" });
const labels = new Map<string, string>();
export function countryLabel(country: string) {
  if (labels.has(country)) return labels.get(country)!;
  const label = country === "global" ? "全球" : country === "?" ? "市场待核" : country === "zzz" ? "GSC 未知地区" :
    /^[A-Z]{2}$/.test(country) ? names.of(country) || country : country;
  labels.set(country, label);
  return label;
}
const topicHints: Array<[RegExp,string]> = [
  [/\bgemini\b/i,"Gemini API"], [/\bvercel\b/i,"Vercel AI Gateway"], [/\bopenrouter\b/i,"OpenRouter"],
  [/\blitellm\b/i,"LiteLLM"], [/\bportkey\b/i,"Portkey"], [/\bcloudflare\b/i,"Cloudflare AI Gateway"],
  [/\bopen webui\b/i,"Open WebUI"], [/\bclaude code\b/i,"Claude Code"], [/claude|anthropic/i,"Claude API"],
  [/\bopenai\b|\bgpt api\b/i,"OpenAI API"], [/deepseek/i,"DeepSeek API"], [/seedance/i,"Seedance API"],
  [/\bveo [0-9]/i,"Veo API"], [/\bmistral\b/i,"Mistral API"], [/\bgrok\b/i,"Grok API"],
  [/\bcomfyui\b/i,"ComfyUI"], [/\bollama\b/i,"Ollama"], [/\bvllm\b/i,"vLLM"], [/\bsglang\b/i,"SGLang"],
  [/\brunpod\b/i,"RunPod"], [/\bh100\b/i,"H100"], [/\bh200\b/i,"H200"], [/\ba100\b/i,"A100"],
  [/\bb200\b/i,"B200"], [/\bb300\b/i,"B300"], [/\brubin\b/i,"Vera Rubin"], [/\bmi455x\b/i,"AMD MI455X"],
  [/infiniband|roce/i,"GPU 网络"], [/kubernetes/i,"Kubernetes GPU"], [/gpu.*train/i,"GPU 训练"],
  [/gpu.*inferen/i,"GPU 推理"], [/\bgpu\b/i,"GPU"], [/sovereign ai/i,"主权 AI 基础设施"],
  [/\bgateway\b/i,"AI Gateway"], [/context window/i,"上下文窗口"], [/\binferencia\b|inferência|entrenamiento/i,"模型推理与训练"],
  [/free.*api|free tier/i,"免费 API"], [/image.*api|imagen.*api/i,"图像生成 API"], [/video.*api/i,"视频生成 API"],
  [/\bapi\b/i,"模型 API"], [/\bflat[\s-]?key\b/i,"Flatkey"]
];
const intents: Array<[RegExp,string]> = [
  [/\b(401|403|404|429|5\d\d|unauthorized|rate limit|error|erro|falha|failed|failure|timeout|troubleshoot)\b/i,"排障与运维"],
  [/\b(vs|versus|compar\w*|alternativ\w*|competitors?|mejor\w*|melhor\w*|best|which|top)\b/i,"对比选型"],
  [/\b(pric\w*|cost\w*|how much|tarif\w*|precios?|preços?|cuesta|custa|custo\w*|grat\w*|billing|free|cheap\w*|barat\w*|quota|budget)\b/i,"价格与额度"],
  [/^(what (is|are)|qué es|que es|o que [ée])\s|\bmeaning\b/i,"概念理解"],
  [/\b(keys?|chaves?|claves?|base url|access|setup|compatible|compatibility|integrat\w*|deployment|deploy|ejemplo|exemplo|example|guide|instalar|configurar)\b/i,"接入与部署"],
  [/\b(rent(?:al)?|aluguel|alugar|alquiler|alquilar|hosting)\b/i,"采购与租赁"],
  [/\b(context|latency|benchmark\w*|performance|specs?|memory|memoria|memória|vram|architecture|requirements?|security|assessment)\b/i,"规格与评估"]
];
function match(value: string, list: Array<[RegExp,string]>) {
  return list.find(([pattern]) => pattern.test(value))?.[1];
}
// Hints are suggestions. A saved topic takes precedence, and grouping does not
// approve an article, a language assignment or a change to TopicMap.
export function classify(query: string, topicName: string | undefined, business: string | undefined) {
  const topic = topicName || match(query,topicHints) || "话题待核";
  const category = business || (/GPU|H100|H200|A100|B200|B300|Vera Rubin|MI455X|显存|RunPod|Kubernetes|AI Factory/i.test(topic) ? "GPU" :
    /主权|供应商|compliance/i.test(topic) ? "企业与合规" : /ComfyUI|WebUI|Claude Code/i.test(topic) ? "工具" :
    /API|gateway|OpenRouter|LiteLLM|Portkey/i.test(topic) ? "API" : /模型|LLM|推理|inference|Ollama|SGLang|上下文/i.test(topic) ? "模型" : "分类待核");
  const intent = match(query,intents) || "意图待核";
  return { topic, category, intent };
}
