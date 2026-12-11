import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const rules = read("../src/lib/dv-rules.ts");
const sheet = read("../src/components/BottomSheets.tsx");
const i18n = read("../src/lib/i18n.ts");
const restore = read("../scripts/restore-source.mjs");

test("court radar distinguishes the four DV-2027 proceedings and fiscal deadline", () => {
  assert.match(rules, /3:26-cv-04738-JO-VET/);
  assert.match(rules, /3:26-cv-06835-RSH-JAC/);
  assert.match(rules, /2:26-cv-12783-AB-E/);
  assert.match(rules, /1:26-cv-00858-JAV/);
  assert.match(rules, /10:00 PT \/ 21:00 МСК/);
  assert.match(rules, /status: 'new-lawsuit'/);
  assert.match(rules, /status: 'hearing'/);
  assert.match(rules, /status: 'hearing-completed'/);
  assert.match(rules, /status: 'deadline'/);
});

test("the knowledge base separates filings, court orders, public-charge pause and Proclamation 10998", () => {
  assert.match(rules, /Notice of Voluntary Dismissal/);
  assert.match(rules, /No order reopening registration/);
  assert.match(rules, /75-country blanket immigrant-visa issuance pause/);
  assert.match(rules, /Proclamation 10998/);
  assert.match(rules, /39 countries/);
  assert.match(rules, /ECF 147/);
  assert.match(rules, /September 30, 2027/);
});

test("court radar renders correct badges, docket source links and current date in both languages", () => {
  assert.match(sheet, /isHearingComplete = ev\.status === 'hearing-completed'/);
  assert.match(sheet, /Hearing completed/);
  assert.match(sheet, /Слушание завершено/);
  assert.match(sheet, /ev\.sourceUrl/);
  assert.match(sheet, /noopener noreferrer/);
  assert.match(i18n, /Судебный радар DV-2027 \(11 дек 2026\)/);
  assert.match(i18n, /DV-2027 US Court Radar \(Dec 11, 2026\)/);
});

test("restore script applies the legal radar patch after the existing viral patch", () => {
  assert.match(restore, /court-radar-override-\\d\{2,3\}\\\.b64/);
  assert.match(restore, /Apply the court radar and legal knowledge patch/);
  assert.match(restore, /court-radar-followup-/);
});


test("court radar cards expand to show descriptions and source links", () => {
  assert.match(sheet, /aria-expanded={isExpanded}/);
  assert.match(sheet, /aria-controls={panelId}/);
  assert.match(sheet, /setExpandedCourtEvent\(isExpanded \? null : eventId\)/);
  assert.match(sheet, /id={panelId}/);
});

test("December 10 update includes the latest Red Eagle, Kuznetsova, and CLINIC filings", () => {
  assert.match(rules, /December 10, 2026/);
  assert.match(rules, /February 4, 2027 at 9:30 a\.m\. Pacific/);
  assert.match(rules, /March 19, 2027/);
  assert.match(rules, /December 21, 2026/);
  assert.match(rules, /December 10 at 12:00 p\.m\. PT/);
});

test("Ivannikov Dec 11 hearing is marked completed with Curtis Morrison's post-hearing update", () => {
  const caseIndex = rules.indexOf("2:26-cv-12783-AB-E");
  assert.notEqual(caseIndex, -1);
  const eventContext = rules.slice(Math.max(0, caseIndex - 1800), caseIndex + 1800);
  assert.match(eventContext, /status:\\s*['"]hearing-completed['"]/);
  assert.match(eventContext, /Curtis Morrison/);
  assert.match(eventContext, /несколько недель/);
  assert.match(eventContext, /registration remains closed|регистрация DV-2027 остаётся закрытой/);
});
