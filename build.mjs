// Production build: bundles and minifies the browser code into static/dist/.
// Only static/dist/ is published in production; the readable source in static/js/ is not.
// Run: npm run build
import { build } from "esbuild";

const common = { bundle: true, minify: true, legalComments: "none", sourcemap: false, target: "es2020", outdir: "static/dist", logLevel: "info" };
// splitting: Sheets (static/js/sheets/) is loaded with import() only when its tab opens, so it ships as its own chunk.
await build({ ...common, entryPoints: ["static/js/app.js", "static/js/login.js", "static/js/calc.js"], format: "esm", splitting: true, chunkNames: "chunks/[name]-[hash]" });
await build({ ...common, entryPoints: ["static/js/theme.js", "static/js/nav.js", "static/js/lightbox.js", "static/js/paycf.js"], format: "iife" });
