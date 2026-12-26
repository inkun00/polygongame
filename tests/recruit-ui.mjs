import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { createRecruitQuestion, gradeRecruitActivity } from '../src/game/battleCards.ts';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  define: { 'import.meta.env.VITE_FIREBASE_API_KEY': '""' },
});
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL ||
    (existsSync(chromium.executablePath()) ? 'chromium' : 'chrome')});
  const ctx = await browser.newContext({viewport:{width:390,height:844}, hasTouch:true});
  const errors = [];
  ctx.setDefaultTimeout(6000);
  ctx.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  await ctx.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  const [host,guest] = await Promise.all([ctx.newPage(),ctx.newPage()]);
  await host.goto(base);
  await host.evaluate(() => localStorage.setItem('royal-polygon-wallet-v1',
    JSON.stringify({balance:5,claimed:[],attempted:[],batch:[]})));
  await Promise.all([host.reload(),guest.goto(base)]);
  for (const page of [host,guest]) {
    await page.locator('.mode-battle').click();
    await page.locator('.mode-intro-start-btn').click();
  }
  await host.locator('.is-host').click();
  await guest.locator('.is-guest').click();
  await guest.getByLabel('입장코드').fill(await host.getByTestId('host-room-code').innerText());
  await guest.getByLabel('입장코드').press('Enter');
  const kinds = async page => {
    const buttons = page.locator('.battle-recruit-btn');
    await buttons.first().waitFor();
    return buttons.evaluateAll(nodes => nodes.map(el=>el.dataset.kind));
  };
  const opening = await kinds(host);
  assert.equal(new Set(opening).size, 6);
  assert.deepEqual(await kinds(guest),opening);

  async function exercise(page, generation, unit, attribute, wrong, correct) {
    const task = createRecruitQuestion(unit,generation).activity;
    const press = el => page === guest ? el.click() : el.tap();
    const recruit = page.locator('.battle-recruit-btn[data-unit='+unit+']');
    await press(recruit);
    const panel = page.locator('[data-activity='+task.kind+']');
    const submit = panel.locator('[data-activity-submit]');
    const reset = panel.locator('[data-activity-reset]');
    const choose = async ids => {
      for (const id of ids) await press(panel.locator('[data-'+attribute+'="'+id+'"]'));
    };
    assert.equal(await panel.locator('.battle-activity-prompt').innerText(), task.prompt);
    assert.ok(await submit.isDisabled());
    assert.ok(await panel.evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
    assert.ok(!gradeRecruitActivity(task,wrong));
    const valid = correct;
    const prior = page.viewportSize();
    await page.setViewportSize(generation ? {width:568,height:320} : {width:844,height:390});
    await page.waitForFunction(() => {
      const buttons = [...document.querySelectorAll('.battle-recruit-activity button')];
      return buttons.length > 0 && buttons.every(el => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
      });
    });
    assert.ok(gradeRecruitActivity(task,valid));
    await choose(wrong);
    if (task.kind==='split') assert.equal(await panel.locator('line').count(),1);
    await press(submit);
    const feedback = panel.locator('.battle-activity-result');
    await panel.getByText(/다시 풀어 보세요/).waitFor();
    if (task.kind==='split') assert.match(await feedback.innerText(), /이웃한 점/);
    if (task.kind==='mosaic') assert.match(await feedback.innerText(), /12m/);
    if (task.kind==='pair') assert.match(await feedback.innerText(), /35 \+ 9 = 44cm/);
    assert.doesNotMatch(await recruit.getAttribute('class'),/is-cooling/);
    if(task.kind!=='audit') {
      await press(panel.locator('[data-activity-undo]'));
      assert.ok(await submit.isDisabled());
    }
    await press(reset);
    if (task.kind !== 'pair' && task.kind !== 'split') await page.setViewportSize(prior);
    await choose(valid);
    if (task.kind==='mirror' || task.kind==='mosaic') {
      const extra = panel.locator('[data-cell]:enabled[aria-pressed=false]').first();
      await press(extra);
      assert.ok(await submit.isDisabled());
      assert.match(await panel.locator('.battle-activity-feedback').innerText(), /1칸을 지워요/);
      await press(panel.locator('[data-activity-undo]'));
    }
    assert.equal(await panel.locator('.battle-activity-result').innerText(),'');
    if (process.env.RECRUIT_SHOTS) {
      await page.screenshot({path:process.env.RECRUIT_SHOTS+'/'+task.kind+'.png'});
    }
    await press(submit);
    await page.locator('.battle-recruit-btn.is-cooling[data-unit='+unit+']').waitFor();
    await page.setViewportSize(prior);
    console.log('PASS', task.kind, unit);
  }

  await exercise(host,0,'spearman','vertex',[0,1],[2,0]);
  await exercise(guest,0,'archer','figure-index',[1,0,2],[2,0,1]);
  await exercise(host,0,'artillery','cell',[0,1,2,3,7],[4,5,6,9,10]);
  await guest.getByTitle('처음 화면').click();
  await host.locator('.is-solo').click();
  const second = await kinds(host);
  assert.ok(second.every((kind,i)=>kind!==opening[i]));
  await host.setViewportSize({width:320,height:568});
  await exercise(host,18,'spearman','record',[0],[2]);
  await exercise(host,18,'cavalry','cell',[8,9,10],[12,13,10]);
  await exercise(host,18,'artillery','figure-index',[0,2],[1,0]);
  assert.deepEqual(errors,[]);
  console.log('PASS 대결 첫 문제 공유, 새 판 순환, 신규 6유형 오답 수정·출병');
} finally {
  await browser?.close();
  await server.close();
}
