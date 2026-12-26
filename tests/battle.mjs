import assert from 'node:assert/strict';
import { CLASS_STATS, formationCoverMultiplier, getCounterMultiplier, FIELD_W, isBow, createGuards, guardTarget, GUARD_DAMAGE, ARTILLERY_MIN_RANGE } from '../src/game/battleRules.ts';
import { createRecruitQuestion, diagonalError, edgeKey, gradeRecruitActivity } from '../src/game/battleCards.ts';
import { guardPost } from '../src/game/castleGate.ts';
import { SOLO_OPENING, soloDifficulty, soloReinforcements, soloMarchSpeed } from '../src/game/soloBattle.ts';
import { validLoop } from '../src/charge/geometry.ts';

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
assert.equal(GUARD_DAMAGE.longbow, 2 * longbow.baseDmg);
assert.equal(GUARD_DAMAGE.artillery, artillery.baseDmg);
assert.equal(guards.length,10);
for (const team of ['ally', 'enemy']) {
  const posts = guards.filter(g => g.team === team);
  assert.deepEqual(posts.map(g => g.slot), [0, 1, 2, 3, 4]);
  assert.deepEqual(posts.map(g => g.unitClass), ['longbow','longbow','longbow','artillery','artillery']);
  for (const crop of [0, 45, 65, 95, 110, 142, 165, 178]) {
    const layout = posts.map(g => guardPost(team === 'enemy', g.slot, crop));
    for (const [i,post] of layout.entries()) {
      assert.ok(post.y - post.size >= crop - 1 && post.y <= 440 - crop, JSON.stringify(post));
      for (const other of layout.slice(0,i)) {
        assert.ok(Math.hypot(post.inward-other.inward,post.y-other.y) > .7*Math.min(post.size,other.size));
      }
    }
  }
  const wall = team === 'ally' ? 212 : FIELD_W - 212;
  const dir = team === 'ally' ? 1 : -1;
  for (const guard of posts) {
    const range = CLASS_STATS[guard.unitClass].range;
    const at = gap => ({team:team==='ally'?'enemy':'ally', dying:false, x:wall+dir*gap});
    const foe = at(range);
    assert.equal(guardTarget(guard,120,[foe]),foe);
    assert.equal(guardTarget(guard,0,[foe]),undefined);
    assert.equal(guardTarget(guard,120,[at(range+1),{...foe,team},{...foe,dying:true}]),undefined);
    assert.equal(guardTarget(guard,120,[]),undefined);
    const close=at(ARTILLERY_MIN_RANGE-1);
    const edge=at(ARTILLERY_MIN_RANGE);
    assert.equal(guardTarget(guard,120,[close,foe,edge]),guard.unitClass==='artillery'?edge:close);
  }
}
console.log('PASS 성벽마다 장궁병 3명과 포병 2명, 최소·최대 사거리, 피아·붕괴 판정');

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

const witnesses = new Map();
function outlineWitness(activity) {
  const key = `${activity.sides}/${activity.anchors.join(',')}`;
  if (witnesses.has(key)) return witnesses.get(key);
  const path = [activity.anchors[0]];
  function extend() {
    if (path.length === activity.sides) {
      return activity.anchors.every(anchor => path.includes(anchor)) && validLoop(path.map(index => activity.points[index]))
        ? [...path, path[0]] : null;
    }
    const missing = activity.anchors.filter(anchor => !path.includes(anchor));
    const possible = missing.length === activity.sides - path.length ? missing : [...activity.points.keys()];
    for (const index of possible) {
      if (path.includes(index)) continue;
      path.push(index);
      const found = extend();
      path.pop();
      if (found) return found;
    }
    return null;
  }
  const found = extend();
  witnesses.set(key, found);
  return found;
}

function checkFigures(figures) {
  assert.equal(new Set(figures.map(figure => figure.label)).size, figures.length);
  for (const { points, path } of figures) {
    if (path) assert.match(path, /^M/);
    else {
      assert.ok(validLoop(points));
      assert.ok(points.flat().every(value => value >= 0 && value <= 80));
    }
  }
}

