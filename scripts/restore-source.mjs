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
  console.log("[restore] applying source patch step 1");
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
    console.log("[restore] applying source patch step 2");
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
    console.log("[restore] applying source patch step 3");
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
    console.log("[restore] applying source patch step 4");
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}



// The legacy security-followup payload duplicates changes already folded into security-override.

// Apply the P0 product and data-integrity audit patch after all earlier features.
// This generated test is recreated by the audit patch on every clean restore.
rmSync(resolve(root, "tests/p0-audit-fixes.test.mjs"), { force: true });

if (existsSync(payloadDir)) {
  const auditChunks = readdirSync(payloadDir)
    .filter((name) => /^dvn-audit-override-\d{2,3}\.b64$/.test(name))
    .sort();
  if (auditChunks.length) {
    const encoded = auditChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    console.log("[restore] applying source patch step 5");
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

// Apply the December 2026 court-radar content and expandable-card follow-up.
if (existsSync(payloadDir)) {
  const followupChunks = readdirSync(payloadDir)
    .filter((name) => /^court-radar-followup-\d{2,3}\.b64$/.test(name))
    .sort();
  if (followupChunks.length) {
    const encoded = followupChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    console.log("[restore] applying source patch step 6");
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

// Apply the final CLINIC wording correction after the December 10 radar patch.
if (existsSync(payloadDir)) {
  const fixChunks = readdirSync(payloadDir)
    .filter((name) => /^court-radar-final-fix-\d{2,3}\.b64$/.test(name))
    .sort();
  if (fixChunks.length) {
    const encoded = fixChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    console.log("[restore] applying source patch step 7");
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

// Apply prelaunch hardening after all current source feature patches.
if (existsSync(payloadDir)) {
  const prelaunchChunks = readdirSync(payloadDir)
    .filter((name) => /^prelaunch-fixes-\d{2,3}\.b64$/.test(name))
    .sort();
  if (prelaunchChunks.length) {
    const encoded = prelaunchChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    console.log("[restore] applying source patch step 8");
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

// Apply the Admin Control Center after every existing source feature patch.
if (existsSync(payloadDir)) {
  const adminChunks = readdirSync(payloadDir)
    .filter((name) => /^admin-console-override-\d{2,3}\.b64$/.test(name))
    .sort();
  if (adminChunks.length) {
    const encoded = adminChunks.map((name) => readFileSync(resolve(payloadDir, name), "utf8").trim()).join("");
    const compressed = Buffer.from(encoded, "base64");
    const patch = execFileSync("xz", ["-dc"], { input: compressed });
    console.log("[restore] applying source patch step 9");
    execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
      cwd: root,
      input: patch,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
}

// Apply small recovery-page additions after the main admin source payload.
const adminResetPayload = resolve(payloadDir, "admin-reset-page-001.b64");
if (existsSync(adminResetPayload)) {
  const encoded = readFileSync(adminResetPayload, "utf8").trim();
  const patch = execFileSync("xz", ["-dc"], { input: Buffer.from(encoded, "base64") });
  execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
    cwd: root,
    input: patch,
    stdio: ["pipe", "inherit", "inherit"],
  });
}

// Replace the old bot-setup redirect with the actual admin control center.
// Apply a focused TypeScript compatibility fix after the admin source patch.
const adminTypeFix = resolve(payloadDir, "admin-console-type-fix-001.b64");
if (existsSync(adminTypeFix)) {
  const encoded = readFileSync(adminTypeFix, "utf8").trim();
  const patch = execFileSync("xz", ["-dc"], { input: Buffer.from(encoded, "base64") });
  execFileSync("git", ["apply", "--whitespace=nowarn", "-"], {
    cwd: root,
    input: patch,
    stdio: ["pipe", "inherit", "inherit"],
  });
}

const adminPagePath = resolve(root, "app/admin/page.tsx");
const adminPageSource = [
  "import AdminConsole from './admin-console';",
  "",
  "export const dynamic = 'force-dynamic';",
  "export const metadata = { title: 'DV Navigator · Admin Control Center' };",
  "",
  "export default function AdminPage() {",
  "  return <AdminConsole />;",
  "}",
  "",
].join("\n");
writeFileSync(adminPagePath, adminPageSource, "utf8");

// Apply current payment partner referrals and remove the retired Card.club offer.
// This runs after all source payload patches so older bundled sources cannot reintroduce it.
const feeRoutingPath = resolve(root, "src/lib/fee-routing.ts");
if (existsSync(feeRoutingPath)) {
  let feeRouting = readFileSync(feeRoutingPath, "utf8");
  const affiliateLinks = [
    ["https://wanttopay.net/en/cards/prepaid", "https://telegram.me/WantToPayBot?start=w17851188--MQYFH"],
    ["https://wanttopay.net/en/cards/pricing", "https://telegram.me/WantToPayBot?start=w17851188--MQYFH"],
    ["https://oplatym-card.ru/cards", "https://web.oplatym-card.ru/?ref=76L0691S"],
  ];
  for (const [oldUrl, newUrl] of affiliateLinks) {
    const count = feeRouting.split(oldUrl).length - 1;
    if (count > 1) throw new Error(`Duplicate affiliate URL found: ${oldUrl}`);
    if (count === 1) feeRouting = feeRouting.replace(oldUrl, newUrl);
    else if (!feeRouting.includes(newUrl)) throw new Error(`Expected affiliate URL was not found: ${oldUrl}`);
  }
  const cardClubRows = feeRouting.match(/^\s*offer\('cardclub',[^\r\n]*\r?\n/gm) ?? [];
  if (cardClubRows.length > 1) throw new Error("Duplicate retired Card.club offers found.");
  if (cardClubRows.length === 1) feeRouting = feeRouting.replace(cardClubRows[0], "");
  writeFileSync(feeRoutingPath, feeRouting);
}

const envExamplePath = resolve(root, ".env.example");
if (existsSync(envExamplePath)) {
  const envExample = readFileSync(envExamplePath, "utf8");
  const cleanedEnvExample = envExample
    .split(/\r?\n/)
    .filter((line) => !/^\s*(?:NEXT_PUBLIC_)?AFF_CARDCLUB=/.test(line))
    .join("\n");
  writeFileSync(envExamplePath, cleanedEnvExample.endsWith("\n") ? cleanedEnvExample : cleanedEnvExample + "\n");
}

if (existsSync(payloadDir)) rmSync(payloadDir, { recursive: true, force: true });

if (!existsSync(resolve(root, "app/page.tsx")) || !existsSync(resolve(root, "src/App.tsx"))) {
  throw new Error("DV Navigator source restore finished but required App Router files are missing.");
}
