"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {sourceUrl,validateStory}=require("../scripts/lib/flatkey-signals.cjs");
const now=new Date("2027-01-02T10:00:00Z");
const base={date:"2027-01-06",country:"ES",lane:"extra",index:1,keyword:"ia de codigo abierto",queryLanguage:"es",pageUrl:"https://flatkey.ai/es/blog/ia-codigo-abierto-licencias-pesos",story:{kind:"planned_hotspot",origin:"vendor",originCountry:"global",sourceUrl:"https://cloud.google.com/use-cases/open-source-ai?hl=es",observedAt:"2027-01-02T08:51:32.224Z",expiresAt:"2027-01-16T08:51:32.224Z",marketHash:"a".repeat(64),researchHash:"b".repeat(64),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true}};
test("canonical Google Cloud language parameter preserves real dated planned evidence",()=>{
 assert.equal(sourceUrl(base.story.sourceUrl),true);assert.equal(validateStory(base,now),true);
 assert.equal(validateStory({...base,story:{...base.story,sourceUrl:base.story.sourceUrl.replace("hl=es","hl=pt")}},now),false);
 assert.equal(validateStory({...base,story:{...base.story,expiresAt:"2027-01-17T08:51:32.224Z"}},now),false);
 assert.equal(validateStory({...base,story:{...base.story,eventId:"invented"}},now),false);
});
test("only exact public locale URL syntax is accepted",()=>{
 for(const value of ["https://example.com/docs?hl=es","https://cloud.google.com/use-cases/open-source-ai?hl=es&token=private","https://cloud.google.com/use-cases/open-source-ai?hl=es&hl=es","https://cloud.google.com/use-cases/open-source-ai?hl=%65s","https://cloud.google.com/use-cases/open-source-ai?hl=es#fragment","https://user@cloud.google.com/use-cases/open-source-ai?hl=es","https://cloud.google.com:8443/use-cases/open-source-ai?hl=es","https://cloud.google.com/?hl=es","https://cloud.google.com.evil.test/docs?hl=es","http://cloud.google.com/docs?hl=es"])
 assert.equal(sourceUrl(value),false,value);
 assert.equal(sourceUrl("https://cloud.google.com/use-cases/open-source-ai"),true);
});
