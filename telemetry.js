(function () {
  if (window.__trace_active) return;
  window.__trace_active = true;

  const state = { count: 0, urls: new Set(), reqs: [], logs: [] };
  state.urls.add(location.href);

  let ui = null;

  const log = (lv, args) => {
    const raw = args
      .map((a) => {
        if (a instanceof Error) return a.stack;
        return typeof a === "object" ? JSON.stringify(a) : String(a);
      })
      .join(" ");

    state.logs.push({
      level: lv.toUpperCase(),
      message: raw,
      timestamp: new Date().toLocaleTimeString(),
    });
  };

  const drawUI = (src) => {
    if (ui) ui.remove();
    ui = document.createElement("div");
    Object.assign(ui.style, {
      position: "fixed",
      top: "40px",
      right: "40px",
      width: "350px",
      background: "#fff",
      borderRadius: "12px",
      boxShadow: "0 10px 40px rgba(0,0,0,0.2)",
      zIndex: "2147483647",
      padding: "20px",
      fontFamily: "sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "15px",
    });

    const h = document.createElement("b");
    h.innerText = "Trace Capture";
    const img = document.createElement("img");
    img.src = src;
    Object.assign(img.style, {
      width: "100%",
      maxHeight: "200px",
      objectFit: "contain",
      borderRadius: "5px",
      background: "#f8f8f8",
    });

    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.gap = "10px";
    const ok = document.createElement("button");
    ok.innerText = "Generate";
    Object.assign(ok.style, {
      flex: 1,
      padding: "10px",
      background: "#000",
      color: "#fff",
      border: "none",
      borderRadius: "6px",
      cursor: "pointer",
    });
    ok.onclick = () => {
      ui.innerHTML =
        '<div style="padding:20px;text-align:center"><b>Processing...</b><p style="font-size:11px">Uploading to Drive. Please wait.</p></div>';
      window.postMessage({ type: "CONFIRM_REPORT" }, "*");
    };

    const del = document.createElement("button");
    del.innerText = "Discard";
    Object.assign(del.style, {
      padding: "10px",
      background: "#eee",
      border: "none",
      borderRadius: "6px",
      cursor: "pointer",
    });
    del.onclick = () => {
      ui.remove();
      ui = null;
    };

    row.append(ok, del);
    ui.append(h, img, row);
    document.body.appendChild(ui);
  };

  // network hook
  const _fetch = window.fetch;
  window.fetch = async (...a) => {
    const start = Date.now();
    state.count++;
    const url = typeof a[0] === "string" ? a[0] : a[0]?.url || "unknown";
    const method = (a[1] && a[1].method) || "GET";
    const body =
      a[1] && a[1].body
        ? typeof a[1].body === "string"
          ? a[1].body
          : "[Object/Blob]"
        : null;

    state.urls.add(url);
    try {
      const res = await _fetch.apply(this, a);
      const clone = res.clone();
      let resText = "";
      try {
        resText = await clone.text();
      } catch (e) {
        resText = "[Binary/Error]";
      }

      state.reqs.push({
        method,
        url,
        status: res.status,
        duration: Date.now() - start,
        timestamp: new Date().toLocaleTimeString(),
        payload: body,
        response: resText.substring(0, 2000), // Truncate for safety
      });
      return res;
    } catch (e) {
      state.reqs.push({
        method,
        url,
        status: "fail",
        timestamp: new Date().toLocaleTimeString(),
        payload: body,
      });
      throw e;
    }
  };

  const _open = XMLHttpRequest.prototype.open;
  const _send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) {
    this._u = u;
    this._m = m;
    this._t = Date.now();
    return _open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    this._p = body; // Capture payload
    state.count++;
    this.addEventListener("load", () => {
      let resBody = null;
      try {
        // If responseType is anything other than 'text' or '', responseText access throws
        if (!this.responseType || this.responseType === "text") {
          resBody = this.responseText
            ? this.responseText.substring(0, 2000)
            : null;
        } else {
          resBody = "[Binary: " + this.responseType + "]";
        }
      } catch (e) {
        resBody = "[Unreadable Response]";
      }

      state.reqs.push({
        method: this._m,
        url: this._u,
        status: this.status,
        duration: Date.now() - this._t,
        timestamp: new Date().toLocaleTimeString(),
        payload: this._p,
        response: resBody,
      });
    });
    return _send.apply(this, arguments);
  };

  ["log", "warn", "error", "info"].forEach((lv) => {
    const orig = console[lv];
    console[lv] = (...args) => {
      log(lv, args);
      orig.apply(console, args);
    };
  });

  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (d.type === "TELEMETRY_REQUEST") {
      const out = {
        totalApiCalls: state.count,
        endpoints: [...state.urls],
        networkRequests: state.reqs,
        consoleLogs: state.logs,
      };
      window.postMessage(
        { type: "TELEMETRY_DATA_EVENT", payload: JSON.stringify(out) },
        "*",
      );
    } else if (d.type === "START_LOADING") {
      if (ui) ui.remove();
      ui = document.createElement("div");
      Object.assign(ui.style, {
        position: "fixed",
        top: "40px",
        right: "40px",
        width: "300px",
        background: "#fff",
        borderRadius: "12px",
        boxShadow: "0 10px 40px rgba(0,0,0,0.2)",
        zIndex: "2147483647",
        padding: "20px",
        fontFamily: "sans-serif",
        textAlign: "center",
      });
      ui.innerHTML =
        "<b>Initializing...</b><p style='font-size:11px; color:#666;'>Preparing diagnostic capture bridge.</p>";
      document.body.appendChild(ui);
    } else if (d.type === "SHOW_PREVIEW") {
      drawUI(d.dataUrl);
    } else if (d.type === "REPORT_STATUS") {
      if (d.status === "COMPLETE" || d.status === "ERROR") {
        if (ui) {
          let html = `<div style="padding:20px;text-align:center">${d.status === "COMPLETE" ? "<b>Done!</b>" : "Error: " + d.error}</div>`;
          if (d.status === "COMPLETE" && d.sheetUrl) {
            html += `<div style="padding:0 20px 20px; text-align:center;">
                      <a href="${d.sheetUrl}" target="_blank" style="color:#000; font-size:12px; font-weight:600; text-decoration:underline;">Open Master Sheet</a>
                    </div>`;
          }
          ui.innerHTML = html;
          setTimeout(
            () => {
              if (ui) {
                ui.remove();
                ui = null;
              }
            },
            d.status === "COMPLETE" ? 8000 : 4000,
          );
        }
        // Reset local telemetry data for next capture
        state.count = 0;
        state.reqs = [];
        state.logs = [];
        state.urls = new Set([location.href]);
      }
    }
  });
})();
