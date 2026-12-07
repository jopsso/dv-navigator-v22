import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const root = process.cwd();
const payloadDir = resolve(root, ".source-payload");
const compressedArchive = resolve(root, ".source-payload.tar.xz");
const legacyBundle = resolve(root, "source-bundle.tar.gz");

if (existsSync(payloadDir)) {
  const chunks = readdirSync(payloadDir)
    .filter((name) => /^part-\d{2,3}[a-z]?\.b64$/.test(name))
    .sort();
  if (chunks.length) {
    const encoded = chunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const archive = Buffer.from(encoded, "base64");
    if (archive.length < 20_000) throw new Error("Compressed source payload is incomplete.");
    writeFileSync(compressedArchive, archive);
    for (const name of ["app", "src", "supabase"]) rmSync(resolve(root, name), { recursive: true, force: true });
    execFileSync("tar", ["-xJf", compressedArchive, "-C", root], { stdio: "inherit" });
    rmSync(compressedArchive, { force: true });
    rmSync(payloadDir, { recursive: true, force: true });
  }
}

if (existsSync(legacyBundle)) {
  for (const name of ["app", "src", "supabase"]) rmSync(resolve(root, name), { recursive: true, force: true });
  execFileSync("tar", ["-xzf", legacyBundle, "-C", root], { stdio: "inherit" });
}

if (!existsSync(resolve(root, "app/page.tsx")) || !existsSync(resolve(root, "src/App.tsx"))) {
  throw new Error("DV Navigator source restore finished but required App Router files are missing.");
}
