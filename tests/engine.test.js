'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const E=require('../engine.js');
const main=require('../scenarios/checkout-and-dispatch.json');
const blind=require('../scenarios/unverified-recovery-point.json');
const clone=x=>JSON.parse(JSON.stringify(x));
const svc=(p,id)=>p.services.find(x=>x.id===id);
const baseline=()=>E.analyze(main).candidates[0];
const tiny=(jobs, services, crews=[{id:'crew',label:'Crew',lanes:1}])=>({version:1,id:'tiny',title:'Tiny case',summary:'Independent check of the toy schedule.',crews,jobs,services,options:[]});
const job=(id,minutes,after=[],crew='crew')=>({id,label:id,crew,minutes,after});
const service=(id,restoreJob,rto,weight=1)=>({id,label:id,restoreJob,rto,weight,rpo:null,backupAge:null});

test('fastest completion creates a worse missed target than the longer plan',()=>{
  const {protect,fastest}=baseline().plans;
  assert.equal(protect.makespan,120);
  assert.equal(fastest.makespan,90);
  assert.equal(svc(protect,'checkout').restoreMinute,60);
  assert.equal(svc(fastest,'checkout').restoreMinute,90);
  assert.equal(svc(protect,'dispatch').rtoStatus,'miss');
  assert.equal(svc(fastest,'dispatch').rtoStatus,'met');
  assert.equal(svc(protect,'checkout').rtoStatus,'met');
  assert.equal(svc(fastest,'checkout').rtoStatus,'miss');
});

test('recommends the 5-unit rehearsal and fresher backup, not the 6-unit crew upgrade',()=>{
  const r=E.analyze(main);
  const a=E.bestWithinBudget(r,5,'protect').candidate;
  assert.equal(a.cost,5);
  assert.deepEqual(a.optionIds,['checkout-rehearsal','fresh-snapshot']);
  assert.equal(a.plans.protect.unmet,0);
  assert.equal(a.plans.protect.unknown,0);
  assert.equal(svc(a.plans.protect,'checkout').restoreMinute,55);
  assert.equal(svc(a.plans.protect,'checkout').backupAge,10);
  assert.equal(svc(a.plans.protect,'dispatch').restoreMinute,115); // Inclusive RTO.
  assert(E.bestWithinBudget(r,4,'protect').candidate.plans.protect.unmet>0);
  assert(r.candidates.find(x=>x.optionIds.length===2&&x.optionIds.includes('app-lane')&&x.optionIds.includes('fresh-snapshot')).cost===6);
});

test('the standalone platform lane adds no modeled benefit in this fixture',()=>{
  const r=E.analyze(main);
  const a=r.candidates.find(x=>x.optionIds.length===1&&x.optionIds[0]==='platform-lane');
  for(const policy of E.POLICIES){
    const x=a.plans[policy], y=r.candidates[0].plans[policy];
    assert.equal(x.makespan,y.makespan);
    assert.equal(x.weightedNonPass,y.weightedNonPass);
    assert.equal(x.weightedLate,y.weightedLate);
  }
});

test('a backup-only intervention cannot alter schedule ordering or finish',()=>{
  const r=E.analyze(main);
  const c=r.candidates.find(x=>x.optionIds.length===1&&x.optionIds[0]==='fresh-snapshot');
  assert.deepEqual(c.plans.protect.jobs,r.candidates[0].plans.protect.jobs);
  assert.equal(svc(c.plans.protect,'checkout').rpoStatus,'met');
  assert.equal(svc(r.candidates[0].plans.protect,'checkout').rpoStatus,'miss');
});

test('unknown RPO is not green even when time targets are met',()=>{
  const r=E.analyze(blind);
  const p0=r.candidates[0].plans.protect, p1=r.candidates[1].plans.protect;
  assert.equal(p0.unmet,0);assert.equal(p0.unknown,1);
  assert.equal(svc(p0,'journal').rpoStatus,'unknown');
  assert.equal(svc(p0,'help').rpoStatus,'n/a');
  assert.equal(p0.makespan-p1.makespan,5);
  assert.equal(p1.unknown,1);
  assert.deepEqual(E.bestWithinBudget(r,3,'protect').candidate.optionIds,['backup-drill']);
  assert.equal(E.bestWithinBudget(r,3,'protect').candidate.plans.protect.unknown,0);
});

test('an exact recovery-point boundary is treated as met',()=>{
  const m=clone(main);m.services[0].backupAge=15;
  assert.equal(svc(E.analyze(m).candidates[0].plans.protect,'checkout').rpoStatus,'met');
});

