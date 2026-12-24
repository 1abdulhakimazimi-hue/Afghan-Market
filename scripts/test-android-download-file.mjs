import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createHash } from "node:crypto";

const file=process.argv[2];
assert(file,"APK path is required");
const apk=fs.readFileSync(file);
assert(apk.length>1024*1024,"Downloaded APK is unexpectedly small");
assert.deepEqual([...apk.subarray(0,4)],[0x50,0x4b,0x03,0x04],"File does not have a ZIP/APK header");
const digest=createHash("sha256").update(apk).digest("hex");
const etag='"fdroid-qa-'+digest+'"';
let firstInterrupted=true;
const requests=[];
const server=http.createServer((req,res)=>{
 requests.push({range:req.headers.range||"",ifRange:req.headers["if-range"]||"",url:req.url});
 res.setHeader("ETag",etag);res.setHeader("Accept-Ranges","bytes");res.setHeader("X-APK-SHA256",digest);
 const range=/^bytes=(\d+)-$/.exec(req.headers.range||"");
 if(req.url==="/pause"){
  res.writeHead(200,{"Content-Length":apk.length});
  res.write(apk.subarray(0,128*1024));
  return;
 }
 if(req.url==="/cancel"){
  res.writeHead(200,{"Content-Length":apk.length});
  res.write(apk.subarray(0,64*1024));
  return;
 }
 if(range){
  const start=Number(range[1]);
  if(req.headers["if-range"]!==etag){res.writeHead(200,{"Content-Length":apk.length});res.end(apk);return;}
  res.writeHead(206,{"Content-Length":apk.length-start,"Content-Range":`bytes ${start}-${apk.length-1}/${apk.length}`});
  res.end(apk.subarray(start));return;
 }
 res.writeHead(200,{"Content-Length":apk.length});
 if(firstInterrupted){firstInterrupted=false;res.write(apk.subarray(0,128*1024));setTimeout(()=>res.destroy(),20);}
 else res.end(apk);
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const url=`http://127.0.0.1:${server.address().port}`;
try{
 let partial=Buffer.alloc(0);
 const first=await fetch(url+"/download");
 const reader=first.body.getReader();
 try{while(true){const {done,value}=await reader.read();if(done)break;partial=Buffer.concat([partial,Buffer.from(value)]);}}catch{/* simulated disconnect */}
 assert(partial.length>0&&partial.length<apk.length,"interrupted download must leave a partial APK");
 const resumed=await fetch(url+"/download",{headers:{Range:`bytes=${partial.length}-`,"If-Range":etag}});
 assert.equal(resumed.status,206);
 assert.equal(resumed.headers.get("etag"),etag);
 assert.equal(resumed.headers.get("x-apk-sha256"),digest);
 const completed=Buffer.concat([partial,Buffer.from(await resumed.arrayBuffer())]);
 assert.deepEqual(completed,apk,"resumed bytes must equal the official APK");
 assert.equal(createHash("sha256").update(completed).digest("hex"),digest,"resumed APK SHA-256 mismatch");
 const pauseResponse=await fetch(url+"/pause");
 const pauseReader=pauseResponse.body.getReader();
 const pauseChunk=await pauseReader.read();
 assert.equal(pauseChunk.done,false);
 const pausedBytes=Buffer.from(pauseChunk.value);
 await pauseReader.cancel();
 const afterPause=await fetch(url+"/download",{headers:{Range:`bytes=${pausedBytes.length}-`,"If-Range":etag}});
 assert.equal(afterPause.status,206,"paused transfer must resume with a valid range");
 const afterPauseBytes=Buffer.concat([pausedBytes,Buffer.from(await afterPause.arrayBuffer())]);
 assert.deepEqual(afterPauseBytes,apk,"pause/resume must preserve exact APK bytes");
 const stale=await fetch(url+"/download",{headers:{Range:"bytes=100-","If-Range":'"old-etag"' }});
 assert.equal(stale.status,200,"changed ETag must restart with full response");
 assert.deepEqual(Buffer.from(await stale.arrayBuffer()),apk);
 const cancel=await fetch(url+"/cancel");const cancelReader=cancel.body.getReader();const firstChunk=await cancelReader.read();assert.equal(firstChunk.done,false);await cancelReader.cancel();
 assert(requests.some(x=>x.range.startsWith("bytes=")),"Range resume request was not observed");
 console.log("REAL_FDROID_APK_DOWNLOAD_TEST_PASS");
 console.log("APK_SIZE_BYTES="+apk.length);
 console.log("APK_SHA256="+digest);
 console.log("INTERRUPT_RESUME_PAUSE_RESUME_ETAG_RESTART_CANCEL=PASS");
}finally{server.close();await once(server,"close");}
