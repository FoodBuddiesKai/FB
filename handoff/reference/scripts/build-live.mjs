import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".ico": "image/x-icon"
};
const rootPages = new Set(["index.html", "handoff.html"]);
const rootStylesAndScripts = new Set([".js", ".mjs", ".css"]);
const temporaryName = /(^|[._-])(tests?|spec|tmp|temp|backup|old)([._-]|$)/i;
const assets = Object.create(null);

async function collect(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((a, b) => a.name < b.name ? -1 : Number(a.name > b.name));
  for (const entry of entries) {
    if (entry.name.startsWith(".") || temporaryName.test(entry.name)) continue;
    const path = join(directory, entry.name);
    const url = prefix + "/" + entry.name;
    if (entry.isDirectory()) {
      if (prefix || entry.name === "assets") await collect(path, url);
      continue;
    }
    if (!entry.isFile()) continue;
    const extension = extname(entry.name).toLowerCase();
    if (!types[extension]) continue;
    if (!prefix && !rootPages.has(entry.name) && !rootStylesAndScripts.has(extension)) continue;

    const bytes = await readFile(path);
    assets[url] = {
      type: types[extension],
      body: bytes.toString("base64"),
      etag: '"' + createHash("sha256").update(bytes).digest("hex") + '"'
    };
  }
}

const manifestBytes = await readFile(join(root, ".openai", "hosting.json"));
const manifest = JSON.parse(manifestBytes);
if (!manifest.project_id || manifest.d1 !== "DB" || manifest.static)
  throw new Error("Worker hosting requires project_id and d1=DB with no static configuration.");
await collect(dist);
if (!assets["/index.html"] || !assets["/handoff.html"])
  throw new Error("Both index.html and handoff.html must exist in dist.");
const handler = await readFile(join(root, "worker", "handler.mjs"), "utf8");
const schedule = await readFile(join(dist, "schedule.js"), "utf8");
const menu = await readFile(join(dist, "menu-data.js"), "utf8");
const wallet = await readFile(join(root, "worker", "wallet.mjs"), "utf8");
const reminders = await readFile(join(root, "worker", "reminders.mjs"), "utf8");
const source = ["const ASSET_MAP = " + JSON.stringify(assets) + ";", schedule, menu, wallet, reminders, handler].join("\n");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const worker = await import(moduleUrl);
if (typeof worker.default?.fetch !== "function") throw new Error("Invalid worker fetch handler.");

const migrationDir = join(root, "drizzle");
const migrations = (await readdir(migrationDir, { withFileTypes: true }))
  .filter(entry => entry.isFile() && /^[a-zA-Z0-9_-]+\.sql$/.test(entry.name))
  .map(entry => entry.name)
  .sort();
if (!migrations.length) throw new Error("Missing schema migration.");
const sql = await Promise.all(migrations.map(name => readFile(join(migrationDir, name))));
const bundledSQL = join(dist, "drizzle");

await Promise.all(["server", ".openai", "drizzle"].map(dir => mkdir(join(dist, dir), { recursive: true })));
for (const entry of await readdir(bundledSQL, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith(".sql") && !migrations.includes(entry.name))
    await rm(join(bundledSQL, entry.name));
}
await Promise.all([
  writeFile(join(dist, "server", "index.js"), source),
  writeFile(join(dist, ".openai", "hosting.json"), manifestBytes),
  ...migrations.map((name, i) => writeFile(join(bundledSQL, name), sql[i]))
]);
console.log(`Bundled ${Object.keys(assets).length} client assets and ${migrations.length} migrations.`);