for (const unit of units) {
  const questions = Array.from({ length: 13 * 12 }, (_, generation) => createRecruitQuestion(unit, generation));
  const kinds = ['diagonal','quiz','fan','shape','sort','outline','match','split','order','mosaic','mirror','audit','pair'];
  for (let i=0; i<questions.length; i+=13) {
    assert.deepEqual(new Set(questions.slice(i,i+13).map(q=>q.kind)),new Set(kinds));
  }
  assert.equal(new Set(questions.map(question => question.id)).size, questions.length);
  assert.equal(new Set(questions.map(question => question.summonCount)).size, 1);
  assert.equal(new Set(questions.filter(question => question.quiz).map(question => question.quiz.prompt)).size, 12);
  for (const [kind, distinctCount] of [['sort', 10], ['match', 8]]) {
    const activities = questions.filter(question => question.kind === kind).map(question => question.activity);
    const geometry = activity => activity.figures.map(({ points, path }) => JSON.stringify([points, path])).sort().join('/');
    assert.equal(new Set(activities.slice(0, distinctCount).map(geometry)).size, distinctCount);
    assert.equal(new Set(activities.slice(0, distinctCount).map(activity => activity.prompt)).size, distinctCount);
  }
  const outlines = questions.filter(question => question.kind === 'outline').slice(0, 12);
  assert.equal(new Set(outlines.map(({ activity }) => `${activity.sides}/${activity.anchors.join(',')}`)).size, 12);

  for (const question of questions) {
    assert.equal(question.unitClass, unit);
    if (question.activity) {
      const activity = question.activity;
      assert.equal(question.kind, activity.kind);
      if (activity.kind === 'split') {
        let solutions = 0;
        for (let a=0;a<activity.sides;a++) for (let b=0;b<activity.sides;b++) {
          const d=Math.abs(b-a);
          const correct=Math.min(d,activity.sides-d)+1===activity.small &&
            (activity.anchor===undefined || [a,b].includes(activity.anchor));
          assert.equal(gradeRecruitActivity(activity,[a,b]),correct);
          if(correct) solutions++;
        }
        assert.ok(solutions>=2);
      } else if (activity.kind === 'mosaic' || activity.kind === 'mirror') {
        const {answer} = activity;
        assert.ok(gradeRecruitActivity(activity, [...answer].reverse()));
        assert.ok(!gradeRecruitActivity(activity, answer.slice(1)));
        assert.ok(!gradeRecruitActivity(activity, answer.map(()=>answer[0])));
        assert.ok(!gradeRecruitActivity(activity, [...answer.slice(1),16]));
        if(activity.kind==='mirror') {
          assert.ok(gradeRecruitActivity(activity,activity.source.map(i=>activity.vertical ?
            i+3-2*(i%4) : i+12-8*Math.floor(i/4))));
        }
      } else if (activity.kind === 'order' || activity.kind === 'pair') {
        checkFigures(activity.figures);
        assert.ok(gradeRecruitActivity(activity,activity.answer));
        assert.ok(!gradeRecruitActivity(activity,activity.answer.slice(1)));
        assert.ok(!gradeRecruitActivity(activity,activity.answer.map(()=>activity.answer[0])));
        assert.equal(gradeRecruitActivity(activity,[...activity.answer].reverse()),activity.kind==='pair');
        const costs=activity.figures.map(f=>f.points.length*f.length);
        if(activity.kind==='pair') {
          for(let i=0;i<4;i++) for(let j=i+1;j<4;j++) {
            assert.equal(gradeRecruitActivity(activity,[i,j]),costs[i]+costs[j]===activity.target);
          }
        } else {
          const values=activity.answer.map(i=>activity.metric==='perimeter'?costs[i]:
            activity.metric==='side'?activity.figures[i].length:activity.figures[i].points.length);
          assert.equal(new Set(values).size,3);
          assert.deepEqual(values,[...values].sort((a,b)=>activity.descending?b-a:a-b));
        }
      } else if (activity.kind==='audit') {
        checkFigures([activity.figure]);
        assert.equal(activity.choices.length,3);
        assert.equal(activity.choices.filter((_,i)=>gradeRecruitActivity(activity,[i])).length,1);
        assert.ok(!gradeRecruitActivity(activity,[activity.error,activity.error]));
      } else if (activity.kind === 'outline') {
        assert.equal(activity.points.length, 16);
        assert.ok(activity.points.flat().every(value => Number.isInteger(value) && value >= 0 && value <= 3));
        assert.ok(activity.anchors.length === 1 || activity.anchors.length === 2);
        const loop = outlineWitness(activity);
        assert.ok(loop, `No valid loop for ${activity.sides} sides and anchors ${activity.anchors}`);
        assert.ok(gradeRecruitActivity(activity, loop));
        assert.ok(gradeRecruitActivity(activity, [...loop].reverse()));
        assert.ok(!gradeRecruitActivity(activity, loop.slice(0, -1)));
        assert.ok(!gradeRecruitActivity(activity, loop.map((point, i) => i === 1 ? 16 : point)));
      } else {
        checkFigures(activity.figures);
        assert.ok(gradeRecruitActivity(activity, activity.answer));
        assert.ok(!gradeRecruitActivity(activity, activity.answer.slice(1)));
        assert.ok(!gradeRecruitActivity(activity, activity.answer.map(() => activity.answer[0])));
        assert.equal(gradeRecruitActivity(activity, [...activity.answer].reverse()), activity.kind === 'sort');
        if (activity.kind === 'match') {
          assert.equal(new Set(activity.choices).size, activity.figures.length);
          assert.deepEqual([...activity.answer].sort(), [...activity.choices.keys()]);
        }
      }
      continue;
    }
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

for(let g=0;g<156;g++){
  const set = units.map(unit=>createRecruitQuestion(unit,g));
  assert.equal(new Set(set.map(q=>q.kind)).size,6);
  assert.ok(set.every(q=>q.kind!==createRecruitQuestion(q.unitClass,g+18).kind));
}
const sequences = new Set();
for (let round = 0; round < 13; round++) {
  const start = round * 18;
  const order = Array.from({length:13}, (_,i)=>createRecruitQuestion('archer', start+i, start).kind);
  assert.equal(new Set(order).size,13);
  const first = order.indexOf('split');
  sequences.add(order.slice(first).concat(order.slice(0,first)).join(','));
}
assert.equal(sequences.size,7);
const firstSort = createRecruitQuestion('spearman', 1).activity;
assert.deepEqual(firstSort.answer, firstSort.figures.flatMap(({ path }, index) => path ? [] : [index]));
const firstMatch = createRecruitQuestion('spearman', 7).activity;
assert.ok(gradeRecruitActivity(firstMatch, firstMatch.figures.map(({ points }) => firstMatch.choices.indexOf(`변이 ${points.length}개`))));
const firstOutline = createRecruitQuestion('spearman', 3).activity;
assert.ok(gradeRecruitActivity(firstOutline, [0, 3, 12, 0]));
assert.ok(gradeRecruitActivity(firstOutline, [1, 4, 0, 1]));
assert.ok(!gradeRecruitActivity(firstOutline, [0, 1, 2, 0]));
assert.ok(!gradeRecruitActivity(firstOutline, [0, 3, 15, 12, 0]));
const twoAnchors = createRecruitQuestion('spearman', 16).activity;
assert.ok(gradeRecruitActivity(twoAnchors, [0, 3, 15, 12, 0]));
assert.ok(!gradeRecruitActivity(twoAnchors, [0, 2, 10, 8, 0]));
assert.ok(!gradeRecruitActivity(twoAnchors, [0, 15, 3, 12, 0]));
assert.ok(!gradeRecruitActivity(twoAnchors, [0, 3, 3, 12, 0]));
const fence = {...createRecruitQuestion('spearman',6).activity, count:4, perimeter:10};
assert.ok(gradeRecruitActivity(fence,[0,1,2,3]));
assert.ok(gradeRecruitActivity(fence,[4,5,6,10]));
assert.ok(!gradeRecruitActivity(fence,[0,1,4,5]));
assert.ok(!gradeRecruitActivity(fence,[0,1,14,15]));
console.log('PASS 여섯 병종별 156문항, 13유형 순환 및 조작·복수 정답·오답 판정');
