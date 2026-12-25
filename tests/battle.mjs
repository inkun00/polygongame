import assert from 'node:assert/strict';
import { CLASS_STATS, getCounterMultiplier, FIELD_W, isBow, createGuards, guardTarget, GUARD_DAMAGE } from '../src/game/battleRules.ts';
import { createBattleTiles, diagonalError, edgeKey } from '../src/game/battleCards.ts';
import { guardPost } from '../src/game/castleGate.ts';
import { SOLO_OPENING, soloDifficulty, soloReinforcements, soloMarchSpeed } from '../src/game/soloBattle.ts';

const units = Object.keys(CLASS_STATS);
assert.equal(units.length, 6);
assert.equal(FIELD_W, 2800 * 1.3);
const { longbow, swordsman, archer, spearman, artillery } = CLASS_STATS;
assert.deepEqual([artillery.range, artillery.cdAlly, artillery.cdEnemy], [336, 4.56, 5.04]);
assert.ok(isBow('longbow') && isBow('archer') && !isBow('swordsman'));
assert.ok(longbow.range > artillery.range && longbow.maxHp < archer.maxHp && longbow.cdAlly > archer.cdAlly);
assert.ok(swordsman.maxHp > spearman.maxHp && swordsman.range < spearman.range && swordsman.cdAlly < spearman.cdAlly);
for (const type of units) {
  const st = CLASS_STATS[type];
  assert.ok(st.strongVs.length && units.some(enemy => getCounterMultiplier(enemy, type) > 1));
  for (const target of units) {
    const mult = getCounterMultiplier(type, target);
    if (st.strongVs.includes(target)) {
      assert.ok(mult > 1);
      assert.equal(getCounterMultiplier(target, type), 1);
    } else assert.equal(mult, 1);
  }
}
assert.equal(getCounterMultiplier('cavalry','longbow'), 2);
assert.equal(getCounterMultiplier('longbow','archer'), 1.8);
assert.equal(getCounterMultiplier('swordsman','spearman'), 1.65);
console.log('PASS 6병종 상성과 사거리, 전장 길이');

const first = soloDifficulty(1);
assert.deepEqual([SOLO_OPENING.length, first.reserves, first.batch, first.interval], [15, 42, 3, 3]);
assert.equal(first.hpScale, 1.1);
assert.equal(first.drawingSpeed, 0.72);
for (let stage = 2; stage <= 10; stage++) {
  const prev = soloDifficulty(stage - 1);
  const next = soloDifficulty(stage);
  assert.ok(next.reserves >= prev.reserves && next.capacity >= prev.capacity);
  assert.ok(next.interval <= prev.interval && next.hpScale >= prev.hpScale);
  assert.ok(next.interval >= 2 && next.capacity <= 36 && next.hpScale <= 1.4);
}
assert.deepEqual(soloDifficulty(1000), soloDifficulty(10));
for (const type of units) {
  const st = CLASS_STATS[type];
  assert.equal(soloMarchSpeed(st, 1), Math.round(st.allySpeed * 0.92));
  assert.equal(soloMarchSpeed(st, 10), st.allySpeed);
  const troops = [
    { team: 'ally', unitClass: type, dying: false },
    { team: 'enemy', unitClass: 'cavalry', dying: false },
    { team: 'ally', unitClass: 'archer', dying: true },
  ];
  const wave = soloReinforcements(troops, 3);
  assert.equal(wave.length, 3);
  assert.ok(wave.some(attacker => getCounterMultiplier(attacker, type) > 1));
  assert.equal(soloReinforcements([], 1).length, 1);
}
console.log('PASS 솔로 증원과 상성 대응, 후반 난이도 상한');
const guards = createGuards();
assert.equal(archer.baseDmg, 1.4);
assert.equal(longbow.baseDmg, 2.1);
assert.equal(GUARD_DAMAGE, 2 * archer.baseDmg);
for (const team of ['ally', 'enemy']) {
  const posts = guards.filter(g => g.team === team);
  assert.deepEqual(posts.map(g => g.slot), [0, 1, 2]);
  for (const crop of [0, 65, 95, 110]) {
    const layout = posts.map(g => guardPost(team === 'enemy', g.slot, crop));
    assert.ok(layout[0].y - layout[0].size >= crop);
    assert.ok(layout[0].inward > layout[1].inward && layout[1].inward > layout[2].inward);
    assert.ok(layout[2].y <= 200);
  }
  const wall = team === 'ally' ? 212 : FIELD_W - 212;
  const dir = team === 'ally' ? 1 : -1;
  const foe = { team: team === 'ally' ? 'enemy' : 'ally', dying: false, x: wall + dir * archer.range };
  assert.equal(guardTarget(team, 120, [foe]), foe);
  assert.equal(guardTarget(team, 0, [foe]), undefined);
  assert.equal(guardTarget(team, 120, [
    {...foe, x: foe.x + dir}, {...foe, team}, {...foe, dying:true}
  ]), undefined);
  assert.equal(guardTarget(team, 120, []), undefined);
}
console.log('PASS 성벽마다 수비 궁병 3명, 피아·사거리·성벽 붕괴 판정');

const bonus = new Set();
for (let batch = 0; batch < 120; batch++) {
  const cards = createBattleTiles(batch);
  assert.equal(cards.length, 8);
  assert.equal(new Set(cards.map(c => c.id)).size, 8);
  assert.equal(new Set(cards.map(c => c.unitClass)).size, 6);
  assert.equal(new Set(cards.map(c => c.kind)).size, 4);
  const quizzes = cards.filter(c => c.kind === 'quiz');
  assert.equal(new Set(quizzes.map(c => c.quiz.prompt)).size, 2);
  for (const c of quizzes) {
    bonus.add(c.unitClass);
    assert.ok(c.quiz.answer.every(token => c.quiz.choices.includes(token)));
  }
  const shape = cards.find(c => c.kind === 'shape');
  assert.equal(new Set(shape.options).size, 4);
  assert.ok(shape.options.includes(shape.sides));
  const fan = cards.find(c => c.kind === 'fan');
  const a = fan.anchor;
  assert.ok(a >= 0 && a < fan.sides);
  const edges = [];
  for (let i = 0; i < fan.sides; i++) {
    for (let j = i + 1; j < fan.sides; j++) {
      const valid = (a === i || a === j) && j - i > 1 && j - i !== fan.sides - 1;
      assert.equal(!diagonalError(fan, i, j, []), valid);
      if (valid) {
        edges.push(edgeKey(i, j));
        assert.ok(diagonalError(fan, j, i, edges));
      }
    }
  }
  assert.equal(edges.length, fan.diagonalsTotal);
}
assert.equal(bonus.size, 6);
console.log('PASS 120묶음의 소환 카드, 지정점과 역순 중복 판정');
