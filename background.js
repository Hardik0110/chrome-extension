// Persistent state helpers
const store = {
  get: async (key) => (await chrome.storage.local.get(key))[key],
  set: async (obj) => await chrome.storage.local.set(obj),
  clear: async () => await chrome.storage.local.clear(),
};

// Check and inject scripts if context is lost
async function inject(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tabId },
      files: ["relay.js", "selection.js"],
    });
    // Telemetry needs to be in MAIN world
    await chrome.scripting.executeScript({
      target: { tabId: tabId },
      files: ["telemetry.js"],
      world: "MAIN",
    });
    console.log("Injected scripts into " + tabId);
    return true;
  } catch (e) {
    console.error("Injection failed:", e);
    return false;
  }
}

async function msg(tabId, data) {
  if (!tabId) return { err: "void" };
  try {
    return await chrome.tabs.sendMessage(tabId, data);
  } catch (e) {
    if (e.message.includes("Extension context invalidated")) {
      console.log("Context lost, re-injecting...");
      if (await inject(tabId)) {
        return await chrome.tabs.sendMessage(tabId, data);
      }
    }
    return { err: "fail" };
  }
}

chrome.runtime.onMessage.addListener(async (m, sender) => {
  console.log("-> " + m.type);

  if (m.type === "START_SNIP") {
    await store.set({ mode: "snip" });
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab) {
      msg(tab.id, { type: "START_LOADING" });
      msg(tab.id, { type: "START_SELECTION" });
    }
  } else if (m.type === "START_FULL_CAPTURE") {
    await store.set({ mode: "full", sel: null });
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab) {
      msg(tab.id, { type: "START_LOADING" });
      msg(tab.id, { type: "TELEMETRY_REQUEST" });
    }
  } else if (m.type === "SELECTION_COMPLETE") {
    await store.set({ sel: m.area });
    msg(sender.tab.id, { type: "TELEMETRY_REQUEST" });
  } else if (m.type === "TELEMETRY_PAYLOAD") {
    await store.set({
      payload: m.payload,
      activeTabId: sender.tab.id,
      activeTabUrl: sender.tab.url,
      winId: sender.tab.windowId,
    });
    onTrace();
  } else if (m.type === "CONFIRM_REPORT") {
    execReport();
  } else if (m.type === "DESKTOP_FRAME_CAPTURED") {
    const tabId = await store.get("activeTabId");
    if (m.error) {
      if (tabId)
        msg(tabId, { type: "REPORT_STATUS", status: "ERROR", error: m.error });
      return;
    }
    await store.set({ imgData: m.dataUrl });
    if (tabId) msg(tabId, { type: "SHOW_PREVIEW", dataUrl: m.dataUrl });
  }
});

async function bootOffscreen() {
  const ctx = await chrome.runtime.getContexts({});
  if (!ctx.find((c) => c.contextType === "OFFSCREEN_DOCUMENT")) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["DISPLAY_MEDIA", "USER_MEDIA"],
      justification: "recorder",
    });
  }
}

async function onTrace() {
  try {
    await bootOffscreen();
    const mode = await store.get("mode");
    if (mode === "snip") {
      const winId = await store.get("winId");
      const snap = await chrome.tabs.captureVisibleTab(winId, {
        format: "jpeg",
        quality: 90,
      });
      const sel = await store.get("sel");
      chrome.runtime.sendMessage({
        type: "PROCESS_STATIC_IMAGE",
        area: sel,
        dataUrl: snap,
      });
    } else {
      setTimeout(
        () => chrome.runtime.sendMessage({ type: "START_OFFSCREEN_CAPTURE" }),
        500,
      );
    }
  } catch (e) {
    const tabId = await store.get("activeTabId");
    if (tabId)
      msg(tabId, { type: "REPORT_STATUS", status: "ERROR", error: e.message });
  }
}

async function execReport() {
  const tabId = await store.get("activeTabId");
  if (!tabId) return;

  msg(tabId, { type: "REPORT_STATUS", status: "PROCESSING" });

  const auth = () =>
    new Promise((res, rej) => {
      chrome.identity.getAuthToken({ interactive: true }, (t) => {
        if (chrome.runtime.lastError) rej(chrome.runtime.lastError);
        else if (!t) rej("no_token");
        else res(t);
      });
    });

  try {
    const [token, img, raw, tabUrl] = await Promise.all([
      auth(),
      store.get("imgData"),
      store.get("payload"),
      store.get("activeTabUrl"),
    ]);

    const html = buildHtml(tabUrl, JSON.parse(raw), img);
    const docId = await save(
      token,
      {
        name: `Trace_${Date.now()}`,
        mimeType: "application/vnd.google-apps.document",
      },
      new Blob([html], { type: "text/html" }),
    );

    if (docId) {
      const link = `https://docs.google.com/document/d/${docId}/edit`;
      const sheetId = await findSheet(token);
      let sheetUrl = null;
      if (sheetId) {
        sheetUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
        await addRow(token, sheetId, [
          new Date().toLocaleString(),
          tabUrl,
          link,
        ]);
      }
      msg(tabId, {
        type: "REPORT_STATUS",
        status: "COMPLETE",
        sheetUrl: sheetUrl,
      });
      await store.clear(); // Reset for next run
    }
  } catch (e) {
    msg(tabId, { type: "REPORT_STATUS", status: "ERROR", error: e.message });
  }
}

