import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { createHash } from "node:crypto";

const payload = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(512 * 1024, 0x5a)]);
const etag = '"qa-strong-etag-v1"';
const digest = createHash("sha256").update(payload).digest("hex");
let requests = [];
let dropFirst = true;
const server = http.createServer((req, res) => {
  requests.push({ method: req.method, range: req.headers.range || "", ifRange: req.headers["if-range"] || "" });
  res.setHeader("ETag", etag);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("X-APK-SHA256", digest);
  const range = /^bytes=(\\d+)-$/.exec(req.headers.range || "");
  if (range) {
    const start = Number(range[1]);
    if (req.headers["if-range"] !== etag) {
      res.writeHead(200, { "Content-Length": payload.length });
      res.end(payload);
      return;
    }
    res.writeHead(206, { "Content-Length": payload.length - start, "Content-Range": `bytes ${start}-${payload.length - 1}/${payload.length}` });
    res.end(payload.subarray(start));
    return;
  }
  res.writeHead(200, { "Content-Length": payload.length });
  if (dropFirst) {
    dropFirst = false;
    res.write(payload.subarray(0, 64 * 1024));
    setTimeout(() => res.destroy(), 5);
  } else res.end(payload);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}/download`;
let partial = Buffer.alloc(0);
try {
  const controller = new AbortController();
  const first = await fetch(url, { signal: controller.signal }).catch(() => null);
  if (first?.body) {
    const reader = first.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        partial = Buffer.concat([partial, Buffer.from(value)]);
      }
    } catch { /* simulated network drop */ }
  }
  assert(partial.length > 0 && partial.length < payload.length, "first transfer must stop with a partial file");

  const resumed = await fetch(url, { headers: { Range: `bytes=${partial.length}-`, "If-Range": etag } });
  assert.equal(resumed.status, 206);
  assert.equal(resumed.headers.get("etag"), etag);
  assert.equal(resumed.headers.get("x-apk-sha256"), digest);
  const rest = Buffer.from(await resumed.arrayBuffer());
  const complete = Buffer.concat([partial, rest]);
  assert.deepEqual(complete, payload, "resumed bytes must reproduce the exact APK payload");
  assert.equal(createHash("sha256").update(complete).digest("hex"), digest);

  const changed = await fetch(url, { headers: { Range: "bytes=10-", "If-Range": '"stale-etag"' } });
  assert.equal(changed.status, 200, "changed entity tag must force a complete restart");
  assert.deepEqual(Buffer.from(await changed.arrayBuffer()), payload);

  const cancel = new AbortController();
  const cancelled = await fetch(url, { signal: cancel.signal });
  const reader = cancelled.body.getReader();
  const firstChunk = await reader.read();
  assert.equal(firstChunk.done, false);
  await reader.cancel();
  assert(requests.length >= 4, "range, restart, and cancel requests must reach the server");
  console.log("Android download contract passed: interrupted transfer, Range resume, ETag restart, cancel, SHA-256.");
} finally {
  server.close();
  await once(server, "close");
}
