/* Recovery Flight Plan: exact, offline scheduling for small tabletop scenarios. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RecoveryEngine = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const LIMITS = Object.freeze({jobs: 8, crews: 4, services: 6, options: 5, layouts: 180000});
  const POLICIES = Object.freeze(['protect', 'fastest']);
  const ID = /^[a-z][a-z0-9-]{0,31}$/;

  function error(path, message) { throw new Error(path + ': ' + message); }
  function shape(value, keys, path) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) error(path, 'must be an object');
    for (const key of Object.keys(value)) {
      if (!keys.includes(key)) error(path, 'unexpected field ' + key);
    }
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) error(path, 'missing field ' + key);
    }
  }
  function list(input, min, max, path) {
    if (!Array.isArray(input) || input.length < min || input.length > max) {
      error(path, 'must contain ' + min + ' to ' + max + ' items');
    }
    return input;
  }
  function id(raw, path) {
    if (typeof raw !== 'string' || !ID.test(raw)) error(path, 'use a lowercase ID (letters, digits or hyphens)');
    return raw;
  }
  function text(raw, max, path) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > max || /[\u0000-\u001f\u007f]/.test(raw)) {
      error(path, 'must be 1 to ' + max + ' printable characters on one line');
    }
    return raw.trim();
  }
  function integer(raw, lo, hi, path) {
    if (!Number.isInteger(raw) || raw < lo || raw > hi) error(path, 'must be an integer from ' + lo + ' to ' + hi);
    return raw;
  }
  function distinct(items, key, path) {
    if (new Set(items.map(key)).size !== items.length) error(path, 'duplicate IDs or effects');
  }
  function acyclic(jobs) {
    const seen = new Set();
    while (seen.size < jobs.length) {
      const next = jobs.find(j => !seen.has(j.id) && j.after.every(k => seen.has(k)));
      if (!next) return false;
      seen.add(next.id);
    }
    return true;
  }

  function validate(raw) {
    shape(raw, ['version','id','title','summary','crews','jobs','services','options'], 'scenario');
    integer(raw.version, 1, 1, 'version');
    const crews = list(raw.crews, 1, LIMITS.crews, 'crews').map((x, i) => {
      const p = 'crews[' + i + ']';
      shape(x, ['id','label','lanes'], p);
      return {id:id(x.id,p+'.id'), label:text(x.label,55,p+'.label'), lanes:integer(x.lanes,1,3,p+'.lanes')};
    });
    distinct(crews, x=>x.id, 'crews');
    const crewBy = new Map(crews.map(x=>[x.id,x]));
    const jobs = list(raw.jobs, 1, LIMITS.jobs, 'jobs').map((x, i) => {
      const p = 'jobs[' + i + ']';
      shape(x, ['id','label','crew','minutes','after'], p);
      const key = id(x.id,p+'.id');
      if (!crewBy.has(x.crew)) error(p+'.crew','unknown crew');
      const after = list(x.after,0,LIMITS.jobs-1,p+'.after').map(y=>id(y,p+'.after'));
      if (new Set(after).size !== after.length || after.includes(key)) error(p+'.after','duplicate or self dependency');
      return {id:key,label:text(x.label,64,p+'.label'),crew:x.crew,minutes:integer(x.minutes,1,180,p+'.minutes'),after};
    });
    distinct(jobs,x=>x.id,'jobs');
    const jobBy = new Map(jobs.map(x=>[x.id,x]));
    for (const j of jobs) for (const dep of j.after) {
      if (!jobBy.has(dep)) error('job '+j.id, 'unknown prerequisite '+dep);
    }
    if (!acyclic(jobs)) error('jobs', 'dependency cycle');
    const services = list(raw.services,1,LIMITS.services,'services').map((x,i)=>{
      const p='services[' + i + ']';
      shape(x,['id','label','restoreJob','weight','rto','rpo','backupAge'],p);
      if (!jobBy.has(x.restoreJob)) error(p+'.restoreJob','unknown job');
      const rpo=x.rpo===null?null:integer(x.rpo,0,1440,p+'.rpo');
      const backupAge=x.backupAge===null?null:integer(x.backupAge,0,1440,p+'.backupAge');
      if(rpo===null && backupAge!==null)error(p+'.backupAge','must be null when there is no RPO target');
      return {id:id(x.id,p+'.id'),label:text(x.label,55,p+'.label'),restoreJob:x.restoreJob,
        weight:integer(x.weight,1,20,p+'.weight'),rto:integer(x.rto,1,1440,p+'.rto'),rpo,backupAge};
    });
    distinct(services,x=>x.id,'services');
    const svcBy=new Map(services.map(x=>[x.id,x]));
    const options=list(raw.options,0,LIMITS.options,'options').map((x,i)=>{
      const p='options[' + i + ']';
      shape(x,['id','label','description','cost','effect'],p);
      shape(x.effect,['kind','target','value'],p+'.effect');
      const {kind,target,value}=x.effect;
      if (kind==='lanes') {
        if (!crewBy.has(target)) error(p+'.effect','unknown crew');
        integer(value,1,3,p+'.effect.value');
        if (value<=crewBy.get(target).lanes)error(p+'.effect','lane count must increase');
      } else if(kind==='duration') {
        if(!jobBy.has(target))error(p+'.effect','unknown job');
        integer(value,1,180,p+'.effect.value');
        if(value>=jobBy.get(target).minutes)error(p+'.effect','duration must decrease');
      } else if(kind==='backup') {
        const svc=svcBy.get(target);
        if(!svc || svc.rpo===null)error(p+'.effect','requires an existing service with an RPO');
        integer(value,0,1440,p+'.effect.value');
        if(svc.backupAge!==null&&value>=svc.backupAge)error(p+'.effect','backup age must decrease');
      } else error(p+'.effect','kind must be lanes, duration, or backup');
      return {id:id(x.id,p+'.id'),label:text(x.label,75,p+'.label'),description:text(x.description,230,p+'.description'),
        cost:integer(x.cost,1,20,p+'.cost'),effect:{kind,target,value}};
    });
    distinct(options,x=>x.id,'options');
    distinct(options,x=>x.effect.kind+':'+x.effect.target,'options');
    return {version:1,id:id(raw.id,'id'),title:text(raw.title,90,'title'),summary:text(raw.summary,300,'summary'),crews,jobs,services,options};
  }

  function materialize(model, options, stress) {
    const crews=model.crews.map(x=>({...x})), jobs=model.jobs.map(x=>({...x})), services=model.services.map(x=>({...x}));
    for (const opt of options) {
      const {kind,target,value}=opt.effect;
      if(kind==='lanes')crews.find(x=>x.id===target).lanes=value;
      else if(kind==='duration')jobs.find(x=>x.id===target).minutes=value;
      else services.find(x=>x.id===target).backupAge=value;
    }
    for(const job of jobs)job.minutes=Math.floor((job.minutes*(100+stress)+99)/100);
    return {crews,jobs,services};
  }
  const fact = n => Array.from({length:n},(_,i)=>i+1).reduce((a,b)=>a*b,1);
  const choose = (n,k) => fact(n)/(fact(k)*fact(n-k));
  function crewCount(n,lanes) {
    if (!n) return 1;
    let count=0;
    for(let k=1;k<=Math.min(lanes,n);k++)count+=fact(n)*choose(n-1,k-1)/fact(k);
    return count;
  }
  function orderCount(spec) {
    return spec.crews.reduce((p,c)=>p*crewCount(spec.jobs.filter(j=>j.crew===c.id).length,c.lanes),1);
  }
  function* perms(items) {
    if (!items.length) { yield []; return; }
    for (let i=0;i<items.length;i++) {
      const remaining=items.slice(0,i).concat(items.slice(i+1));
      for (const p of perms(remaining)) yield [items[i],...p];
    }
  }
  function* splitCanonical(seq, parts, start=0, lastFirst=-1) {
    if (seq[start]<=lastFirst) return;
    if (parts===1) { yield [seq.slice(start)]; return; }
    for(let end=start+1;end<=seq.length-(parts-1);end++){
      for(const rest of splitCanonical(seq,parts-1,end,seq[start]))yield [seq.slice(start,end),...rest];
    }
  }
  function layouts(jobs, lanes) {
    if(!jobs.length)return [[]];
    const result=[];
    for(const p of perms(jobs)){
      for(let k=1;k<=Math.min(lanes,p.length);k++) {
        for(const a of splitCanonical(p,k))result.push(a);
      }
    }
    return result;
  }
  function compare(a,b){
    for(let i=0;i<Math.min(a.length,b.length);i++){
      if(a[i]<b[i])return -1;
      if(a[i]>b[i])return 1;
    }
    return a.length-b.length;
  }

  function solve(spec) {
    const jobs=spec.jobs.slice().sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0), n=jobs.length;
    const jobNum=new Map(jobs.map((j,i)=>[j.id,i]));
    const serviceTargets=spec.services.map(s=>[jobNum.get(s.restoreJob),s.rto,s.weight]);
    const baseSucc=Array.from({length:n},()=>[]);
    const baseIndeg=Array(n).fill(0);
    for (let i=0;i<n;i++) for (const dep of jobs[i].after) {
      baseSucc[jobNum.get(dep)].push(i);
      baseIndeg[i]++;
    }
    const all=spec.crews.map(crew=>layouts(jobs.flatMap((j,i)=>j.crew===crew.id?[i]:[]),crew.lanes));
    const selected=[];
    let evaluated=0, feasible=0;
    const best={};
    function check() {
      evaluated++;
      const succ=baseSucc.map(x=>x.slice()), indeg=baseIndeg.slice();
      const laneNum=Array(n).fill(0);
      for(const group of selected)group.forEach((row,l)=>{
        row.forEach((i,ix)=>{
          laneNum[i]=l+1;
          if(ix&&!succ[row[ix-1]].includes(i)) {
            succ[row[ix-1]].push(i); indeg[i]++;
          }
        });
      });
      const ready=[], start=Array(n).fill(0), end=Array(n).fill(0);
      for(let j=0;j<n;j++)if(indeg[j]===0)ready.push(j);
      for(let pos=0;pos<ready.length;pos++){
        const j=ready[pos]; end[j]=start[j]+jobs[j].minutes;
        for(const child of succ[j]){
          if(end[j]>start[child])start[child]=end[j];
          if(--indeg[child]===0)ready.push(child);
        }
      }
      if(ready.length!==n)return; // The proposed lane orders conflict with prerequisites.
      feasible++;
      const makespan=Math.max(...end);
      let missed=0, weightedLate=0;
      for(const [j,rto,weight] of serviceTargets){
        const late=Math.max(0,end[j]-rto);
        if(late)missed+=weight;
        weightedLate+=weight*late;
      }
      const primary={protect:[missed,weightedLate,makespan],fastest:[makespan,missed,weightedLate]};
      for(const policy of POLICIES){
        const score=primary[policy].concat(start,laneNum);
        if(!best[policy]||compare(score,best[policy].score)<0){
          best[policy]={score,makespan,
            jobs:jobs.map((j,i)=>({id:j.id,label:j.label,crew:j.crew,lane:laneNum[i],minutes:j.minutes,after:j.after.slice(),start:start[i],end:end[i]})),
          };
        }
      }
    }
    function combine(i){
      if(i===all.length) { check(); return; }
      for(const choice of all[i]){selected.push(choice);combine(i+1);selected.pop();}
    }
    combine(0);
    if(!feasible||evaluated!==orderCount(spec))throw Error('Internal error: incomplete schedule enumeration');
    return {best,evaluated,feasible};
  }

  function dependencyFloor(jobs) {
    const input=new Map(jobs.map(j=>[j.id,j])), memo=new Map();
    function finish(id){
      if(memo.has(id))return memo.get(id);
      const j=input.get(id), minute=j.minutes+Math.max(0,...j.after.map(finish));
      memo.set(id,minute);
      return minute;
    }
    for(const j of jobs)finish(j.id);
    return memo;
  }
  function planWithTargets(plan, services, floors) {
    const ends=new Map(plan.jobs.map(j=>[j.id,j.end]));
    let weightedNonPass=0, weightedLate=0, unmet=0, unknown=0;
    const decisions=services.map(s=>{
      const restoreMinute=ends.get(s.restoreJob), late=Math.max(0,restoreMinute-s.rto);
      const rtoStatus=late?'miss':'met';
      const rpoStatus=s.rpo===null?'n/a':s.backupAge===null?'unknown':s.backupAge>s.rpo?'miss':'met';
      if(late){unmet++; weightedNonPass+=s.weight; weightedLate+=s.weight*late;}
      if(rpoStatus==='miss'){unmet++;weightedNonPass+=s.weight;}
      if(rpoStatus==='unknown'){unknown++;weightedNonPass+=s.weight;}
      const earliestWithoutCrewWait=floors.get(s.restoreJob);
      return {...s,restoreMinute,earliestWithoutCrewWait,late,rtoStatus,rpoStatus};
    });
    return {makespan:plan.makespan,jobs:plan.jobs,services:decisions,weightedNonPass,weightedLate,unmet,unknown};
  }

  function analyze(raw, stressedBy=0) {
    const scenario=validate(raw);
    const stress=integer(stressedBy,0,50,'duration stress');
    const proposed=[], cache=new Map(), unique=new Map();
    for(let mask=0;mask<(1<<scenario.options.length);mask++){
      const options=scenario.options.filter((_,i)=>mask&(1<<i));
      const spec=materialize(scenario,options,stress);
      const key=JSON.stringify([spec.crews.map(x=>x.lanes),spec.jobs.map(x=>x.minutes)]);
      unique.set(key,spec);
      proposed.push({mask, options, cost:options.reduce((s,x)=>s+x.cost,0), spec,key});
    }
    const count=Array.from(unique.values()).reduce((s,sp)=>s+orderCount(sp),0);
    if(count>LIMITS.layouts)error('scenario','requires '+count+' lane layouts; limit is '+LIMITS.layouts+'. Reduce jobs sharing one crew, lane counts, or interventions.');
    for(const [key,spec] of unique)cache.set(key,solve(spec));
    const candidates=proposed.map(({mask,options,cost,spec,key})=>{
      const result=cache.get(key);
      const floors=dependencyFloor(spec.jobs);
      return {mask,cost,optionIds:options.map(s=>s.id),crews:spec.crews,
        layouts:result.evaluated,feasible:result.feasible,
        plans:Object.fromEntries(POLICIES.map(p=>[p,planWithTargets(result.best[p],spec.services,floors)]))};
    });
    return {scenario,stress,candidates,stats:{bundles:candidates.length,uniqueScheduleModels:unique.size,layouts:count,
      feasible:Array.from(cache.values()).reduce((s,r)=>s+r.feasible,0)}};
  }

  function bestWithinBudget(result, budget, policy) {
    integer(budget,0,100,'budget');
    if(!POLICIES.includes(policy))error('policy','must be protect or fastest');
    let best=null, bs=null, affordable=0;
    for(const c of result.candidates){
      if(c.cost>budget)continue;
      affordable++;
      const p=c.plans[policy];
      const s=[p.weightedNonPass,p.weightedLate,c.cost,p.makespan,c.mask];
      if(!best||compare(s,bs)<0){best=c;bs=s;}
    }
    return {candidate:best,affordable};
  }

  return Object.freeze({LIMITS,POLICIES,validate,analyze,bestWithinBudget});
});