async function findSheet(t) {
  const q = encodeURIComponent(
    "name='Diagnostic Telemetry Index' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
  );
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}`, {
    headers: { Authorization: `Bearer ${t}` },
  });
  const d = await r.json();
  if (d.files?.length) return d.files[0].id;

  const c = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${t}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      properties: { title: "Diagnostic Telemetry Index" },
    }),
  });
  const res = await c.json();
  await addRow(t, res.spreadsheetId, ["Time", "URL", "Report"]);
  return res.spreadsheetId;
}

async function addRow(t, id, vals) {
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/Sheet1!A1:append?valueInputOption=USER_ENTERED`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${t}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ values: [vals] }),
    },
  );
}

async function save(t, meta, blob) {
  const b = "---gap---";
  const body = [
    `--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: text/html\r\n\r\n`,
    blob,
    `\r\n--${b}--`,
  ];
  const r = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${t}` },
      body: new Blob(body, { type: `multipart/related; boundary=${b}` }),
    },
  );
  return (await r.json()).id;
}

function buildHtml(u, d, img) {
  const logs = (d.consoleLogs || [])
    .map((l) => {
      let style =
        "padding:4px 8px;font-family:monospace;font-size:11px;display:flex;gap:10px;";
      if (l.level === "ERROR") style += "background:#fff0f0;color:red;";
      return `<div style="${style}"><span>[${l.timestamp}]</span><b>${l.level}</b><span>${l.message.replace(/</g, "&lt;")}</span></div>`;
    })
    .join("");

  const net = (d.networkRequests || [])
    .map((r) => {
      const c = r.status < 300 ? "green" : "red";
      const payloadHtml = r.payload
        ? `<pre style="background:#f9f9f9; padding:5px; border:1px solid #eee; white-space:pre-wrap; font-size:9px; margin:0;">${String(r.payload).replace(/</g, "&lt;")}</pre>`
        : "-";
      const responseHtml = r.response
        ? `<pre style="background:#f9f9f9; padding:5px; border:1px solid #eee; white-space:pre-wrap; font-size:9px; margin:0;">${String(r.response).replace(/</g, "&lt;")}</pre>`
        : "-";

      return `<tr style="border-bottom:1px solid #efefef;">
                <td style="vertical-align:top; padding:8px 2px; color:${c}">${r.status}</td>
                <td style="vertical-align:top; padding:8px 2px;">${r.method}</td>
                <td style="vertical-align:top; padding:8px 2px; word-break:break-all; font-weight:bold; width:15%;">${r.url}</td>
                <td style="vertical-align:top; padding:8px 2px; width:35%;">${payloadHtml}</td>
                <td style="vertical-align:top; padding:8px 2px; width:35%;">${responseHtml}</td>
                <td style="vertical-align:top; padding:8px 2px; text-align:right">${r.duration || 0}ms</td>
              </tr>`;
    })
    .join("");

  return `<html><body style="font-family:sans-serif;padding:25px;font-size:14px;">
    <h2>Diagnostic Trace</h2>
    <p><b>URL:</b> ${u}<br><b>Time:</b> ${new Date().toLocaleString()}</p>
    <div style="border:1px solid #ddd;padding:10px;margin:15px 0;"><img src="${img}" style="max-width:100%"></div>
    <h3>Network</h3>
    <table style="width:100%;font-size:11px;border-collapse:collapse;text-align:left;">
      <tr style="background:#eee;">
        <th style="padding:8px 2px;">Status</th>
        <th style="padding:8px 2px;">Type</th>
        <th style="padding:8px 2px;">URL</th>
        <th style="padding:8px 2px;">Payload</th>
        <th style="padding:8px 2px;">Response</th>
        <th style="padding:8px 2px; text-align:right;">Time</th>
      </tr>
      ${net}
    </table>
    <h3>Console</h3>
    <div style="border:1px solid #eee;margin-top:10px;">${logs}</div>
  </body></html>`;
}