test('can leave an available lane idle for a critical dependent job',()=>{
  const crews=[{id:'first',label:'First',lanes:1},{id:'crew',label:'Crew',lanes:1}];
  const m=tiny([job('prepare',2,[],'first'),job('routine',4),job('critical',1,['prepare'])],[service('important','critical',3,10)],crews);
  const {protect,fastest}=E.analyze(m).candidates[0].plans;
  assert.equal(protect.jobs.find(x=>x.id==='critical').start,2);
  assert.equal(protect.jobs.find(x=>x.id==='routine').start,3);
  assert.equal(fastest.jobs.find(x=>x.id==='routine').start,0);
  assert.equal(fastest.makespan,5);
  assert.equal(protect.makespan,7);
});

function verifyPlan(model,c,p){
  const inJob=new Map(model.jobs.map(x=>[x.id,x]));
  const planned=new Map(p.jobs.map(x=>[x.id,x]));
  const cap=new Map(c.crews.map(x=>[x.id,x.lanes]));
  assert.equal(planned.size,inJob.size);
  for(const j of p.jobs){
    assert(j.start>=0&&j.end-j.start===j.minutes&&j.lane>=1&&j.lane<=cap.get(j.crew));
    for(const dep of inJob.get(j.id).after)assert(planned.get(dep).end<=j.start);
    for(const b of p.jobs){
      if(j.id!==b.id&&j.crew===b.crew&&j.lane===b.lane)assert(j.end<=b.start||b.end<=j.start);
    }
  }
  assert.equal(p.makespan,Math.max(...p.jobs.map(j=>j.end)));
}

test('every bundled plan respects all dependencies and fixed crew capacity',()=>{
  for(const raw of [main,blind]){
    const r=E.analyze(raw);
    for(const c of r.candidates)for(const p of Object.values(c.plans))verifyPlan(raw,c,p);
  }
});

test('cyclic lane orderings are counted, rejected, and do not prevent valid results',()=>{
  const m=tiny([job('a',2),job('b',2,['a']),job('c',1,['b'])],[service('one','c',5)]);
  const r=E.analyze(m);
  assert.equal(r.stats.layouts,6);assert.equal(r.stats.feasible,1);
  assert.equal(r.candidates[0].plans.protect.makespan,5);
});

test('interchangeable lane orderings are not counted twice',()=>{
  const m=tiny([job('a',1),job('b',2),job('c',3)],[service('one','c',3)],[{id:'crew',label:'Crew',lanes:3}]);
  const r=E.analyze(m);
  // 6 serial layouts, 6 two-lane layouts, 1 three-lane layout.
  assert.equal(r.stats.layouts,13);
  assert.equal(r.candidates[0].plans.fastest.makespan,3);
});

function compare(a,b){
  for(let i=0;i<a.length;i++){if(a[i]!==b[i])return a[i]-b[i];}return 0;
}
function bruteForce(m){
  // Independent oracle: enumerate each job's integer start, with no lane assignments.
  // The per-minute capacity check permits exactly the interval sets that fit identical lanes.
  const H=m.jobs.reduce((s,j)=>s+j.minutes,0), best={};
  const slots=Object.create(null);
  const ends=Object.create(null), max=new Map(m.crews.map(c=>[c.id,c.lanes]));
  function walk(i){
    if(i<m.jobs.length){
      const j=m.jobs[i];
      for(let start=0;start<=H-j.minutes;start++){
        slots[j.id]=start;ends[j.id]=start+j.minutes;walk(i+1);
      }
      return;
    }
    if(m.jobs.some(j=>j.after.some(a=>ends[a]>slots[j.id])))return;
    for(const [id,limit] of max)for(let t=0;t<H;t++){
      if(m.jobs.filter(j=>j.crew===id&&slots[j.id]<=t&&ends[j.id]>t).length>limit)return;
    }
    const finish=Math.max(...m.jobs.map(j=>ends[j.id]));
    let miss=0, late=0;
    for(const s of m.services){
      const over=Math.max(0,ends[s.restoreJob]-s.rto);
      if(over)miss+=s.weight;
      late+=over*s.weight;
    }
    const scores={protect:[miss,late,finish],fastest:[finish,miss,late]};
    for(const [p,score] of Object.entries(scores))if(!best[p]||compare(score,best[p])<0)best[p]=score;
  }
  walk(0);return best;
}
test('both objectives match an independent exhaustive start-minute oracle',()=>{
  for(let seed=0;seed<18;seed++){
    const crews=[{id:'crew',label:'Crew',lanes:1+(seed%3)},{id:'other',label:'Other',lanes:1}];
    const jobs=[job('a',1+seed%3),job('b',1+(seed+1)%3,seed%3===0?['a']:[],seed%2?'other':'crew'),
      job('c',1+(seed+2)%3,seed%2?['a']:['b'],'crew'),job('d',2,seed%4===0?['a','b']:seed%4===1?['c']:[],seed%2?'crew':'other')];
    const m=tiny(jobs,[service('quick','c',2+seed%4,5),service('other','d',3+seed%3,2)],crews);
    const o=bruteForce(m), r=E.analyze(m).candidates[0].plans;
    const p=r.protect, f=r.fastest;
    assert.deepEqual([p.weightedNonPass,p.weightedLate,p.makespan],o.protect,'target-first seed '+seed);
    assert.deepEqual([f.makespan,f.weightedNonPass,f.weightedLate],o.fastest,'fastest seed '+seed);
  }
});

