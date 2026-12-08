import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const root = process.cwd();
const payloadDir = resolve(root, ".source-payload");
const compressedArchive = resolve(root, ".source-payload.tar.xz");
const legacyBundle = resolve(root, "source-bundle.tar.gz");
const overridesPatch = resolve(payloadDir, "overrides.patch.xz");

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
  }
}

if (existsSync(legacyBundle)) {
  for (const name of ["app", "src", "supabase"]) rmSync(resolve(root, name), { recursive: true, force: true });
  execFileSync("tar", ["-xzf", legacyBundle, "-C", root], { stdio: "inherit" });
}

// Apply a compact, versioned patch on top of the immutable base payload.
// This keeps unchanged payload chunks identical across feature commits.
if (existsSync(overridesPatch)) {
  const patch = execFileSync("xz", ["-dc", overridesPatch], { encoding: "utf8" });
  execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
    cwd: root,
    input: patch,
    encoding: "utf8",
    stdio: ["pipe", "inherit", "inherit"],
  });
}

// Apply additional feature patches after the baseline production patch.
if (existsSync(payloadDir)) {
  const viralChunks = readdirSync(payloadDir)
    .filter((name) => /^viral-override-\d{2,3}\.b64$/.test(name))
    .sort();
  if (viralChunks.length) {
    const encoded = viralChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

// Apply the court radar and legal knowledge patch after viral functionality.
if (existsSync(payloadDir)) {
  const courtChunks = readdirSync(payloadDir)
    .filter((name) => /^court-radar-override-\d{2,3}\.b64$/.test(name))
    .sort();
  if (courtChunks.length) {
    const encoded = courtChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

// Apply server security and queue hardening after the court-radar patch.
if (existsSync(payloadDir)) {
  const securityChunks = readdirSync(payloadDir)
    .filter((name) => /^security-override-\d{2,3}\.b64$/.test(name))
    .sort();
  if (securityChunks.length) {
    const encoded = securityChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}



// Apply follow-up fixes to existing security functionality after the base security patch.
if (existsSync(payloadDir)) {
  const followupChunks = readdirSync(payloadDir)
    .filter((name) => /^security-followup-\d{2,3}\.b64$/.test(name))
    .sort();
  if (followupChunks.length) {
    const encoded = followupChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

// Apply the P0 product and data-integrity audit patch after all earlier features.
if (existsSync(payloadDir)) {
  const auditChunks = readdirSync(payloadDir)
    .filter((name) => /^dvn-audit-override-\d{2,3}\.b64$/.test(name))
    .sort();
  if (auditChunks.length) {
    const encoded = auditChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

if (existsSync(payloadDir)) rmSync(payloadDir, { recursive: true, force: true });

if (!existsSync(resolve(root, "app/page.tsx")) || !existsSync(resolve(root, "src/App.tsx"))) {
  throw new Error("DV Navigator source restore finished but required App Router files are missing.");
}
