// Качество 0.8.2: целостность ключей кластера, вердикты фактчека, эвристика редактора.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

const TEST_DB = 'data/test-quality-passes.db';
for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
const { extractClusterKeys, findClusterDefects, findMissingKeys } = await import('../src/tools/cluster.ts');
const { extractClaimUnits, parseClaimVerdicts, applyClaimVerdicts } = await import('../src/factcheck.ts');
const { needsEdit } = await import('../src/editor.ts');
const { cleanSmmArtifacts } = await import('../src/tools/smm.ts');
const { cleanDangling, markCaseRows, markUnsourcedStats, stripInventedUrls, unwrapModelJson } = await import('../src/cleanup.ts');
const { ensureClusterTableSeparator } = await import('../src/tools/cluster.ts');

const TABLE = [
  '| Кластер | Ключи | Интент | Каннибализация-риск | Рекомендуемая страница |',
  '|---|---|---|---|---|',
  '| Выезд | выездной автоэлектрик; Алчевск; + автоэлектрик круглосуточно | транзакционный | низкий | /vyezd/ |',
  '| Диагностика | компьютерная диагностика двигателя; + диагностика автоэлектрики цена | транзакционный | низкий | /diagnostika/ |',
].join('\n');
const DOSSIER = 'Клиент: Чек-Горит\nГеография: Алчевск и пригород до 35 км (Перевальск, Брянка, Стаханов)\nЧастота постов: 3 раза в неделю';

test('кластер: ключи извлекаются из таблицы без маркера +', () => {
  const keys = extractClusterKeys(TABLE);
  assert.ok(keys.includes('компьютерная диагностика двигателя'));
  assert.ok(keys.includes('автоэлектрик круглосуточно'));
});

test('кластер: разрезанное гео и круглосуточно без досье — дефекты', () => {
  const defects = findClusterDefects(TABLE, DOSSIER);
  assert.ok(defects.some((d) => d.includes('разрезанный ключ')), defects.join('; '));
  assert.ok(defects.some((d) => d.includes('круглосуточно')), defects.join('; '));
});

test('кластер: атрибут из досье дефектом не считается', () => {
  const defects = findClusterDefects(TABLE, DOSSIER + '\nРежим: круглосуточно');
  assert.equal(defects.some((d) => d.includes('круглосуточно')), false);
});

test('кластер: разрезанная входная фраза считается потерянной', () => {
  const missing = findMissingKeys('выездной автоэлектрик Алчевск, ремонт генератора', TABLE + '\nремонт генератора');
  assert.deepEqual(missing, ['выездной автоэлектрик Алчевск']);
});

test('фактчек: единицы проверки — строки с цифрами, заголовки пропускаются', () => {
  const units = extractClaimUnits('### Заголовок 5\nВыезд за 30 минут по городу.\nОбычная строка без утверждений.\nЦена диагностики 2500 рублей.');
  assert.equal(units.length, 2);
});

