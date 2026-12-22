// Copies the built installers to releases/v<version>/ with SHA-256 checksums.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const toml = readFileSync(join(root, "src-tauri", "Tauri.toml"), "utf8");
const version = toml.match(/^version = "(.+)"/m)[1];
const target = process.env.CARGO_TARGET_DIR ?? join(root, "src-tauri", "target");
const out = join(root, "releases", `v${version}`);
mkdirSync(out, { recursive: true });

const mac = process.platform === "darwin";
const bundle = join(target, mac ? "universal-apple-darwin" : "", "release", "bundle");
const files = mac
  ? [[join(bundle, "dmg", `Float Notes_${version}_universal.dmg`), `FloatNotes_v${version}.dmg`]]
  : [
      [join(bundle, "nsis", `Float Notes_${version}_x64-setup.exe`), `FloatNotes_v${version}_Setup.exe`],
      [join(bundle, "msi", `Float Notes_${version}_x64_en-US.msi`), `FloatNotes_v${version}.msi`],
    ];
const sums = files.map(([from, name]) => {
  copyFileSync(from, join(out, name));
  console.log(`releases/v${version}/${name}`);
  return `${createHash("sha256").update(readFileSync(from)).digest("hex")}  ${name}`;
});
writeFileSync(join(out, mac ? "SHA256SUMS-macos.txt" : "SHA256SUMS.txt"), sums.join("\n") + "\n");
