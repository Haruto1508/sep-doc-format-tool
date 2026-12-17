import { desktop } from "../desktop.js";

function encodeXmlEntities(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Cache immutable package parts by byte identity. Changes create new byte arrays.
const parts = new WeakMap();
export const readPart = bytes => bytes && parts.get(bytes);

export async function cachePart(bytes) {
  if (!parts.has(bytes)) parts.set(bytes, await readDocument(bytes));
  return parts.get(bytes);
}

export async function readDocument(bytes) {
  if (!bytes) throw new Error("Không tìm thấy word/document.xml trong tệp DOCX.");
  const data = await desktop.processDocx("xml", bytes);
  return JSON.parse(new TextDecoder().decode(data));
}

export async function readParts(files) {
  const root = await readDocument(files.get("word/document.xml"));
  for (const [name, bytes] of files) {
    if (/^word\/(?:_rels\/.+\.rels|(?:styles|numbering|settings|footnotes|endnotes|(?:header|footer)[^/]*)\.xml)$/i.test(name)) {
      await cachePart(bytes);
    }
  }
  return root;
}

export function serializeXml(node) {
  if (node.type === "root") {
    const prefix = node.declaration ? `${node.declaration}\n` : "";
    return prefix + node.children.map(serializeXml).join("");
  }
  if (node.type === "text") {
    return encodeXmlEntities(node.text);
  }
  if (node.type === "raw") {
    return node.raw;
  }
  const attrParts = [];
  for (const [k, v] of Object.entries(node.attrs || {})) {
    if (v !== undefined && v !== null) {
      attrParts.push(`${k}="${encodeXmlEntities(v)}"`);
    }
  }
  const attrStr = attrParts.length ? " " + attrParts.join(" ") : "";
  if (!node.children || node.children.length === 0) {
    return `<${node.name}${attrStr}/>`;
  }
  return `<${node.name}${attrStr}>${node.children.map(serializeXml).join("")}</${node.name}>`;
}

export function findChild(node, name) {
  if (!node?.children) return null;
  return node.children.find((c) => c.type === "element" && c.name === name) || null;
}

export function findChildren(node, name) {
  if (!node?.children) return [];
  return node.children.filter((c) => c.type === "element" && c.name === name);
}

export function findDescendants(node, name, results = []) {
  if (!node?.children) return results;
  for (const child of node.children) {
    if (child.type === "element") {
      if (child.name === name) results.push(child);
      findDescendants(child, name, results);
    }
  }
  return results;
}

export function ensureChild(node, name, defaultAttrs = {}) {
  let child = findChild(node, name);
  if (!child) {
    child = { type: "element", name, attrs: { ...defaultAttrs }, children: [] };
    node.children.push(child);
  }
  return child;
}

export function createElement(name, attrs = {}, children = []) {
  return { type: "element", name, attrs: { ...attrs }, children };
}
