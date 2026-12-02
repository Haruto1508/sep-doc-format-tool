/**
 * Content Script running on https://docs.google.com/document/*
 * - Same-origin DOCX export fetch (uses existing browser session cookies)
 * - Selection ("quét khối") capture helper
 * - Visual toast & clipboard copy for locating errors in Google Docs
 */

(() => {
  if (window.__DOCFORMAT_BRIDGE_LOADED__) return;
  window.__DOCFORMAT_BRIDGE_LOADED__ = true;

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const parts = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
    }
    return btoa(parts.join(""));
  }

  function showToast(msg) {
    let toast = document.getElementById("docformat-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "docformat-toast";
      Object.assign(toast.style, {
        position: "fixed",
        bottom: "20px",
        right: "20px",
        zIndex: "999999",
        background: "#1e293b",
        color: "#f8fafc",
        padding: "10px 14px",
        borderRadius: "10px",
        fontSize: "12.5px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        boxShadow: "0 8px 24px rgba(15, 23, 42, 0.25)",
        border: "1px solid #334155",
        maxWidth: "340px",
        transition: "opacity 0.2s ease"
      });
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.opacity = "1";
    clearTimeout(window.__docformatToastTimer);
    window.__docformatToastTimer = setTimeout(() => {
      if (toast) toast.style.opacity = "0";
    }, 3500);
  }

  async function captureSelectionText() {
    // 1. Standard DOM selection (works when accessibility mode or DOM overlays are selected)
    const domSel = window.getSelection()?.toString()?.trim();
    if (domSel) return domSel;

    // 2. Try copying Google Docs canvas selection via execCommand or clipboard
    try {
      const activeFrame = document.querySelector("iframe.docs-texteventtarget-iframe");
      if (activeFrame?.contentDocument) {
        activeFrame.contentDocument.execCommand("copy");
      } else {
        document.execCommand("copy");
      }
      if (navigator.clipboard?.readText) {
        const clip = await navigator.clipboard.readText();
        if (clip?.trim()) return clip.trim();
      }
    } catch {
      // Clipboard may require user gesture in Side Panel
    }
    return "";
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      if (msg.type === "PING_BRIDGE") {
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "FETCH_DOCX_SAME_ORIGIN") {
        const url = `https://docs.google.com/document/d/${encodeURIComponent(msg.docId)}/export?format=docx`;
        const resp = await fetch(url, { credentials: "include" });
        if (!resp.ok) {
          throw new Error(`Không xuất được DOCX từ Google Docs (HTTP ${resp.status}). Hãy đảm bảo bạn đã đăng nhập và có quyền xem tài liệu.`);
        }
        const buf = await resp.arrayBuffer();
        const base64 = arrayBufferToBase64(buf);
        sendResponse({ ok: true, base64 });
        return;
      }

      if (msg.type === "CAPTURE_SELECTION") {
        const text = await captureSelectionText();
        sendResponse({ ok: true, text });
        return;
      }

      if (msg.type === "LOCATE_SNIPPET") {
        const clean = (msg.snippet || "").replace(/…$/, "").trim();
        if (clean && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(clean).catch(() => {});
        }
        showToast(`Đã copy đoạn lỗi — nhấn Ctrl+F rồi Ctrl+V trong Google Docs để nhảy tới: "${clean.slice(0, 42)}"`);
        sendResponse({ ok: true });
        return;
      }
    })().catch((err) => {
      sendResponse({ ok: false, error: err?.message || String(err) });
    });

    return true;
  });
})();
