import assert from 'node:assert/strict';
import { BattleTimeline, moveGuestUnit, shotProgress, packSnapshot, unpackSnapshot, visibleStrip, canStream } from '../src/game/battleNet.ts';

const unit = {id: 307, team: 'enemy', unitClass: 'cavalry', x: 3300.8, y: 190.3,
  vx: -112, vy: 5, hp: 17.2, maxHp: 24, aimX: -0.89, aimY: 0.12,
  inCombat: true, windupTimer: 0.15, strikeTimer: 0.23, recoilTimer: 0.48, deployTimer: 0.88,
  deployed: true, hitFlash: 0.11, dying: true, deathTimer: 0.42, deathDir: -1, stridePhase: 2.48 };
const arrow = {id:15,team:'ally',kind:'arrow',sourceClass:'longbow',guardSlot:0,startX:212,startY:135,
  targetX:410,targetY:203,t:0.25,arcHeight:23,duration:0.5,targetId:307};
const snap = {seq: 3,timeMs: 100, units:[unit,{...unit,id:389,team:'ally',dying:false,deployed:false,inCombat:false}],
  projectiles:[arrow, {...arrow,id:17,team:'enemy',kind:'cannonball',targetId:307,guardSlot:4,sourceClass:'artillery',duration:0.94},
    {...arrow,id:16,team:'enemy',kind:'cannonball',targetId:-2,guardSlot:undefined,sourceClass:'artillery',duration:1.256}],
  hostBreak:0,guestBreak:0,goalBreak:5,hostWallHp:91,hostWallMaxHp:160,guestWallHp:86,guestWallMaxHp:160,
  hostScore:498,guestScore:300,hostCount:1,guestCount:1,banner:'검병 출격!'};
assert.deepEqual(unpackSnapshot(packSnapshot(snap)),snap);
assert.ok(!canStream(65536) && canStream(0));
const line = new BattleTimeline();
const feed = (ms, at) => line.push({...snap,seq:ms+1,timeMs:ms},at);
feed(0,0);
let last = -100;
let at=0;
for (;at<1600;at+=10) {
  if (at===210) {feed(100,at); feed(150,at); feed(200,at); feed(100,at);}
  if (at===50 || (at>210 && at%50===0 && at<1000)) feed(at,at);
  const frame=line.sample(at);
  assert.ok(frame.time >= last);
  if (at) assert.ok(frame.time-last <= 13, 'burst should not jump');
  last=frame.time;
}
assert.ok(last<=1050 && last>=950, 'prediction stops when packets stop');
feed(1600,at);
assert.equal(line.sample(at).current.timeMs,1600);
// A long host frame advances its simulation by only 50ms. Regular packets
// after that stall must not keep running into the prediction limit.
const slow = new BattleTimeline();
slow.push({...snap,seq:1,timeMs:0},0);
slow.sample(0);
let previous = 0;
for (let i=1;i<=90;i++) {
  const now = 270+i*50/3;
  if (i%3===0) slow.push({...snap,seq:1+i/3,timeMs:i*50/3},now);
  const {time} = slow.sample(now);
  if (i>30) assert.ok(Math.abs(time-previous-50/3)<1, 'steady pace after host frame stall');
  previous=time;
}

const motion = new BattleTimeline();
const runner = {...unit, x: 100, y: 200, vx: 112, vy: 0, dying: false, inCombat: false, deployTimer: 0};
motion.push({...snap, timeMs: 0, units:[runner]}, 0);
motion.push({...snap, seq: 4, timeMs: 50, units:[{...unit,id:77}, {...runner,x:105.6}],
  projectiles:[{...arrow,t:0.35}]}, 50);
const halfway = motion.sample(90);
const display = {x:100, y:200};
moveGuestUnit(display, runner, halfway, 1/60);
assert.equal(display.x, 102.8);
assert.equal(shotProgress(0.25, arrow, halfway), 0.3);
assert.equal(shotProgress(0.33, arrow, halfway), 0.33);
const missing = motion.sample(700);
assert.equal(missing.ahead, 0.08);
assert.equal(shotProgress(0.94, {...arrow,id:100,t:0.94}, missing), 1);
motion.push({...snap,seq:19,timeMs:800,units:[{...runner,x:189.6}]},800);
const resumed = motion.sample(800);
moveGuestUnit(display, resumed.current.units[0], resumed, 1/60);
assert.equal(display.x, 106.8, 'catch up without warping to the new position');

for(const width of [302,372,922]) {
  for(const x of [0,121,1250,3640-width]) {
    const strip=visibleStrip(3640,width,x);
    assert.ok(strip.left<=x && strip.left+strip.width>=x+width);
    assert.ok(strip.width <= width+256 && strip.left+strip.width<=3640);
  }
}
console.log('PASS 대결 전송 복원, 지연·역순·몰아받기·통신 공백, 전장 표시 영역');
