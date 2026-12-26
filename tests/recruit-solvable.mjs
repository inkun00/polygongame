import assert from 'node:assert/strict';
import { createRecruitQuestion, gradeRecruitActivity } from '../src/game/battleCards.ts';

// Derive acceptable responses from the question and diagram, never from
// activity.answer, activity.error, activity.small or the generated solution.
const indices = n => Array.from({length:n}, (_,i)=>i);
const polygonNames = ['', '', '', '삼각형', '사각형', '오각형', '육각형', '칠각형', '팔각형', '구각형'];
function diagonalCount(n) {
  let count = 0;
  for (let a=0;a<n;a++) for (let b=a+2;b<n;b++) {
    if (a!==0 || b!==n-1) count++;
  }
  return count;
}

function classifyGrid(mask) {
  const cells = indices(16).filter(i=>mask & (1<<i));
  const rows = indices(4).map(y=>indices(4).map(x=>Number(Boolean(mask & (1<<(4*y+x))))));
  const columns = indices(4).map(x=>rows.map(row=>row[x]));
  // Count boundaries by scanning each row and column from outside to outside.
  const perimeter = [...rows,...columns].reduce((sum,line) => {
    const padded = [0,...line,0];
    return sum + padded.slice(1).filter((value,i)=>value!==padded[i]).length;
  },0);
  function visit(x,y) {
    if(!rows[y]?.[x]) return;
    rows[y][x]=0;
    visit(x-1,y); visit(x+1,y); visit(x,y-1); visit(x,y+1);
  }
  if(cells.length) visit(cells[0]%4,Math.floor(cells[0]/4));
  return {cells, perimeter, connected:cells.length>0 && rows.flat().every(v=>v===0)};
}

function wrongRecord(q) {
  const n = q.figure.points.length;
  const length = Number(q.prompt.match(/(\d+)cm/)[1]);
  const values = {
    '꼭짓점': n, '둘레': n*length,
    '한 꼭짓점에서 그을 수 있는 대각선': n-3, '전체 대각선': diagonalCount(n),
    '한 꼭짓점에서 대각선을 모두 그어 나눈 삼각형': n-2,
  };
  const wrong = [];
  q.choices.forEach((line,i)=>{
    const [,label,number,unit] = line.match(/^(.+) (\d+)(cm|개)$/);
    assert.ok(label in values);
    assert.equal(unit,label==='둘레'?'cm':'개');
    if (Number(number)!==values[label]) wrong.push(i);
  });
  assert.equal(wrong.length,1,JSON.stringify(q.choices));
  return wrong[0];
}

const grids = Array.from({length:65536},(_,mask)=>classifyGrid(mask));
const cases = new Map();
let checked = 0;
function verify(q) {
  let correct = 0;
  function test(answer, expected) {
    const actual = gradeRecruitActivity(q,answer);
    if(actual!==expected) assert.fail(JSON.stringify({q,answer,expected,actual}));
    checked++;
    if(expected) correct++;
  }
  test([],false);
  if(q.kind==='split') {
    const targets = q.prompt.match(/[삼사오육칠팔구]각형/g).map(name=>polygonNames.indexOf(name));
    if(q.prompt.includes('두 개')) targets.push(targets[0]);
    assert.equal(targets.length,2);
    assert.equal(q.prompt.includes('금색'),q.anchor!==undefined);
    const vertices = indices(q.sides);
    for(const a of vertices) for(const b of vertices) {
      const arc = vertices.slice(a).concat(vertices.slice(0,a)).indexOf(b);
      const pieces = [arc+1,q.sides-arc+1].sort();
      const valid = q.anchor===undefined || a===q.anchor || b===q.anchor;
      test([a,b],valid && pieces.join()===targets.sort().join());
    }
  } else if(q.kind==='mosaic') {
    const [count,length] = q.prompt.match(/\d+/g).map(Number);
    for(const g of grids) test(g.cells, g.cells.length===count && g.connected && g.perimeter===length);
  } else if(q.kind==='mirror') {
    const vertical = q.prompt.includes('오른쪽');
    assert.equal(vertical,q.vertical);
    const open = indices(16).filter(i=>vertical ? i%4>=2 : i>=8);
    assert.ok(!q.source.some(i=>open.includes(i)));
    const image = q.source.map(i=>vertical ? [3,2,1,0][i%4]+i-i%4 : [12,8,4,0][Math.floor(i/4)]+i%4);
    for(let mask=0;mask<256;mask++){
      const picked = open.filter((_,i)=>mask & (1<<i));
      test(picked, picked.length===image.length && image.every(i=>picked.includes(i)));
    }
  } else if(q.kind==='audit') {
    const wrong = wrongRecord(q);
    for(const i of indices(3)) test([i],i===wrong);
  } else if(q.kind==='pair') {
    const length = Number(q.prompt.match(/(\d+)cm/)[1]);
    const costs = q.figures.map(f=>f.points.length*f.length);
    for(const a of indices(4)) for(const b of indices(4)) test([a,b],a!==b && costs[a]+costs[b]===length);
  } else if(q.kind==='order') {
    const descending = /긴 순서|많은 순서/.test(q.prompt);
    const values = q.figures.map(f=>{
      if(q.prompt.includes('대각선')) return diagonalCount(f.points.length);
      return q.prompt.includes('한 변이') ? f.length : f.points.length*f.length;
    });
    assert.equal(new Set(values).size,3);
    const precedes = (a,b)=>descending?values[a]>values[b]:values[a]<values[b];
    for(const a of indices(3)) for(const b of indices(3)) for(const c of indices(3)) {
      test([a,b,c],precedes(a,b)&&precedes(b,c));
    }
  }
  assert.ok(correct>0,'No solution for '+JSON.stringify(q));
}

// Full periods of the generators, factoring out rotations that preserve the task.
// Split anchor repeats every 10*lcm(7,9,4), audit uses 5,7,9,2, measurements 6,7.
for(const [kind,offset,period] of [['split',0,2520],['order',2,42],['audit',5,630],
  ['mosaic',6,12],['mirror',9,12],['pair',11,42]]) {
  const seen = new Set();
  for(let index=0;index<period;index++) {
    const q=createRecruitQuestion('spearman',index*13+offset).activity;
    assert.equal(q.kind,kind);
    const key=JSON.stringify([q.prompt,q.sides,q.anchor,q.source,q.choices,q.figure?.points.length,
      q.figures?.map(f=>[f.points.length,q.metric==='diagonals'?0:f.length])]);
    seen.add(key);
    verify(q);
  }
  cases.set(kind,seen.size);
}
console.log('PASS 독립 풀이 및 채점 비교',Object.fromEntries(cases),checked);
