export function isApkZipHeader(value) {
  if (!(value instanceof Uint8Array) || value.length < 4) return false;
  return value[0] === 0x50 && value[1] === 0x4b &&
    value[2] === 0x03 && value[3] === 0x04;
}