test('фактчек: подтверждённому факту пометка снимается, неподтверждённому ставится одна', () => {
  const text = 'Публикуем 3 раза в неделю [подтвердить у клиента].\nВыезд за 30 минут.';
  const units = extractClaimUnits(text);
  const verdicts = parseClaimVerdicts('[{"i":1,"v":"ok"},{"i":2,"v":"mark"}]', units.length);
  const out = applyClaimVerdicts(text, units, verdicts);
  assert.ok(out.includes('Публикуем 3 раза в неделю.'));
  assert.equal((out.match(/\[подтвердить/g) ?? []).length, 1);
  assert.ok(out.includes('Выезд за 30 минут. [подтвердить у клиента]'));
});

test('фактчек: мусор вместо JSON даёт пустые вердикты', () => {
  assert.deepEqual(parseClaimVerdicts('нет данных', 3), []);
});

test('редактор: штамп требует правки, чистый текст — нет', () => {
  assert.equal(needsEdit('В современном мире это важно для каждого бизнеса и его клиентов.'), true);
  assert.equal(needsEdit('### 1. Цель\nДиагностика генератора на выезде по Алчевску и пригороду.'), false);
});

test('редактор: штамп в списке запрещённых правки не требует', () => {
  assert.equal(needsEdit('Запрещено: «в современном мире», «представьте себе».\nТекст про диагностику генератора и стартера на выезде по Алчевску.'), false);
});

test('фактчек: длины заголовков не занимают лимит утверждений, гарантия в чек-листе проверяется', () => {
  const units = extractClaimUnits('1. Выездной автоэлектрик в Алчевске — диагностика и ремонт (64 знака)\n- Гарантия на работы и её срок');
  assert.equal(units.length, 1);
  assert.ok(units[0].includes('Гарантия'));
});

test('smm: оборванная цена заменяется пометкой, а не висячим тире', () => {
  const out = cleanSmmArtifacts('Выездная диагностика по Алчевску. Стоимость диагностики —.');
  assert.ok(out.includes('Стоимость диагностики — [подтвердить у клиента].'));
  assert.equal(out.includes('—.'), false);
});

test('smm: пустой заголовок «Что подтвердить» без списка удаляется', () => {
  const out = cleanSmmArtifacts('План и посты готовы.\n\n### Что подтвердить у клиента\n');
  assert.equal(out.includes('Что подтвердить'), false);
  assert.ok(out.includes('План и посты готовы.'));
});

test('фактчек: вывод о каннибализации не уходит в утверждения', () => {
  const units = extractClaimUnits('Структура готова: хаб + 4 услуги и 3 гео-страницы. Каннибализация низкая, риск только между главной и диагностикой.');
  assert.equal(units.length, 0);
});

test('чистка: обрывки «—.» и «—:» получают пометку', () => {
  const out = cleanDangling('Порядок этапов —.\nЦифры —.\nНедостающее —: кейсы');
  assert.equal(/—\s*[.:]/.test(out), false);
  assert.equal((out.match(/\[подтвердить у клиента\]/g) ?? []).length, 3);
});

test('чистка: доля без источника помечается, из источника — нет', () => {
  assert.ok(markUnsourcedStats('В половине таких выездов причина в контактах.', 'досье').includes('[подтвердить у клиента]'));
  assert.equal(markUnsourcedStats('В половине таких выездов причина в контактах.', 'в половине таких выездов'), 'В половине таких выездов причина в контактах.');
});

test('чистка: выдуманный URL сводится к сайту из досье, ссылка на статью — к плейсхолдеру', () => {
  assert.equal(stripInventedUrls('Ссылка: https://чекгорит.рф/diagnostika-avto.', 'Сайт: https://чекгорит.рф'), 'Ссылка: https://чекгорит.рф.');
  assert.equal(stripInventedUrls('Читайте статью: https://чекгорит.рф/gorit-chek.', 'Сайт: https://чекгорит.рф'), 'Читайте статью: [ссылка на статью после публикации].');
  assert.equal(stripInventedUrls('Читайте статью: https://чекгорит.рф', 'Сайт: https://чекгорит.рф'), 'Читайте статью: [ссылка на статью после публикации]');
  assert.equal(stripInventedUrls('Сайт: https://чекгорит.рф', 'https://чекгорит.рф'), 'Сайт: https://чекгорит.рф');
});

test('чистка: JSON-обёртка {"text": ...} снимается', () => {
  const inner = '### 1. Цель текста\n' + 'Полное ТЗ копирайтеру со структурой, семантикой, тоном, заголовками и чек-листом фактчека перед публикацией страницы.';
  assert.equal(unwrapModelJson(JSON.stringify({ text: inner })), inner);
  assert.equal(unwrapModelJson('Обычный текст без обёртки'), 'Обычный текст без обёртки');
});

test('чистка: артефакт «:.» убирается', () => {
  assert.equal(cleanDangling('Выезд по Алчевску (Перевальск, Брянка):.'), 'Выезд по Алчевску (Перевальск, Брянка).');
});

test('чистка: строка кейса в таблице плана получает пометку', () => {
  const out = markCaseRows('| Неделя 1, Пт | Telegram | кейсы | Разбор реального выезда | кейс | Сайт |');
  assert.ok(out.includes('[подтвердить: нужен реальный кейс]'));
  assert.equal(markCaseRows('| Неделя 1, Пн | Telegram | советы | Стартер щёлкает | чек-лист | Сайт |').includes('подтвердить'), false);
});

test('кластер: таблице без разделителя добавляется строка ---', () => {
  const out = ensureClusterTableSeparator('Кластер | Ключи | Интент | Каннибализация-риск | Рекомендуемая страница\nВыезд | автоэлектрик | транзакционный | низкий | Главная');
  assert.ok(out.includes('| --- | --- | --- | --- | --- |'));
  assert.ok(out.startsWith('| Кластер |'));
});

test("факт-гард одинаков для всех сотрудников: доля без источника помечается в строке кластера и аудита", () => {
  const cluster = "| ремонт стартеров | 80% случаев | транзакционный |";
  assert.ok(markUnsourcedStats(cluster, "ремонт стартеров алчевск").includes("[подтвердить у клиента]"));
  const audit = "В большинстве выездов причина в контактах.";
  assert.ok(markUnsourcedStats(audit, "Title: автоэлектрик").includes("[подтвердить у клиента]"));
  // число из источника не помечается
  assert.equal(markUnsourcedStats("80% случаев — из досье", "80% случаев"), "80% случаев — из досье");
});
