// Loaded in <head> so the saved theme (including a custom one) paints before anything else.
try {
  // Keep in sync with THEMES / LEGACY_THEME in app.js.
  const keep = ["sky", "retro", "coffee", "moss", "sea"];
  const legacy = { clean: "sky", glass: "sky", excel: "sky", paper: "coffee", planned: "moss", ink: "sky", "metro-light": "sky",
    night: "sea", "metro-dark": "sea", "glass-dark": "sea", lavender: "coffee", sand: "coffee", chai: "coffee", rose: "retro", mint: "sky" };
  const fix = (k) => (keep.includes(k) ? k : legacy[k] || "sky");
  const de = document.documentElement, t = localStorage.getItem("theme") || "sky";
  const custom = t === "custom" ? JSON.parse(localStorage.getItem("themeVars") || "null") : null;
  de.dataset.theme = custom ? fix(custom.base) : fix(t);
  if (custom) for (const k in custom.vars) de.style.setProperty(k, custom.vars[k]);
} catch (e) { /* storage blocked */ }
// Screen transition style: fade (default), slide or none. Reduced-motion users get none unless they chose otherwise.
try {
  const m = localStorage.getItem("motion");
  document.documentElement.dataset.motion = m || (matchMedia("(prefers-reduced-motion: reduce)").matches ? "none" : "fade");
} catch (e) { document.documentElement.dataset.motion = "fade"; }
