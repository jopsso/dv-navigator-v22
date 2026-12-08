import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const feeRouting = readFileSync(new URL('../src/lib/fee-routing.ts', import.meta.url), 'utf8');
const envExample = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
const restoreScript = readFileSync(new URL('../scripts/restore-source.mjs', import.meta.url), 'utf8');

test('WantToPay Prepaid and Easy/Smart use the supplied referral link', () => {
  const referral = 'https://telegram.me/WantToPayBot?start=w17851188--MQYFH';
  assert.equal(feeRouting.split(referral).length - 1, 2);
  assert.doesNotMatch(feeRouting, /wanttopay\.net\/en\/cards\/(prepaid|pricing)/);
});

test('Oplatym uses the supplied referral link', () => {
  assert.equal(feeRouting.split('https://web.oplatym-card.ru/?ref=76L0691S').length - 1, 1);
  assert.doesNotMatch(feeRouting, /https:\/\/oplatym-card\.ru\/cards/);
});

test('Card.club is absent from fee recommendations and environment template', () => {
  assert.doesNotMatch(feeRouting, /card\.club|offer\('cardclub'/i);
  assert.doesNotMatch(envExample, /AFF_CARDCLUB/i);
});

test('partner links and Card.club removal survive source restoration', () => {
  assert.match(restoreScript, /telegram\.me\/WantToPayBot\?start=w17851188--MQYFH/);
  assert.match(restoreScript, /web\.oplatym-card\.ru\/\?ref=76L0691S/);
  assert.match(restoreScript, /cardClubRows/);
});
