chrome.runtime.onMessage.addListener(async (message, sender, sendResponse) => {
  if (message.type === "PROCESS_STATIC_IMAGE") {
    try {
      const croppedDataUrl = await cropImage(message.dataUrl, message.area);
      chrome.runtime.sendMessage({
        type: "DESKTOP_FRAME_CAPTURED",
        dataUrl: croppedDataUrl,
      });
    } catch (e) {
      console.error("Cropping failed", e);
      chrome.runtime.sendMessage({
        type: "DESKTOP_FRAME_CAPTURED",
        error: "Image processing failed: " + e.message,
      });
    }
  } else if (message.type === "START_OFFSCREEN_CAPTURE") {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      processStream(stream);
    } catch (e) {
      console.error("getDisplayMedia failed", e);
      chrome.runtime.sendMessage({
        type: "DESKTOP_FRAME_CAPTURED",
        error: "Full capture cancelled or failed: " + e.message,
      });
    }
  }
});

function processStream(stream) {
  const video = document.getElementById("videoElement");
  video.srcObject = stream;
  video.onloadedmetadata = () => {
    video.play();
    setTimeout(() => {
      const canvas = document.getElementById("canvasElement");
      const ctx = canvas.getContext("2d");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
      stream.getTracks().forEach((track) => track.stop());
      chrome.runtime.sendMessage({
        type: "DESKTOP_FRAME_CAPTURED",
        dataUrl: dataUrl,
      });
    }, 1000);
  };
}

/**
 * Loads a dataUrl into an image and crops it using selection coordinates
 */
async function cropImage(dataUrl, area) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.getElementById("canvasElement");
      const ctx = canvas.getContext("2d");

      if (area) {
        // High-precision cropping
        const dpr = area.devicePixelRatio || 1;

        // Note: captureVisibleTab results are already scaled by DPR,
        // but our selection coordinates (clientX/Y) are in CSS pixels.
        canvas.width = area.width * dpr;
        canvas.height = area.height * dpr;

        ctx.drawImage(
          img,
          area.x * dpr,
          area.y * dpr,
          area.width * dpr,
          area.height * dpr, // Source
          0,
          0,
          canvas.width,
          canvas.height, // Destination
        );
      } else {
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.drawImage(img, 0, 0);
      }

      resolve(canvas.toDataURL("image/jpeg", 0.9));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}
