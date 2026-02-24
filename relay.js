chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (
    message.type === "TELEMETRY_REQUEST" ||
    message.type === "SHOW_PREVIEW" ||
    message.type === "REPORT_STATUS" ||
    message.type === "START_LOADING" ||
    message.type === "TELEMETRY_SUCCESS" ||
    message.type === "TELEMETRY_ERROR"
  ) {
    window.postMessage(message, "*");
  }
});

window.addEventListener("message", (event) => {
  if (
    event.source !== window ||
    !event.origin ||
    event.origin !== window.location.origin
  ) {
    return;
  }

  if (event.data && event.data.type === "TELEMETRY_DATA_EVENT") {
    chrome.runtime.sendMessage({
      type: "TELEMETRY_PAYLOAD",
      payload: event.data.payload,
    });
  } else if (event.data && event.data.type === "CONFIRM_REPORT") {
    chrome.runtime.sendMessage({ type: "CONFIRM_REPORT" });
  }
});
