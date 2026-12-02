/**
 * Lightweight, runtime-agnostic XML parser & serializer for OOXML (.docx).
 * Works in Service Workers, Browser Windows, and Node.js without DOMParser.
 */

export function decodeXmlEntities(str) {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, "&");
}

export function encodeXmlEntities(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parseAttributes(attrStr) {
  const attrs = {};
  const attrRegex = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = attrRegex.exec(attrStr)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

export function parseXml(xmlString) {
  let declaration = "";
  let s = xmlString;
  const declMatch = s.match(/^\s*(<\?xml[\s\S]*?\?>)\s*/);
  if (declMatch) {
    declaration = declMatch[1];
    s = s.slice(declMatch[0].length);
  }

  const root = { type: "root", declaration, children: [] };
  const stack = [root];

  let pos = 0;
  const len = s.length;

  while (pos < len) {
    const lt = s.indexOf("<", pos);
    if (lt === -1) {
      const tail = s.slice(pos);
      if (tail) {
        stack[stack.length - 1].children.push({ type: "text", text: decodeXmlEntities(tail) });
      }
      break;
    }

    if (lt > pos) {
      const text = s.slice(pos, lt);
      stack[stack.length - 1].children.push({ type: "text", text: decodeXmlEntities(text) });
    }

    if (s.startsWith("<!--", lt)) {
      const end = s.indexOf("-->", lt + 4);
      const closeIdx = end === -1 ? len : end + 3;
      stack[stack.length - 1].children.push({
        type: "raw",
        raw: s.slice(lt, closeIdx)
      });
      pos = closeIdx;
      continue;
    }

    if (s.startsWith("<![CDATA[", lt)) {
      const end = s.indexOf("]]>", lt + 9);
      const closeIdx = end === -1 ? len : end + 3;
      stack[stack.length - 1].children.push({
        type: "raw",
        raw: s.slice(lt, closeIdx)
      });
      pos = closeIdx;
      continue;
    }

    if (s.startsWith("<?", lt)) {
      const end = s.indexOf("?>", lt + 2);
      const closeIdx = end === -1 ? len : end + 2;
      stack[stack.length - 1].children.push({
        type: "raw",
        raw: s.slice(lt, closeIdx)
      });
      pos = closeIdx;
      continue;
    }

    const gt = s.indexOf(">", lt + 1);
    if (gt === -1) break;

    const tagContent = s.slice(lt + 1, gt);
    if (tagContent.startsWith("/")) {
      const closingTag = tagContent.slice(1).trim();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].name === closingTag) {
          stack.length = i;
          break;
        }
      }
    } else {
      const selfClosing = tagContent.endsWith("/");
      const body = selfClosing ? tagContent.slice(0, -1).trim() : tagContent.trim();
      const spaceIdx = body.search(/\s/);
      const name = spaceIdx === -1 ? body : body.slice(0, spaceIdx);
      const attrStr = spaceIdx === -1 ? "" : body.slice(spaceIdx + 1);
      const node = {
        type: "element",
        name,
        attrs: parseAttributes(attrStr),
        children: []
      };
      stack[stack.length - 1].children.push(node);
      if (!selfClosing) {
        stack.push(node);
      }
    }

    pos = gt + 1;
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

export function removeChildrenByName(node, name) {
  if (!node?.children) return;
  node.children = node.children.filter((c) => !(c.type === "element" && c.name === name));
}

export function createElement(name, attrs = {}, children = []) {
  return { type: "element", name, attrs: { ...attrs }, children };
}
