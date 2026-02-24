(function () {
  if (window.__selection_active) return;
  window.__selection_active = true;

  let overlay = null;
  let startX, startY;
  let marquee = null;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "START_SELECTION") {
      startSelection();
    }
  });

  function startSelection() {
    if (overlay) return;

    overlay = document.createElement("div");
    Object.assign(overlay.style, {
      position: "fixed",
      top: 0,
      left: 0,
      width: "100vw",
      height: "100vh",
      background: "rgba(0,0,0,0.3)",
      cursor: "crosshair",
      zIndex: "2147483647",
      pointerEvents: "auto",
    });

    document.body.appendChild(overlay);

    const onMouseDown = (e) => {
      startX = e.clientX;
      startY = e.clientY;

      marquee = document.createElement("div");
      Object.assign(marquee.style, {
        position: "fixed",
        border: "2px dashed #fff",
        background: "rgba(255,255,255,0.1)",
        zIndex: "2147483647",
        pointerEvents: "none",
        boxShadow: "0 0 0 9999px rgba(0,0,0,0.3)",
      });
      document.body.appendChild(marquee);

      const onMouseMove = (ev) => {
        const x = Math.min(ev.clientX, startX);
        const y = Math.min(ev.clientY, startY);
        const w = Math.abs(ev.clientX - startX);
        const h = Math.abs(ev.clientY - startY);

        marquee.style.left = x + "px";
        marquee.style.top = y + "px";
        marquee.style.width = w + "px";
        marquee.style.height = h + "px";
      };

      const onMouseUp = (ev) => {
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);

        const rect = marquee.getBoundingClientRect();

        // Cleanup
        marquee.remove();
        overlay.remove();
        overlay = null;

        if (rect.width > 10 && rect.height > 10) {
          chrome.runtime.sendMessage({
            type: "SELECTION_COMPLETE",
            area: {
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height,
              devicePixelRatio: window.devicePixelRatio,
            },
          });
        }
      };

      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    };

    overlay.addEventListener("mousedown", onMouseDown);
  }
})();
