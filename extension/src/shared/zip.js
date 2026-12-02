/**
 * Pure-JS ZIP reader & writer using Web Streams CompressionStream / DecompressionStream
 * ('deflate-raw'), compatible with Chrome, Edge, Firefox, and Node 20+.
 */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function runStream(bytes, stream) {
  const writer = stream.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const reader = stream.readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== "undefined") {
    return runStream(bytes, new DecompressionStream("deflate-raw"));
  }
  const { inflateRawSync } = await import("node:zlib");
  return new Uint8Array(inflateRawSync(bytes));
}

async function deflateRaw(bytes) {
  if (typeof CompressionStream !== "undefined") {
    return runStream(bytes, new CompressionStream("deflate-raw"));
  }
  const { deflateRawSync } = await import("node:zlib");
  return new Uint8Array(deflateRawSync(bytes));
}

const textDecoder = new TextDecoder("utf-8");
const textEncoder = new TextEncoder();

function findEocdOffset(view, bytes) {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      return i;
    }
  }
  throw new Error("Invalid ZIP/DOCX file: End of Central Directory not found");
}

/**
 * Unpack a ZIP/DOCX buffer into a Map<filename, Uint8Array>.
 */
export async function unzip(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(view, bytes);

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const files = new Map();
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    const sig = view.getUint32(ptr, true);
    if (sig !== 0x02014b50) {
      throw new Error(`Invalid Central Directory header at ${ptr}`);
    }
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = textDecoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith("/")) continue;

    const lfhSig = view.getUint32(localHeaderOffset, true);
    if (lfhSig !== 0x04034b50) {
      throw new Error(`Invalid Local File Header for ${fileName}`);
    }
    const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const compBytes = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      files.set(fileName, new Uint8Array(compBytes));
    } else if (method === 8) {
      files.set(fileName, await inflateRaw(compBytes));
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${fileName}`);
    }
  }

  return files;
}

/**
 * Pack a Map<filename, Uint8Array | string> into a valid ZIP/DOCX Uint8Array.
 */
export async function zip(filesMap) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;
  let entryCount = 0;

  for (const [name, raw] of filesMap.entries()) {
    const nameBytes = textEncoder.encode(name);
    const dataBytes = typeof raw === "string" ? textEncoder.encode(raw) : raw;
    const crc = crc32(dataBytes);
    const compressed = await deflateRaw(dataBytes);
    const useDeflate = compressed.length < dataBytes.length;
    const payload = useDeflate ? compressed : dataBytes;
    const method = useDeflate ? 8 : 0;

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0x5421, true); // mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, payload);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    cdParts.push(cdh);
    offset += lfh.length + payload.length;
    entryCount++;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const part of cdParts) cdSize += part.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entryCount, true);
  ev.setUint16(10, entryCount, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + cdSize + eocd.length;
  const result = new Uint8Array(totalSize);
  let pos = 0;
  for (const p of localParts) {
    result.set(p, pos);
    pos += p.length;
  }
  for (const p of cdParts) {
    result.set(p, pos);
    pos += p.length;
  }
  result.set(eocd, pos);
  return result;
}
