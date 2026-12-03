/**
 * Purpose: bundle each Manifest V3 TypeScript entry point, then stage a self-contained copy of
 *   the static assets so `dist/` is loadable directly via Edge "Load unpacked".
 * Args: none.
 * Returns: a promise that resolves after all bundles and statics are written, or rejects on error.
 * Examples: `bun run scripts/build.ts`; `make build`.
 */
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const DIST = join(ROOT, "dist");

type Manifest = {
  background: { service_worker: string };
  content_scripts: Array<{ js: string[] }>;
  options_page: string;
  icons: Record<string, string>;
  action?: { default_icon?: Record<string, string> };
};

/**
 * Purpose: strip the leading `dist/` from a source-relative asset path so it resolves from
 *   inside the generated `dist/` directory.
 * Args: `p` — a path as written in the canonical root manifest (e.g. `dist/background.js`).
 * Returns: the dist-local path (e.g. `background.js`); non-prefixed paths are unchanged.
 * Examples: `distLocal("dist/background.js")` → `"background.js"`; `distLocal("options.html")` → `"options.html"`.
 */
function distLocal(p: string): string {
  return p.replace(/^dist\//u, "");
}

/**
 * Purpose: write dist-local copies of the manifest, the two HTML pages and the icons, with all
 *   script paths rewritten to be relative to `dist/`, so selecting `dist/` in "Load unpacked"
 *   works exactly like selecting the parent repository directory.
 * Args: none.
 * Returns: a promise resolving once every static asset has been written.
 * Examples: `await stageStatics()`; invoked by `buildExtension()` after bundling.
 */
async function stageStatics(): Promise<void> {
  const manifest = JSON.parse(await readFile(join(ROOT, "manifest.json"), "utf8")) as Manifest;
  manifest.background.service_worker = distLocal(manifest.background.service_worker);
  for (const script of manifest.content_scripts) {
    script.js = script.js.map(distLocal);
  }
  for (const [size, path] of Object.entries(manifest.icons)) {
    manifest.icons[size] = distLocal(path);
  }
  if (manifest.action?.default_icon) {
    for (const [size, path] of Object.entries(manifest.action.default_icon)) {
      manifest.action.default_icon[size] = distLocal(path);
    }
  }
  await writeFile(join(DIST, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  for (const page of ["options.html", "offscreen.html"]) {
    const html = await readFile(join(ROOT, page), "utf8");
    await writeFile(join(DIST, page), html.replaceAll('src="dist/', 'src="'));
  }
  await cp(join(ROOT, "assets"), join(DIST, "assets"), { recursive: true, force: true });
}

/**
 * Purpose: bundle each Manifest V3 TypeScript entry point into `dist/`, then stage statics.
 * Args: none.
 * Returns: a promise that resolves after Bun has written all bundles, or rejects on a build error.
 * Examples: `bun run scripts/build.ts`; `make build`.
 */
async function buildExtension(): Promise<void> {
  const result = await Bun.build({
    entrypoints: [
      join(ROOT, "src/background.ts"),
      join(ROOT, "src/content.ts"),
      join(ROOT, "src/options.ts"),
      join(ROOT, "src/offscreen.ts"),
    ],
    outdir: DIST,
    target: "browser",
    format: "esm",
    sourcemap: "linked",
    minify: false,
  });

  if (!result.success) {
    throw new Error(`Extension build failed: ${result.logs.map((log) => log.message).join("; ")}`);
  }
  await stageStatics();
}

void buildExtension();
