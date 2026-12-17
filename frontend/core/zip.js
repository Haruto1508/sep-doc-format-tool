import { desktop } from "../desktop.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Frame lengths count bytes, including for entry names with non-ASCII text.
// Avoid JSON/base64 for images and other large DOCX parts.
export async function unzip(buffer) {
  const bytes = await desktop.processDocx("unpack", new Uint8Array(buffer));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const files = new Map();
  let pos = 0;
  while (pos < bytes.length) {
    const n = view.getUint32(pos, true), size = view.getUint32(pos + 4, true);
    pos += 8;
    const name = decoder.decode(bytes.subarray(pos, pos + n));
    pos += n;
    files.set(name, bytes.subarray(pos, pos + size));
    pos += size;
  }
  return files;
}

export async function zip(files) {
  const frames = [];
  for (const [path, data] of files) {
    const name = encoder.encode(path);
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    const header = new DataView(new ArrayBuffer(8));
    header.setUint32(0, name.byteLength, true);
    header.setUint32(4, bytes.byteLength, true);
    frames.push(header, name, bytes);
  }
  return desktop.processDocx("pack", new Uint8Array(await new Blob(frames).arrayBuffer()));
}
