// Erzeugt dist/sw.js mit der Liste aller Dateien dieses Builds.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const dist = path.resolve(process.argv[2] ?? "dist");
const skip = new Set(["sw.js", "metadata.json"]);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = walk(dist)
  .map((f) => "/" + path.relative(dist, f).split(path.sep).join("/"))
  .filter((f) => !skip.has(f.slice(1)))
  .sort();
const hash = createHash("sha256");
for (const f of files) hash.update(f).update(readFileSync(path.join(dist, f)));
const version = hash.digest("hex").slice(0, 12);

const template = readFileSync(new URL("./sw-template.js", import.meta.url), "utf8");
writeFileSync(
  path.join(dist, "sw.js"),
  template.replace("__VERSION__", version).replace("__FILES__", JSON.stringify(files, null, 2)),
);
console.log(`sw.js: Version ${version}, ${files.length} Dateien`);
