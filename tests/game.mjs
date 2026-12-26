// npm test uses only disposable browser storage, never the production leaderboard.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  define: { 'import.meta.env.VITE_FIREBASE_API_KEY': '""' },
});
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (existsSync(chromium.executablePath()) ? 'chromium' : 'chrome'),
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  ctx.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  ctx.setDefaultTimeout(8000);
  // Exercise the same-browser transport without contacting the matchmaking server.
  await ctx.route('**/*', route => route.request().url().startsWith(base)
    ? route.continue() : route.abort());
  const page = await ctx.newPage();
  const home = p => p.getByTitle('처음 화면').click();
  const start = async (p, mode) => {
    await p.locator('.mode-' + mode).click();
    await p.locator('.mode-intro-start-btn').click();
    await p.locator('.mode-intro-start-btn').waitFor({ state: 'detached' });
  };
  await page.goto(base);
  const balance = () => page.evaluate(() => JSON.parse(localStorage.getItem('royal-polygon-wallet-v1')).balance);
  await page.evaluate(() => localStorage.setItem('royal-polygon-wallet-v1', JSON.stringify({balance:10,claimed:[],attempted:[],batch:[]})));
  await page.reload();
  await page.getByTitle('소리 끄기').click();
  await page.getByTitle('소리 켜기').click();
  await page.locator('.hof-hub-btn').click();
  await page.locator('.hof-error-banner').waitFor();
  const tabs = await page.getByRole('tab').all();
  assert.equal(tabs.length, 6);
  for (const tab of tabs) {
    await tab.click();
    assert.equal(await tab.getAttribute('aria-selected'), 'true');
    await page.locator('.hof-body').getByText(/아직 등록된/).waitFor();
  }
  await page.keyboard.press('Escape');
  await page.locator('.hof-backdrop').waitFor({ state: 'detached' });
  console.log('PASS 음소거와 모드별 순위 탭');
  assert.equal(await balance(),10);

  for (const mode of ['acid', 'monster', 'quiz', 'ice']) {
    await start(page, mode);
    if (mode === 'acid' || mode === 'monster') {
      assert.equal(await page.locator('.rm-tile:disabled').count(), 35);
      await page.locator('.mission-change-btn').click();
    }
    const tiles = page.locator('.rm-tile, .ice-card, .fire-letter-tile');
    await tiles.last().waitFor();
    assert.equal(await tiles.count(), { acid: 35, monster: 35, quiz: 48, ice: 20 }[mode]);
    assert.ok(await tiles.evaluateAll(nodes => nodes.every(node => {
      const r = node.getBoundingClientRect();
      return r.left >= -1 && r.right <= innerWidth + 1;
    })), mode + ' has clipped tiles');
    await home(page);
    console.log('PASS', mode, '모바일 타일과 홈 복귀');
  }

  await start(page, 'pattern');
  const board = page.locator('.pattern-svg-board');
  const score = page.locator('.mine-mission-count');
  await board.click({ button: 'right' });
  assert.equal((await score.innerText()).trim(), '0');
  for (let i = 0; i < 5; i++) await page.keyboard.press('t');
  await board.click();
  assert.equal((await score.innerText()).trim(), '180');
  await board.locator('g[style*="cursor"]').first().click();
  assert.equal((await score.innerText()).trim(), '0');
  await page.locator('.util-btn--hof').click();
  const danger = page.locator('.mine-stat-pill').first();
  const before = await danger.innerText();
  await page.waitForTimeout(1500);
  assert.equal(await danger.innerText(), before);
  await page.keyboard.press('Escape');
  await page.getByText(before, { exact: true }).waitFor({ state: 'hidden' });
  assert.equal(await balance(),5);
  await home(page);
  console.log('PASS 회전, 배치 취소, 순위표 일시 정지와 재개');

  const guest = await ctx.newPage();
  const recruit = (tab, unit) => tab.locator(`.battle-recruit-btn[data-unit="${unit}"]`);
  const battleScore = tab => tab.locator('.battle-top-bar .mine-mission-count');
  const cooling = (tab, unit) => recruit(tab, unit).and(tab.locator('.is-cooling'));
  const ready = (tab, unit) => recruit(tab, unit).and(tab.locator(':not(.is-cooling)'));
  const chooseShape = async (tab, correct) => {
    await recruit(tab, 'swordsman').tap();
    const prompt = await tab.locator('.battle-quiz-prompt').innerText();
    const value = Number(prompt.match(/\d+/g).at(-1));
    const sides = prompt.includes('둘레') ? value / 2 : prompt.includes('대각선') ? value + 3 : value;
    const options = tab.locator('.battle-shape-options button');
    const counts = await options.locator('polygon').evaluateAll(nodes => nodes.map(el => el.points.length));
    await options.nth(counts.findIndex(count => (count === sides) === correct)).tap();
    if (correct) {
      await cooling(tab, 'swordsman').waitFor();
    } else {
      assert.equal(await tab.locator('.battle-quiz-prompt').innerText(), prompt);
      await ready(tab, 'swordsman').waitFor();
    }
    return prompt;
  };
  const solveFan = async tab => {
    await recruit(tab, 'longbow').tap();
    const prompt = await tab.locator('.battle-draw-left-info p').innerText();
    const anchor = Number(prompt.match(/\d+/)[0]) - 1;
    const dots = tab.locator('.battle-draw-svg--bottom g');
    const n = await dots.count();
    const tap = offset => dots.nth((anchor + offset) % n).tap();
    await tap(1);
    await tap(3);
    assert.equal(await tab.locator('.battle-draw-svg--bottom line').count(), 0);
    await tap(2);
    await tap(0);
    await recruit(tab, 'longbow').tap();
    assert.equal(await tab.locator('.battle-draw-svg--bottom line').count(), 1);
    for (let i = 3; i <= n - 2; i++) {
      await tap(i);
      await tap(0);
    }
    await cooling(tab, 'longbow').waitFor();
  };
  const checkKings = async (tab, label) => {
    const field = tab.locator('.battle-h-viewport');
    assert.equal(await field.evaluate(el => el.scrollWidth), 3640);
    assert.equal(await field.locator('.battle-map-img').evaluate(async img => {
      await img.decode();
      return img.naturalWidth;
    }), 3640);
    assert.equal(await field.locator('.battle-king-left-pos').count(), 1);
    const king = field.getByRole('img', { name: label });
    await king.waitFor();
    await tab.locator('.battle-cam-btn').last().click();
    await tab.waitForFunction(() => {
      const field = document.querySelector('.battle-h-viewport');
      return field.scrollLeft > field.scrollWidth / 2;
    });
    const view = await field.boundingBox();
    const sprite = await king.boundingBox();
    assert.ok(sprite.y >= view.y && sprite.y + sprite.height <= view.y + view.height,
      label + '이 전장 위아래로 잘림');
    assert.ok(await king.evaluate(el => el.offsetLeft > el.offsetParent.clientWidth / 2));
  };
  await guest.goto(base);
  await start(page, 'battle');
  await start(guest, 'battle');
  await page.locator('.battle-lobby-opt.is-host').click();
  await page.locator('.battle-lobby-back').click();
  assert.equal(await balance(),5);
  await page.locator('.battle-lobby-opt.is-host').click();
  const code = await page.getByTestId('host-room-code').innerText();
  await guest.locator('.battle-lobby-opt.is-guest').click();
  const input = guest.getByLabel('입장코드');
  await input.fill('ab-cd');
  await input.press('Enter');
  assert.match(await guest.locator('.battle-p2p-status').innerText(), /6자리/);
  assert.equal(await balance(),5);
  await input.fill('000000');
  await input.press('Enter');
  await guest.locator('.battle-lobby-back').click();
  assert.equal(await balance(),5);
  await guest.locator('.battle-lobby-opt.is-guest').click();
  await input.fill(code.toLowerCase());
  await input.press('Enter');
  for (const p of [page, guest]) await p.locator('.battle-horiz-root').waitFor();
  for (const p of [page, guest]) {
    assert.match(await p.locator('.battle-stat-enemy').innerText(), /게스트 3명 · 성벽 160/);
    assert.equal(await p.locator('.battle-recruit-btn').count(), 6);
  }
  for (const p of [page, guest]) await checkKings(p, '게스트 요새의 오크 왕');
  const checkBattleStrip = async tab => {
    await tab.waitForFunction(() => {
      const view = document.querySelector('.battle-h-viewport');
      const canvas = view.querySelector('.battle-canvas');
      return canvas.width < view.scrollWidth && canvas.width <= view.clientWidth + 256 &&
        canvas.offsetLeft <= view.scrollLeft + 1 &&
        canvas.offsetLeft + canvas.width >= view.scrollLeft + view.clientWidth - 1;
    });
  };
  await Promise.all([page, guest].map(checkBattleStrip));
  await guest.setViewportSize({width: 740, height: 540});
  await checkBattleStrip(guest);
  await guest.setViewportSize({width: 390, height: 844});
  await checkBattleStrip(guest);
  assert.equal(await balance(),3);
  await chooseShape(page, true);
  await solveFan(guest);
  await page.locator('.battle-summon-banner').filter({hasText: '장궁병 +3'}).waitFor();
  await battleScore(guest).getByText('105').waitFor();
  await home(guest);
  await page.getByText(/대결이 종료됐어요/).waitFor();
  // Replay the opening set at 320px for a direct comparison with the two-tab run.
  assert.equal(await page.evaluate(() => localStorage.getItem('royal-battle-question-start-v1')), '18');
  await page.evaluate(() => localStorage.setItem('royal-battle-question-start-v1', '0'));
  await page.locator('.battle-lobby-opt.is-solo').click();
  const recruits = page.locator('.battle-recruit-btn');
  await recruits.first().waitFor();
  assert.match(await page.locator('.battle-stat-enemy').innerText(), /적군 57명 · 성벽 120/);
  await page.setViewportSize({ width: 320, height: 568 });
  await checkKings(page, '적군 요새의 오크 왕');
  assert.deepEqual(await recruits.evaluateAll(nodes => nodes.map(node => node.dataset.unit).sort()),
    ['archer', 'artillery', 'cavalry', 'longbow', 'spearman', 'swordsman']);
  assert.equal(await page.locator('.battle-recruit-btn.is-cooling').count(), 0);
  assert.ok(await recruits.evaluateAll(nodes => nodes.every(node => {
    const rect = node.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= innerWidth + 1;
  })), '320px 화면에서 병종 버튼이 가로로 잘림');
  const guide = page.locator('.battle-counter-pill');
  await guide.tap();
  assert.equal(await page.locator('.battle-unit-row').count(), 6);
  assert.match(await page.locator('.battle-unit-guide').innerText(), /사거리 336/);
  await guide.tap();
  const originalPrompt = await chooseShape(page, false);
  assert.equal((await battleScore(page).innerText()).trim(), '0');
  await solveFan(page);
  await page.locator('.battle-summon-banner').filter({hasText: '장궁병 +3'}).waitFor();
  assert.equal(await chooseShape(page, true), originalPrompt);
  assert.equal(await recruit(page, 'swordsman').getAttribute('aria-pressed'), 'true');
  assert.equal(await recruits.count(), 6);
  await cooling(page, 'longbow').waitFor();
  await page.locator('.battle-recruit-wait').waitFor();
  await ready(page, 'swordsman').waitFor({ timeout: 15000 });
  assert.equal(await recruit(page, 'swordsman').getAttribute('aria-pressed'), 'true');
  const nextPrompt = page.locator('[data-activity=mirror] .battle-activity-prompt');
  await nextPrompt.waitFor();
  assert.notEqual(await nextPrompt.innerText(), originalPrompt);
  const secondPrompt = await nextPrompt.innerText();
  await ready(page, 'longbow').waitFor({ timeout: 18000 });
  assert.equal(await recruit(page, 'swordsman').getAttribute('aria-pressed'), 'true');
  assert.equal(await nextPrompt.innerText(), secondPrompt);
  console.log('PASS 3640px 전장, 320px 여섯 병종, 오답 복구, 게스트 출병, 병종별 쿨타임과 자동 문제 갱신');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await balance(),2);
  await home(page);
  console.log('PASS 잘못된 입장코드, 두 탭 대결, 이탈 후 솔로 전환');

  await start(page, 'monster');
  await page.locator('.mission-change-btn').click();
  await page.locator('.rm-tile:has(.guide-hand)').click();
  const wrong = page.locator('.rm-tile:has(rect,polygon:not([points^="50.0,22.0"]))').first();
  // A defeat can replace the board while Playwright waits for the shake to end.
  for (let i = 0; i < 18; i++) {
    const rect = await wrong.boundingBox({ timeout: 600 }).catch(() => null);
    if (!rect) break;
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.waitForTimeout(400);
  }
  const nick = page.locator('.hof-nick-input');
  assert.equal(await nick.getAttribute('maxlength'), '6');
  for (const name of ['', '  ', '한 글', '용사a', '왕1', '왕!', '왕👑', 'ㅂ', '한글이름일곱자']) {
    await nick.fill(name);
    if (name.length > 6) assert.equal((await nick.inputValue()).length, 6);
    else {
      await page.locator('.hof-submit-btn').click();
      assert.match(await page.locator('.hof-saved-msg').innerText(), /한글.*6/);
    }
  }
  await nick.fill('왕');
  await nick.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  assert.equal(await nick.inputValue(), '왕');
  const nickname = '다각형구조대';
  await nick.fill(nickname);
  assert.equal(await page.locator('.hof-saved-msg').count(), 0);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = write;
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
  });
  await page.locator('.hof-submit-btn').click();
  await page.getByText(/저장하지 못했어요/).waitFor();
  await nick.press('Enter');
  await page.getByText(/이 기기에만 저장/).waitFor();
  await page.locator('.result-actions').getByText('명예의 전당').click();
  await page.locator('.is-highlight').getByText(nickname, { exact: true }).waitFor();
  await page.locator('.hof-close-btn').click();
  await page.getByText('바로 재도전').click();
  assert.equal(await balance(),1);
  await page.locator('.mode-intro-start-btn').click();
  await page.locator('.rm-tile').first().waitFor();
  assert.equal(await balance(),0);
  assert.equal(await page.locator('.rm-tile:disabled').count(), 35);
  console.log('PASS 패배, 한글 닉네임 6자 제한, 조합 중 Enter, 저장 재시도, 로컬 등록, 재도전 초기화');
  const accepted = await page.evaluate(async () => {
    const { submitHallOfFameEntry } = await import('/src/game/supabase.ts');
    const saved = [];
    for (const nickname of ['왕', '다각형구조대', '한글이름일곱자', '왕 ', 'ㄱ', 'a', '123', '']) {
      try {
        const result = await submitHallOfFameEntry({ mode: 'acid', nickname, score: 1, mistakes: 0, cleared: true });
        saved.push(result.saved.nickname);
      } catch (error) {
        if (!error.message.includes('한글')) throw error;
      }
    }
    return saved;
  });
  assert.deepEqual(accepted, ['왕', '다각형구조대']);
  console.log('PASS 저장 함수에서도 한글 1~6자만 허용');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
