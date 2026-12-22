import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  define: { 'import.meta.env.VITE_FIREBASE_API_KEY': '""' },
});
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || (existsSync(chromium.executablePath()) ? 'chromium' : 'chrome'),
});
try {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  ctx.setDefaultTimeout(4500);
  const errors = [];
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
  const p = await ctx.newPage(),
    guest = await ctx.newPage();
  await Promise.all([p.goto(base), guest.goto(base)]);
  const balance = async (tab) => Number(await tab.locator('.coin-balance').innerText());
  assert.equal(await balance(p), 0);
  await p.locator('.mode-acid').tap();
  await p.locator('.charge').waitFor();
  assert.equal(await p.locator('.mode-intro-start-btn').count(), 0);
  const key = 'royal-polygon-wallet-v1';
  const state = async (tab) => tab.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  const batch = (await state(p)).batch;
  assert.equal(new Set(batch).size, 10);
  await guest.locator('.coin-open').tap();
  assert.deepEqual((await state(guest)).batch, batch);
  const task = (tab) => tab.locator('.cg-task');
  const row = async (tab, idx) => {
    await tab.locator('.charge nav button').nth(idx).tap();
    await tab.locator('.cg-task[data-id="' + batch[idx] + '"]').waitFor();
  };
  const { bank, byId } = await import('../src/charge/bank.ts');
  const correct = batch.findIndex((id) => byId.get(id).kind === 'choice');
  for (const tab of [p, guest]) {
    await row(tab, correct);
    await tab.locator('.cg-submit').tap();
    await tab.locator('.cg-feedback:not(.paid)').waitFor();
    assert.equal(await balance(tab), 0);
    for (const i of byId.get(batch[correct]).solution) await tab.locator('.cg-choice button').nth(i).tap();
  }
  await Promise.all([p, guest].map((tab) => tab.locator('.cg-submit').evaluate((el) => el.click())));
  for (const tab of [p, guest]) await tab.locator('.cg-feedback.paid').waitFor();
  assert.equal((await state(p)).balance, 1);
  await p.reload();
  assert.equal(await balance(p), 1);
  await p.locator('.coin-open').tap();
  await row(p, correct);
  assert.equal(await p.locator('.cg-submit').count(), 0);
  for (const tab of [p, guest]) {
    await tab.getByLabel('충전 닫기').tap();
    await tab.locator('.mode-ice').tap();
    await tab.getByText('돌아가기', { exact: true }).tap();
    assert.equal(await balance(tab), 1);
    await tab.locator('.mode-monster').tap();
  }
  await Promise.all([p, guest].map((tab) => tab.locator('.mode-intro-start-btn').tap()));
  await Promise.all([p, guest].map((tab) => tab.locator('.charge, .mission-change-btn').first().waitFor()));
  assert.equal((await state(p)).balance, 0);
  assert.equal((await p.locator('.charge').count()) + (await guest.locator('.charge').count()), 1);
  console.log('PASS 첫 충전, 오답, 동시 제출, 새로고침, 안내 취소, 마지막 1코인 동시 시작');
  await guest.close();
  const cases = [
    'loop-1',
    'some5',
    'tile0',
    'join0',
    'points0',
    'short0',
    'loop-22',
    'choice0',
    'full4',
    'tile26',
  ];
  const set = async (ids) => {
    await p.evaluate(
      ([k, ids]) =>
        localStorage.setItem(k, JSON.stringify({ claimed: [], batch: ids, attempted: [], balance: 0 })),
      [key, ids]
    );
    await p.reload();
    await p.locator('.coin-open').tap();
    await p.locator('.cg-task').waitFor();
  };
  await set(cases);
  const snap = async (name) => {
    if (process.env.QA_SCREEN) await p.screenshot({ path: process.env.QA_SCREEN + '/' + name + '.png' });
  };
  const dot = async (i, mouse = false) => {
    const loc = p.locator('[data-dot="' + i + '"]');
    if (mouse) await loc.click();
    else await loc.tap();
  };
  const visit = async (i) => {
    await p.locator('.charge nav button').nth(i).tap();
    assert.equal(await task(p).getAttribute('data-id'), cases[i]);
    assert.ok(await p.locator('.charge').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  };
  const check = async (yes) => {
    const prev = (await state(p)).balance;
    await p.locator('.cg-submit').tap();
    await p.locator(yes ? '.cg-feedback.paid' : '.cg-feedback:not(.paid)').waitFor();
    assert.equal((await state(p)).balance, prev + Number(yes));
  };
  for (const v of [0, 6, 42, 48, 0]) await dot(v);
  await check(false);
  await p.getByText('초기화', { exact: true }).tap();
  for (const v of [1, 5, 33, 29]) await dot(v);
  await check(false);
  await dot(1);
  await snap('square');
  await check(true);
  await visit(1);
  for (const i of [0, 1, 0, 2]) await dot(i);
  await check(false);
  await dot(1);
  await dot(0);
  assert.equal(await p.locator('.cg-board line').count(), 1);
  await dot(3);
  await dot(1);
  await p.getByText('되돌리기', { exact: true }).tap();
  assert.equal(await p.locator('.cg-board line').count(), 1);
  await dot(3);
  await dot(1);
  await snap('lines');
  await check(true);
  await visit(2);
  const { rotate, normalize } = await import('../src/charge/geometry.ts');
  const tile = async (q) => {
    for (const [j, shape] of q.solution.entries()) {
      let v = q.pieces[j];
      for (let k = 0; k < 4 && JSON.stringify(v) !== JSON.stringify(normalize(shape)); k++) {
        await p.getByText('↻ 90°').tap();
        v = rotate(v);
      }
      await dot(Math.min(...shape.map((a) => a[0])) + 7 * Math.min(...shape.map((a) => a[1])));
    }
    await snap(q.id);
    await check(true);
  };
  await tile(byId.get('tile0'));
  for (const i of [3, 4, 5, 6, 7, 8, 9]) {
    if (i === 6) await p.setViewportSize({ width: 320, height: 568 });
    if (i === 8) await p.setViewportSize({ width: 1120, height: 800 });
    await visit(i);
    const q = byId.get(cases[i]);
    if (i === 9) {
      await tile(q);
      continue;
    }
    if (i === 5) {
      for (const [j, s] of q.solution.entries()) await p.locator('.cg-fields input').nth(j).fill(s);
    } else if (i === 7) {
      for (const j of q.solution) await p.locator('.cg-choice button').nth(j).tap();
    } else for (const j of q.solution.flat()) await dot(j, i === 8);
    await snap(q.id);
    await check(true);
  }
  assert.equal((await state(p)).balance, 10);
  assert.equal(bank.length, 300);
  await p.locator('.cg-new').click();
  await p.waitForFunction(
    (k) =>
      JSON.parse(localStorage.getItem(k)).batch.every(
        (id) => !JSON.parse(localStorage.getItem(k)).claimed.includes(id)
      ),
    key
  );
  console.log('PASS 터치·마우스, 교차·열린 도형 거부, 대각선 수정, 칠교 회전, 세 형식 10문항 및 새 세트');
  // A shared wallet cannot fund a two-player start with only one coin.
  await p.evaluate(
    (k) => localStorage.setItem(k, JSON.stringify({ claimed: [], batch: [], attempted: [], balance: 1 })),
    key
  );
  const other = await ctx.newPage();
  await Promise.all([p.reload(), other.goto(base)]);
  for (const t of [p, other]) {
    await t.locator('.mode-battle').click();
    await t.locator('.mode-intro-start-btn').click();
  }
  await p.locator('.battle-lobby-opt.is-host').click();
  const code = await p.getByTestId('host-room-code').innerText();
  await other.locator('.battle-lobby-opt.is-guest').click();
  await other.getByLabel('입장코드').fill(code);
  await other.locator('.battle-join-submit').click();
  await p.locator('.charge').waitFor();
  await other.locator('.battle-lobby-opt.is-host').waitFor();
  assert.equal((await state(p)).balance, 1);
  for (const t of [p, other]) assert.equal(await t.locator('.battle-horiz-root').count(), 0);
  console.log('PASS 같은 브라우저의 두 참가자가 1코인만 공유할 때 두 명 모두 미차감');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
