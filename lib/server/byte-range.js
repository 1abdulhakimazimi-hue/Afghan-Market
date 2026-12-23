export function parseByteRange(header, size) {
  if (typeof header !== "string" || !Number.isSafeInteger(size) || size < 0) {
    return { invalid: true };
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || size === 0 || (!match[1] && !match[2])) return { invalid: true };

  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return { invalid: true };
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) {
      return { invalid: true };
    }
    end = Math.min(end, size - 1);
  }
  return { start, end, length: end - start + 1 };
}

export async function* readByteRange(webStream, range) {
  const reader = webStream.getReader();
  let position = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      const chunkStart = position;
      const chunkEnd = position + chunk.length - 1;
      position += chunk.length;
      if (chunkEnd < range.start) continue;
      if (chunkStart > range.end) {
        await reader.cancel();
        break;
      }
      const from = Math.max(0, range.start - chunkStart);
      const to = Math.min(chunk.length, range.end - chunkStart + 1);
      if (to > from) yield chunk.subarray(from, to);
      if (chunkEnd >= range.end) {
        await reader.cancel();
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function isValidContentRange(value, range, size) {
  if (typeof value !== "string" || !range ||
      !Number.isSafeInteger(size) || size < 0) return false;
  const match = /^bytes (\\d+)-(\\d+)\\/(\\d+)$/i.exec(value.trim());
  if (!match) return false;
  return Number(match[1]) === range.start &&
    Number(match[2]) === range.end &&
    Number(match[3]) === size &&
    range.end < size;
}
