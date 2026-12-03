import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const page = read('app/tools/page.js');
const css = read('app/tools/tools-page.css');
const passport = read('app/components/PassportReadinessChecker.js');

assert.match(page, /Инструменты и проверки для подготовки к DV/);
assert.match(page, /ПРОВЕРКИ И ПОДГОТОВКА/);
assert.match(page, /ПОМОЩЬ И ОБНОВЛЕНИЯ/);
assert.match(page, /title: 'Допуск к лотерее'/);
assert.match(page, /title: 'Проверка фото'/);
assert.doesNotMatch(page, /Photo Checker/);
assert.match(page, /AI-анализ лица, позы, фона и подготовка JPEG 600×600/);
assert.match(page, /description: 'Проверка загранпаспорта и ключевых данных'/);
assert.match(page, /title: 'AI-помощник'/);
assert.match(page, /title: 'Новости программы'/);
assert.match(page, /Icon name="chevron-right" size=\{14\}/);
assert.doesNotMatch(page, /Icon name="arrow"|→/);
assert.match(page, /user_eligibility_checks/);
assert.match(page, /getPassportReadinessSnapshot/);
assert.match(page, /photo: null/);
assert.match(passport, /export function getPassportReadinessSnapshot/);
assert.match(passport, /dv-passport-readiness-v1:/);
assert.match(css, /tools-service-item \+ \\.tools-service-item::before[\\s\\S]*?left: 68px/);
assert.match(css, /width: 40px;[\\s\\S]*?height: 40px;[\\s\\S]*?border-radius: 11px/);
assert.match(css, /tools-service-status--success/);
assert.match(css, /tools-service-status--warning/);
assert.match(css, /tools-service-status--danger/);
assert.match(css, /tools-service-chevron[\\s\\S]*?width: 14px/);
assert.match(css, /rgba\\(235,235,245,\\.3\\)/);
assert.match(css, /#C7C7CC/);
assert.match(css, /tools-service-note[\\s\\S]*?text-align: left/);

console.log('Services page information architecture, saved statuses and native list styling checks passed.');
