// Erzeugt die App-Icons aus scripts/icon.svg (einmalig bzw. nach Änderungen am Icon).
import { readFileSync } from "node:fs";
import sharp from "sharp";

const svg = readFileSync(new URL("./icon.svg", import.meta.url));
const out = new URL("../public/", import.meta.url).pathname;
const sizes = [
  ["icons/icon-192.png", 192],
  ["icons/icon-512.png", 512],
  ["icons/maskable-512.png", 512],
  ["icons/apple-touch-icon.png", 180],
  ["favicon.png", 64],
];
for (const [file, size] of sizes) {
  await sharp(svg, { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toFile(out + file);
  console.log(file, size);
}
