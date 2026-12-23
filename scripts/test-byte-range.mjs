import assert from "node:assert/strict";
import { parseByteRange, readByteRange, isValidContentRange } from "../lib/server/byte-range.js";

assert.deepEqual(parseByteRange("bytes=0-3", 10), { start: 0, end: 3, length: 4 });
assert.deepEqual(parseByteRange("bytes=3-", 10), { start: 3, end: 9, length: 7 });
assert.deepEqual(parseByteRange("bytes=-4", 10), { start: 6, end: 9, length: 4 });
assert.deepEqual(parseByteRange("bytes=8-99", 10), { start: 8, end: 9, length: 2 });
for (const value of ["items=0-1", "bytes=10-11", "bytes=5-2", "bytes=-0", "bytes=1-2,4-5", "bytes=-", "bytes=abc-def"]) {
  assert.equal(parseByteRange(value, 10).invalid, true, value);
}
assert.equal(parseByteRange("bytes=0-0", 0).invalid, true);

const validRange = { start: 2, end: 5, length: 4 };
assert.equal(isValidContentRange("bytes 2-5/10", validRange, 10), true);
assert.equal(isValidContentRange("bytes 1-5/10", validRange, 10), false);
assert.equal(isValidContentRange("bytes 2-5/11", validRange, 10), false);
assert.equal(isValidContentRange("bytes */10", validRange, 10), false);
assert.equal(isValidContentRange(null, validRange, 10), false);


const source = new ReadableStream({
  start(controller) {
    controller.enqueue(new TextEncoder().encode("abc"));
    controller.enqueue(new TextEncoder().encode("defg"));
    controller.enqueue(new TextEncoder().encode("hij"));
    controller.close();
  }
});
const chunks = [];
for await (const chunk of readByteRange(source, { start: 2, end: 7 })) chunks.push(chunk);
assert.equal(Buffer.concat(chunks).toString(), "cdefgh");
console.log("Byte-range parser and streaming tests passed.");
