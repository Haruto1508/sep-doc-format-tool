import test from "node:test";
import assert from "node:assert/strict";
import { zip, unzip } from "../extension/src/shared/zip.js";

test("ZIP round-trip preserves UTF-8 files and binary payloads", async () => {
  const input = new Map([
    ["word/document.xml", "<w:document><w:body><w:p><w:r><w:t>Xin chào Việt Nam</w:t></w:r></w:p></w:body></w:document>"],
    ["[Content_Types].xml", "<Types/>"],
    ["media/bin.dat", new Uint8Array([1, 2, 3, 250, 251, 255])]
  ]);

  const packed = await zip(input);
  assert.ok(packed instanceof Uint8Array);
  assert.ok(packed.length > 50);

  const unpacked = await unzip(packed);
  assert.equal(unpacked.size, 3);
  const decoder = new TextDecoder();
  assert.equal(
    decoder.decode(unpacked.get("word/document.xml")),
    input.get("word/document.xml")
  );
  assert.deepEqual(unpacked.get("media/bin.dat"), input.get("media/bin.dat"));
});
