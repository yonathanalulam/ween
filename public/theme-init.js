// Apply the saved palette before the stylesheet paints, including offline launches.
(() => {
  let theme = "system";
  try {
    theme =
      JSON.parse(localStorage.getItem("ween.preferences") || "{}").theme ||
      "system";
  } catch {
    /* defaults to system */
  }
  if (!["system", "light", "dark", "midnight"].includes(theme))
    theme = "system";
  const palette =
    theme === "system"
      ? matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;
  document.documentElement.dataset.theme = palette;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute(
      "content",
      palette === "midnight"
        ? "#0c0f12"
        : palette === "dark"
          ? "#181f1b"
          : "#edeedf",
    );
})();
