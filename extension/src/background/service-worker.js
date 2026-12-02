/**
 * Background Service Worker (MV3 — Chrome, Edge, Brave, Opera, Vivaldi)
 */

const DOC_URL_REGEX = /https:\/\/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/;

if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

chrome.action.onClicked.addListener(async (tab) => {
  // Fallback for browsers where setPanelBehavior isn't supported
  if (chrome.sidePanel?.open && tab?.id) {
    try {
      await chrome.sidePanel.open({ tabId: tab.id });
      return;
    } catch {
      // Fallback below
    }
  }
  await chrome.windows.create({
    url: chrome.runtime.getURL("src/ui/sidepanel.html"),
    type: "popup",
    width: 460,
    height: 780
  });
});

function parseDocIdFromUrl(url) {
  const m = (url || "").match(DOC_URL_REGEX);
  return m ? m[1] : null;
}

async function getActiveDocTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab) return null;
  const docId = parseDocIdFromUrl(tab.url);
  return {
    tabId: tab.id,
    url: tab.url,
    title: tab.title?.replace(/\s*-\s*Google Docs$/i, "") || "Google Document",
    docId,
    isGoogleDoc: Boolean(docId)
  };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(""));
}

function sendTabMessageSafe(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (resp) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(resp);
    });
  });
}

async function ensureContentScript(tabId) {
  try {
    const res = await sendTabMessageSafe(tabId, { type: "PING_BRIDGE" });
    if (res?.ok) return true;
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["src/content/gdocs-bridge.js"]
    });
  }
  return true;
}

async function fetchGDocsDocxViaServiceWorker(docId) {
  const url = `https://docs.google.com/document/d/${encodeURIComponent(docId)}/export?format=docx`;
  const resp = await fetch(url, { credentials: "include" });
  if (!resp.ok) {
    throw new Error(
      `Không xuất được DOCX từ Google Docs (HTTP ${resp.status}). Hãy đảm bảo bạn đã đăng nhập Google và có quyền xem tài liệu.`
    );
  }
  const contentType = resp.headers.get("content-type") || "";
  if (contentType.includes("text/html")) {
    throw new Error(
      "Google Docs trả về trang đăng nhập/HTML thay vì DOCX. Hãy kiểm tra bạn đã đăng nhập đúng tài khoản Google có quyền xem tài liệu này chưa."
    );
  }
  const buf = await resp.arrayBuffer();
  return { base64: arrayBufferToBase64(buf) };
}

async function authenticateWithGoogleOAuth(clientId) {
  if (!clientId) {
    throw new Error("Vui lòng nhập Google OAuth Client ID trong tab Kết nối.");
  }
  const redirectUri = chrome.identity.getRedirectURL();
  const scopes = encodeURIComponent("https://www.googleapis.com/auth/documents");
  const authUrl =
    `https://accounts.google.com/o/oauth2/v2/auth` +
    `?client_id=${encodeURIComponent(clientId)}` +
    `&response_type=token` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${scopes}` +
    `&prompt=consent`;

  const redirected = await chrome.identity.launchWebAuthFlow({
    url: authUrl,
    interactive: true
  });

  const hash = redirected.split("#")[1] || "";
  const params = new URLSearchParams(hash);
  const accessToken = params.get("access_token");
  const expiresIn = Number(params.get("expires_in") || 3600);
  if (!accessToken) {
    throw new Error("Không nhận được access_token từ Google OAuth.");
  }
  const tokenData = {
    accessToken,
    expiresAt: Date.now() + expiresIn * 1000
  };
  await chrome.storage.local.set({ gdocsOAuthToken: tokenData });
  return tokenData;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case "GET_ACTIVE_GDOCS_TAB": {
        const info = await getActiveDocTab();
        sendResponse({ ok: true, data: info });
        break;
      }

      case "FETCH_GDOCS_DOCX": {
        const info = await getActiveDocTab();
        if (!info?.isGoogleDoc) {
          throw new Error("Tab hiện tại không phải tài liệu Google Docs (docs.google.com/document/d/...).");
        }
        const res = await fetchGDocsDocxViaServiceWorker(info.docId);
        sendResponse({ ok: true, docId: info.docId, title: info.title, base64: res.base64 });
        break;
      }

      case "GET_GDOCS_SELECTION": {
        const info = await getActiveDocTab();
        if (!info?.isGoogleDoc) {
          throw new Error("Hãy mở tab Google Docs trước khi quét khối.");
        }
        await ensureContentScript(info.tabId);
        const sel = await sendTabMessageSafe(info.tabId, { type: "CAPTURE_SELECTION" });
        sendResponse({ ok: true, text: sel?.text || "" });
        break;
      }

      case "LOCATE_IN_GDOCS": {
        const info = await getActiveDocTab();
        if (!info?.isGoogleDoc) {
          throw new Error("Không tìm thấy tab Google Docs đang mở.");
        }
        await ensureContentScript(info.tabId);
        const res = await sendTabMessageSafe(info.tabId, {
          type: "LOCATE_SNIPPET",
          snippet: message.snippet,
          scrollRatio: message.scrollRatio ?? null,
          pageHint: message.pageHint ?? null,
          yRatioInPage: message.yRatioInPage ?? null,
          errorTitle: message.errorTitle || ""
        });
        sendResponse({
          ok: true,
          jumped: Boolean(res?.jumped),
          scrolled: Boolean(res?.scrolled)
        });
        break;
      }

      case "GET_OAUTH_REDIRECT_URI": {
        sendResponse({ ok: true, redirectUri: chrome.identity.getRedirectURL() });
        break;
      }

      case "OAUTH_AUTHENTICATE": {
        const tokenData = await authenticateWithGoogleOAuth(message.clientId);
        sendResponse({ ok: true, tokenData });
        break;
      }

      case "GDOCS_API_GET": {
        const { docId, accessToken } = message;
        const resp = await fetch(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}`, {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        const json = await resp.json();
        if (!resp.ok) {
          throw new Error(json.error?.message || `Google Docs API error ${resp.status}`);
        }
        sendResponse({ ok: true, document: json });
        break;
      }

      case "GDOCS_API_BATCH_UPDATE": {
        const { docId, accessToken, requests } = message;
        const resp = await fetch(
          `https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}:batchUpdate`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ requests })
          }
        );
        const json = await resp.json();
        if (!resp.ok) {
          throw new Error(json.error?.message || `batchUpdate error ${resp.status}`);
        }
        sendResponse({ ok: true, result: json });
        break;
      }

      case "APPS_SCRIPT_BRIDGE_CALL": {
        const { webAppUrl, payload } = message;
        const resp = await fetch(webAppUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(payload)
        });
        const text = await resp.text();
        let data;
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error("Apps Script không trả về JSON hợp lệ. Kiểm tra quyền triển khai Web App (Anyone / Anyone with Google account).");
        }
        if (!data.ok) {
          throw new Error(data.error || "Apps Script báo lỗi khi xử lý tài liệu.");
        }
        sendResponse({ ok: true, data });
        break;
      }

      case "OPEN_RULES_VIEWER": {
        await chrome.tabs.create({
          url: chrome.runtime.getURL("src/ui/rules-viewer.html")
        });
        sendResponse({ ok: true });
        break;
      }

      default:
        sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || String(err) });
  });

  return true;
});
