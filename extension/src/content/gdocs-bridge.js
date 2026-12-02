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

  function simulateClick(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const clientX = rect.left + rect.width / 2;
    const clientY = rect.top + rect.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, button: 0, buttons: 1, clientX, clientY };
    if (typeof PointerEvent !== "undefined") {
      el.dispatchEvent(new PointerEvent("pointerdown", opts));
      el.dispatchEvent(new PointerEvent("pointerup", opts));
    }
    ["mousedown", "mouseup", "click"].forEach((evType) => {
      el.dispatchEvent(new MouseEvent(evType, opts));
    });
    return true;
  }

  function findVisibleInput() {
    const selectors = [
      ".docs-findbar-input",
      ".docs-findandreplacedialog input:not([type])",
      ".docs-findandreplacedialog input[type='text']",
      ".docs-findandreplacedialog .docs-findinput-input",
      ".docs-findandreplacedialog input.jfk-textinput",
      "input[aria-label*='Find' i]",
      "input[aria-label*='Tìm' i]"
    ];
    for (const sel of selectors) {
      const candidates = document.querySelectorAll(sel);
      for (const el of candidates) {
        if (el.offsetParent !== null || el.getClientRects().length > 0) return el;
      }
    }
    return null;
  }

  function scrollGoogleDocsToRatio(scrollRatio) {
    if (typeof scrollRatio !== "number" || !Number.isFinite(scrollRatio)) return false;
    const candidates = [
      document.querySelector(".kix-appview-editor"),
      document.querySelector(".docs-editor-container"),
      document.scrollingElement
    ].filter(Boolean);

    for (const scroller of candidates) {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll > 100) {
        const targetTop = Math.max(0, Math.round(scrollRatio * maxScroll - scroller.clientHeight * 0.22));
        scroller.scrollTo({ top: targetTop, behavior: "smooth" });
        return true;
      }
    }
    return false;
  }

  async function jumpToTextInGoogleDocs(rawSnippet, scrollRatio = null) {
    const clean = (rawSnippet || "")
      .replace(/^\[Ảnh\]\s*/i, "")
      .replace(/^\[Hình ảnh sau:\s*"/i, "")
      .replace(/"…\]$/i, "")
      .replace(/…$/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 50);

    const scrolled = scrollGoogleDocsToRatio(scrollRatio);

    if (clean && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(clean).catch(() => {});
    }

    let findInput = findVisibleInput();
    if (!findInput && clean) {
      // Try opening Google Docs Edit menu -> Find and replace if available
      const editMenu = document.getElementById("docs-edit-menu");
      if (editMenu) {
        simulateClick(editMenu);
        await new Promise((r) => setTimeout(r, 140));
        const menuItems = document.querySelectorAll(".goog-menuitem");
        for (const item of menuItems) {
          const accel = item.querySelector(".goog-menuitem-accel")?.textContent || "";
          const label = item.textContent || "";
          if (
            /Ctrl\+[HF]/i.test(accel) ||
            /⌘[HF]/i.test(accel) ||
            /Find and replace|Tìm và thay thế|Tìm kiếm/i.test(label)
          ) {
            simulateClick(item);
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 200));
        findInput = findVisibleInput();
      }
    }

    if (findInput && clean) {
      findInput.focus();
      const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (nativeSetter) {
        nativeSetter.call(findInput, clean);
      } else {
        findInput.value = clean;
      }
      findInput.dispatchEvent(new Event("input", { bubbles: true }));
      findInput.dispatchEvent(new Event("change", { bubbles: true }));

      await new Promise((r) => setTimeout(r, 150));
      const nextBtn =
        document.querySelector(".docs-findandreplacedialog-button-next") ||
        document.querySelector(".docs-findbar-next") ||
        document.querySelector("[aria-label*='Next' i][role='button']") ||
        document.querySelector("[aria-label*='Tiếp' i][role='button']") ||
        document.querySelector("[aria-label*='Sau' i][role='button']") ||
        document.querySelector("[data-tooltip*='Next' i]") ||
        document.querySelector("[data-tooltip*='Tiếp' i]");

      if (nextBtn) {
        simulateClick(nextBtn);
      } else {
        ["keydown", "keypress", "keyup"].forEach((ev) => {
          findInput.dispatchEvent(
            new KeyboardEvent(ev, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
          );
        });
      }
      showToast(`Đã nhảy tới đoạn: "${clean.slice(0, 42)}..."`);
      return { jumped: true, scrolled };
    }

    if (scrolled) {
      const pct = Math.round((scrollRatio || 0) * 100);
      showToast(
        clean
          ? `Đã cuộn tới vùng ~${pct}% & copy đoạn tìm kiếm (nhấn Ctrl+F → Ctrl+V để tô sáng chính xác).`
          : `Đã cuộn tới vùng hình ảnh (~${pct}%).`
      );
      return { jumped: false, scrolled: true };
    }

    showToast(`Đã copy đoạn cần tìm — nhấn Ctrl+F rồi Ctrl+V trong Docs: "${clean.slice(0, 40)}"`);
    return { jumped: false, scrolled: false };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      if (msg.type === "PING_BRIDGE") {
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "CAPTURE_SELECTION") {
        const text = await captureSelectionText();
        sendResponse({ ok: true, text });
        return;
      }

      if (msg.type === "LOCATE_SNIPPET") {
        const res = await jumpToTextInGoogleDocs(msg.snippet, msg.scrollRatio ?? null);
        sendResponse({ ok: true, ...res });
        return;
      }
    })().catch((err) => {
      sendResponse({ ok: false, error: err?.message || String(err) });
    });

    return true;
  });
})();
