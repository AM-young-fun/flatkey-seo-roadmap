const test=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {publicationBodyVersion}=require("../src/lib/editorial-publication-version.ts");

test("verified reciprocal histories resolve only the exact original publication",{
  skip:!process.env.SEO_FOLLOWUP_HISTORY_EVIDENCE_DIRECTORY,
},()=>{
  const fs=require("node:fs"),path=require("node:path");
  for(const index of [0,1]){
    const proof=JSON.parse(fs.readFileSync(path.join(process.env.SEO_FOLLOWUP_HISTORY_EVIDENCE_DIRECTORY,
      `publication-${index}.json`),"utf8"));
    const record=proof.publication,unchanged=structuredClone(record);
    assert.notEqual(proof.before,proof.after);
    assert.equal(publicationBodyVersion(record),proof.after);
    for(const field of ["id","taskId","version","siteDomain","status","country","language","pageUrl","publishedAt"])
      assert.equal(publicationBodyVersion({...record,[field]:"changed"}),proof.before,field);
    assert.equal(publicationBodyVersion({...record,automaticWrite:{...record.automaticWrite,sourceId:"changed"}}),proof.before);
    const unknown="b".repeat(64);
    assert.equal(publicationBodyVersion({...record,automaticWrite:{...record.automaticWrite,contentVersion:unknown}}),unknown);
    assert.deepEqual(record,unchanged);
  }
});
