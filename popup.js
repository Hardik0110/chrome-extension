document.getElementById("snipBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "START_SNIP" });
  window.close();
});

document.getElementById("fullBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "START_FULL_CAPTURE" });
  window.close();
});
