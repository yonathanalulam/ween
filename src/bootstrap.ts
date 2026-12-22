import { initializeNative } from "./native";

async function start() {
  await initializeNative();
  await import("./main");
}
void start().catch(() => {
  // Do not mount an empty library over a native preference read failure.
  const root = document.getElementById("root");
  if (root) {
    root.textContent =
      "Your saved library could not be opened. Close Ween and try again. Your files have not been removed.";
    root.style.cssText =
      "padding:60px 24px;color:#eee;background:#181f1b;font:18px system-ui;min-height:100vh";
  }
});
