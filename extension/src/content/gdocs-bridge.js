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

  function removeSpotlight() {
    document.getElementById("docformat-error-spotlight")?.remove();
  }

  function showSpotlightOverlay({ pageEl, scroller, yRatioInPage, scrollRatio, cleanText, errorTitle, pageHint }) {
    removeSpotlight();

    const styleId = "docformat-spotlight-style";
    if (!document.getElementById(styleId)) {
      const st = document.createElement("style");
      st.id = styleId;
      st.textContent = `
        @keyframes docformatPulse {
          0%, 100% { box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.85), 0 0 18px rgba(245, 158, 11, 0.45); }
          50% { box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.9), 0 0 26px rgba(239, 68, 68, 0.55); }
        }
      `;
      document.head.appendChild(st);
    }

    const ratio = typeof yRatioInPage === "number" && Number.isFinite(yRatioInPage) ? yRatioInPage : 0.2;
    const host = pageEl || scroller || document.body;
    const hostPos = window.getComputedStyle(host).position;
    if (hostPos === "static") host.style.position = "relative";

    const box = document.createElement("div");
    box.id = "docformat-error-spotlight";

    let topPx = 120;
    let leftCss = "6%";
    let widthCss = "88%";
    if (pageEl) {
      topPx = Math.max(24, Math.round(ratio * pageEl.offsetHeight) - 16);
    } else if (scroller) {
      const sr = typeof scrollRatio === "number" ? scrollRatio : 0.2;
      topPx = Math.max(24, Math.round(sr * scroller.scrollHeight) - 16);
      leftCss = "12%";
      widthCss = "76%";
    }

    Object.assign(box.style, {
      position: "absolute",
      top: `${topPx}px`,
      left: leftCss,
      width: widthCss,
      height: "42px",
      background: "rgba(250, 204, 21, 0.28)",
      border: "2px solid #f59e0b",
      borderRadius: "6px",
      zIndex: "99998",
      pointerEvents: "none",
      animation: "docformatPulse 1.4s ease-in-out 4"
    });

    const badge = document.createElement("div");
    Object.assign(badge.style, {
      position: "absolute",
      top: "-34px",
      left: "0",
      background: "#1e293b",
      color: "#fef08a",
      padding: "5px 10px",
      borderRadius: "8px",
      fontSize: "12px",
      fontFamily: "system-ui, -apple-system, sans-serif",
      fontWeight: "600",
      display: "flex",
      alignItems: "center",
      gap: "8px",
      boxShadow: "0 6px 18px rgba(15, 23, 42, 0.35)",
      border: "1px solid #f59e0b",
      pointerEvents: "auto",
      maxWidth: "100%",
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis"
    });

    const titlePart = errorTitle ? `${errorTitle} • ` : "";
    const pagePart = pageHint ? `Trang ~${pageHint}: ` : "";
    const textPart = cleanText ? `"${cleanText.slice(0, 44)}"` : "Vị trí hình ảnh / đoạn lỗi";

    const labelSpan = document.createElement("span");
    labelSpan.textContent = `🎯 ${pagePart}${titlePart}${textPart}`;
    labelSpan.style.overflow = "hidden";
    labelSpan.style.textOverflow = "ellipsis";

    const closeBtn = document.createElement("button");
    closeBtn.textContent = "×";
    Object.assign(closeBtn.style, {
      background: "transparent",
      border: "none",
      color: "#f8fafc",
      fontSize: "15px",
      cursor: "pointer",
      padding: "0 2px",
      lineHeight: "1"
    });
    closeBtn.addEventListener("click", removeSpotlight);

    badge.appendChild(labelSpan);
    badge.appendChild(closeBtn);
    box.appendChild(badge);
    host.appendChild(box);

    clearTimeout(window.__docformatSpotlightTimer);
    window.__docformatSpotlightTimer = setTimeout(removeSpotlight, 12000);
  }

  function findDomLineMatch(cleanText) {
    if (!cleanText || cleanText.length < 4) return null;
    const needle = cleanText.slice(0, 32).toLowerCase();
    const lines = document.querySelectorAll(".kix-lineview-content, .kix-wordhtmlgenerator-word-node, [aria-label]");
    for (const el of lines) {
      const txt = (el.textContent || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (txt && txt.includes(needle)) {
        return el;
      }
    }
    return null;
  }

  function scrollGoogleDocsToLocation({ scrollRatio, pageHint, yRatioInPage }) {
    const scroller =
      document.querySelector(".kix-appview-editor") ||
      document.querySelector(".docs-editor-container") ||
      document.scrollingElement;
    if (!scroller) return { scrolled: false, pageEl: null, scroller: null };

    const pages = document.querySelectorAll(".kix-page-paginated");
    if (pageHint && pages.length >= pageHint && pageHint >= 1) {
      const pageEl = pages[pageHint - 1];
      const yInPage = typeof yRatioInPage === "number" && Number.isFinite(yRatioInPage) ? yRatioInPage : 0.2;
      const pageRect = pageEl.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const pageTopInScroller = scroller.scrollTop + (pageRect.top - scrollerRect.top);
      const targetTop = Math.max(0, Math.round(pageTopInScroller + yInPage * pageEl.offsetHeight - scroller.clientHeight * 0.28));
      scroller.scrollTo({ top: targetTop, behavior: "smooth" });
      return { scrolled: true, pageEl, scroller };
    }

    if (typeof scrollRatio === "number" && Number.isFinite(scrollRatio)) {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll > 50) {
        const targetTop = Math.max(0, Math.round(scrollRatio * maxScroll - scroller.clientHeight * 0.25));
        scroller.scrollTo({ top: targetTop, behavior: "smooth" });
        return { scrolled: true, pageEl: null, scroller };
      }
    }
    return { scrolled: false, pageEl: null, scroller };
  }

  async function jumpToTextInGoogleDocs(rawSnippet, options = {}) {
    const { scrollRatio = null, pageHint = null, yRatioInPage = null, errorTitle = "" } = options;
    const clean = (rawSnippet || "")
      .replace(/^\[Ảnh\]\s*/i, "")
      .replace(/^\[Hình ảnh sau:\s*"/i, "")
      .replace(/"…\]$/i, "")
      .replace(/…$/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 50);

    // 1. If DOM line exists (e.g. Accessibility mode), scroll straight to exact line & highlight it
    const domMatch = findDomLineMatch(clean);
    if (domMatch) {
      domMatch.scrollIntoView({ behavior: "smooth", block: "center" });
      const prevBg = domMatch.style.backgroundColor;
      domMatch.style.backgroundColor = "rgba(250, 204, 21, 0.55)";
      setTimeout(() => { domMatch.style.backgroundColor = prevBg; }, 8000);
    }

    // 2. Scroll Google Docs editor to exact page + Y position and draw spotlight overlay
    const loc = scrollGoogleDocsToLocation({ scrollRatio, pageHint, yRatioInPage });
    showSpotlightOverlay({
      pageEl: loc.pageEl,
      scroller: loc.scroller,
      yRatioInPage,
      scrollRatio,
      cleanText: clean,
      errorTitle,
      pageHint
    });

    if (clean && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(clean).catch(() => {});
    }

    // 3. Also drive Google Docs Find dialog if already open or if menu opens cleanly
    let findInput = findVisibleInput();
    if (!findInput && clean) {
      const editMenu = document.getElementById("docs-edit-menu");
      if (editMenu) {
        editMenu.focus();
        simulateClick(editMenu);
        await new Promise((r) => setTimeout(r, 160));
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
        await new Promise((r) => setTimeout(r, 220));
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
      showToast(`Đã tìm & tô sáng: "${clean.slice(0, 40)}"`);
      return { jumped: true, scrolled: loc.scrolled };
    }

    if (loc.scrolled) {
      showToast(
        clean
          ? `Đã cuộn & đánh dấu vị trí (nhấn Ctrl+F → Ctrl+V để tô chữ "${clean.slice(0, 28)}...")`
          : `Đã cuộn & đánh dấu vị trí hình ảnh.`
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
        const res = await jumpToTextInGoogleDocs(msg.snippet, {
          scrollRatio: msg.scrollRatio ?? null,
          pageHint: msg.pageHint ?? null,
          yRatioInPage: msg.yRatioInPage ?? null,
          errorTitle: msg.errorTitle || ""
        });
        sendResponse({ ok: true, ...res });
        return;
      }
    })().catch((err) => {
      sendResponse({ ok: false, error: err?.message || String(err) });
    });

    return true;
  });
})();
