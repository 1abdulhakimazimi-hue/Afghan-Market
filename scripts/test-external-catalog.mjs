import assert from "node:assert/strict";
import handler from "../api/external-catalog.js";
function response(){return {headers:{},setHeader(k,v){this.headers[k]=v},end(body){this.body=body;this.ended=true}}}
const originalFetch=globalThis.fetch;
try {
  let r=response(); await handler({method:"POST",query:{}},r); assert.equal(r.statusCode,405);
  r=response(); await handler({method:"GET",query:{source:"unknown",q:"test"}},r); assert.equal(r.statusCode,400);
  r=response(); await handler({method:"GET",query:{source:"fdroid",q:"fdroid"}},r); assert.equal(r.statusCode,502); // network is mocked below
  globalThis.fetch=async (url)=>({ok:true,status:200,json:async()=>{
    const u=String(url);
    if(u.includes("search_apps")) return {apps:[{packageName:"org.example.app",name:"Example",summary:"Sample",suggestedVersionName:"1.2"}]};
    if(u.includes("api.github.com/search/repositories")) return {items:[{full_name:"example/app",name:"app",description:"GitHub app",html_url:"https://github.com/example/app",owner:{avatar_url:"https://avatars.githubusercontent.com/u/1"}}]};
    if(u.includes("api.github.com/repos/")) return [{tag_name:"v1.2",html_url:"https://github.com/example/app/releases/tag/v1.2",assets:[{name:"app.apk",browser_download_url:"https://github.com/example/app/releases/download/v1.2/app.apk"}]}];
    if(u.includes("gitlab.com/api/v4/projects?")) return [{id:12,path_with_namespace:"example/app",name:"app",description:"GitLab app",web_url:"https://gitlab.com/example/app"}];
    if(u.includes("gitlab.com/api/v4/projects/12/releases")) return [{tag_name:"v1.2",_links:{self:"https://gitlab.com/api/v4/projects/12/releases/v1.2"}}];
    throw new Error("unexpected upstream " + u);
  }});
  for (const source of ["fdroid","github","gitlab"]) {
    r=response(); await handler({method:"GET",query:{source,q:"example"}},r);
    assert.equal(r.statusCode,200,source);
    const body=JSON.parse(r.body); assert.ok(body.apps.length,source);
    assert.ok(body.apps.every(a=>a.verified===false && a.downloadable===false),source);
    assert.ok(body.apps.every(a=>/^https:\/\//.test(a.releaseUrl)),source);
  }
  console.log("External catalog contract tests passed: method/query validation, F-Droid/GitHub/GitLab mapping, external HTTPS source pages, and fail-closed download state.");
} finally { globalThis.fetch=originalFetch; }