test('zero budget only permits the baseline; bad budgets and policy names fail',()=>{
  const a=E.analyze(main), b=E.bestWithinBudget(a,0,'protect');
  assert.equal(b.affordable,1);assert.equal(b.candidate.mask,0);
  assert.throws(()=>E.bestWithinBudget(a,-1,'protect'),/budget/);
  assert.throws(()=>E.bestWithinBudget(a,1,'wrong'),/policy/);
});

test('invalid dependencies and cycles are rejected',()=>{
  for(const [path,pat] of [[['missing'],/unknown prerequisite/],[['auth-core'],/self dependency/],[['order-store'],/cycle/]]){
    const m=clone(main);m.jobs[0].after=path;assert.throws(()=>E.validate(m),pat);
  }
});
test('strict scenario input rejects unknown keys, missing fields and duplicate jobs',()=>{
  const m=clone(main);m.extra='field';assert.throws(()=>E.validate(m),/unexpected field/);delete m.extra;
  delete m.jobs[0].minutes;assert.throws(()=>E.validate(m),/missing field minutes/);
  const q=clone(main);q.jobs[5].id=q.jobs[0].id;assert.throws(()=>E.validate(q),/duplicate IDs/);
});
test('invalid costs, crew references, duplicate effects and worsening options fail closed',()=>{
  const m=clone(main);m.options[0].cost=0;assert.throws(()=>E.validate(m),/cost/);
  const c=clone(main);c.jobs[0].crew='missing';assert.throws(()=>E.validate(c),/unknown crew/);
  const d=clone(main);d.options[1].effect={...d.options[0].effect};assert.throws(()=>E.validate(d),/duplicate/);
  const b=clone(main);b.options[3].effect.value=45;assert.throws(()=>E.validate(b),/age must decrease/);
});
test('caps exact search work before allocating oversized layouts',()=>{
  const m=tiny(Array.from({length:8},(_,i)=>job('j'+i,1)),[service('one','j7',5)],[{id:'crew',label:'Crew',lanes:3}]);
  assert.throws(()=>E.analyze(m),/lane layouts; limit/);
});
test('analysis is deterministic and does not mutate the imported scenario',()=>{
  const m=clone(main), json=JSON.stringify(m);
  const a=E.analyze(m), b=E.analyze(m);
  assert.deepEqual(a,b);assert.equal(JSON.stringify(m),json);
});

test('duration stress exposes the budget-5 plan with no dispatch margin',()=>{
  const base=E.bestWithinBudget(E.analyze(main),5,'protect').candidate.plans.protect;
  const stressed=E.bestWithinBudget(E.analyze(main,10),5,'protect').candidate.plans.protect;
  assert.equal(base.unmet,0);assert.equal(stressed.unmet,1);
  assert.equal(svc(stressed,'dispatch').restoreMinute,132);
  assert.equal(svc(stressed,'dispatch').late,17);
  assert.equal(svc(stressed,'checkout').backupAge,10);
  assert.equal(stressed.jobs.find(j=>j.id==='checkout-app').minutes,6); // 5*1.10 rounds up.
});
test('dependency floor separates an impossible RTO from waiting for a crew',()=>{
  const run=E.analyze(main,25), c=E.bestWithinBudget(run,5,'protect').candidate;
  const checkout=svc(c.plans.protect,'checkout');
  assert.equal(checkout.earliestWithoutCrewWait,70);assert.equal(checkout.rto,65);
  assert(checkout.earliestWithoutCrewWait>checkout.rto);
  const f=svc(E.analyze(main).candidates[0].plans.fastest,'checkout');
  assert.equal(f.earliestWithoutCrewWait,60);assert.equal(f.restoreMinute,90);
});
test('invalid stress values are rejected, with no mutation of the input',()=>{
  const m=clone(main);
  assert.throws(()=>E.analyze(m,51),/duration stress/);
  assert.throws(()=>E.analyze(m,1.5),/duration stress/);
  assert.equal(m.jobs[0].minutes,30);
});
