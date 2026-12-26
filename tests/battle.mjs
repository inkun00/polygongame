import assert from 'node:assert/strict';
import { CLASS_STATS, formationCoverMultiplier, getCounterMultiplier, FIELD_W, isBow, createGuards, guardTarget, GUARD_DAMAGE } from '../src/game/battleRules.ts';
import { createRecruitQuestion, diagonalError, edgeKey } from '../src/game/battleCards.ts';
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

assert.deepEqual(Object.fromEntries(units.map(type => [type, CLASS_STATS[type].recruitCooldown])), {
  spearman: 8, archer: 10, cavalry: 19, swordsman: 7, longbow: 12, artillery: 18,
});
assert.equal(CLASS_STATS.cavalry.maxHp, 21);
assert.equal(createRecruitQuestion('cavalry').summonCount, 4);
for (const team of ['ally', 'enemy']) {
  for (const unitClass of ['archer', 'longbow', 'artillery']) {
    const ranged = { team, unitClass, x: 1000, y: 220, dying: false };
    const frontX = ranged.x + (team === 'ally' ? 130 : -130);
    const front = { ...ranged, unitClass: 'spearman', x: frontX };
    assert.equal(formationCoverMultiplier(ranged, [ranged, { ...ranged, x: frontX }]), 1);
    assert.equal(formationCoverMultiplier(ranged, [ranged, front]), 0.8);
    assert.equal(formationCoverMultiplier(ranged, [ranged, front, { ...front, unitClass: 'swordsman' }]), 0.8);
    assert.equal(formationCoverMultiplier(ranged, [ranged, { ...front, x: 2000 - frontX }]), 1);
    assert.equal(formationCoverMultiplier(ranged, [ranged, { ...front, y: 279 }]), 1);
    assert.equal(formationCoverMultiplier(ranged, [ranged, { ...front, dying: true }]), 1);
  }
}
for (let i = 0; i < 30; i++) {
  const mixed = soloReinforcements(['swordsman', 'archer', 'artillery'].map(unitClass => ({team: 'ally', unitClass, dying: false})), 3);
  assert.equal(new Set(mixed).size, 3);
  assert.ok(mixed.some(type => ['swordsman', 'spearman', 'cavalry'].includes(type)));
  assert.ok(mixed.some(type => ['archer', 'longbow', 'artillery'].includes(type)));
}
console.log('PASS 병종별 출병 대기시간, 같은 수의 단일·혼합 편성 피해량, 혼합 증원');

for (const unit of units) {
  const questions = Array.from({ length: 36 }, (_, generation) => createRecruitQuestion(unit, generation));
  assert.equal(new Set(questions.map(question => question.id)).size, questions.length);
  assert.equal(new Set(questions.map(question => question.summonCount)).size, 1);
  assert.equal(new Set(questions.filter(question => question.quiz).map(question => question.quiz.prompt)).size, 12);

  for (const question of questions) {
    assert.equal(question.unitClass, unit);
    if (question.kind === 'quiz') {
      assert.ok(question.quiz.answer.every(token => question.quiz.choices.includes(token)));
      continue;
    }
    if (question.kind === 'shape') {
      assert.equal(new Set(question.options).size, 4);
      assert.ok(question.options.includes(question.sides));
      continue;
    }
    const { anchor, sides } = question;
    if (question.kind === 'fan') assert.ok(anchor >= 0 && anchor < sides);
    const edges = [];
    for (let a = 0; a < sides; a++) {
      for (let b = a + 1; b < sides; b++) {
        const valid = (anchor === undefined || a === anchor || b === anchor) && b - a > 1 && b - a !== sides - 1;
        assert.equal(!diagonalError(question, a, b, []), valid);
        if (valid) {
          edges.push(edgeKey(a, b));
          assert.ok(diagonalError(question, b, a, edges));
        }
      }
    }
    assert.equal(edges.length, question.diagonalsTotal);
  }
}
console.log('PASS 여섯 병종별 36개 연속 문제, 단답 보기와 대각선 판정');
