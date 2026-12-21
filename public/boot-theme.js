/* Starfall theme awareness from the very first paint (Shifat 2026-12-21
   21:11 Dhaka): on dark mode never show a white loader, and vice versa.
   Runs parser-blocking in <head>, before <body> exists, so the canvas is
   already the right Shade-DS Base Surface 1 when the 3D logo loader
   paints. External file because the CSP (script-src 'self') blocks the
   old inline boot script — that dead script was the white-flash bug.
   Mirrors STORAGE_KEYS.themeMode + theme.ts resolveShadeTheme literally;
   keep in sync. */
(function () {
  var mode = "system";
  try {
    var saved = localStorage.getItem("starfall.themeMode");
    if (saved === "light" || saved === "dark" || saved === "system") mode = saved;
  } catch (e) { /* private mode / blocked storage: fall through to system */ }
  var resolved =
    mode === "system"
      ? (window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark")
      : mode;
  var surface = resolved === "light" ? "#FFFFFF" : "#121212";
  var root = document.documentElement;
  root.setAttribute("data-shade-theme", resolved);
  root.style.background = surface;
  root.style.colorScheme = resolved;
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute("content", surface);
})();
