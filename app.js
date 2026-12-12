(function (D, E) {
  'use strict';
  const get = id => D.getElementById(id);
  const all = selector => Array.from(D.querySelectorAll(selector));
  const set = (id, value) => {get(id).textContent=value;};
  const svgNS = 'http://www.w3.org/2000/svg';
  const colors=['#a7d9a9','#91bbff','#f5ba8c','#e8bbff'];
  const statusName={met:'Met',miss:'Missed',unknown:'Unknown','n/a':'N/A'};
  const state={data:null, policy:'protect', budget:5, mask:0, minute:0, timer:null, button:null, chart:null};
  let scenarios=[];
  const optionInputs=new Map();

  function dom(tag, txt, attrs={}){
    const el=D.createElement(tag);
    if(txt!==undefined&&txt!==null)el.textContent=txt;
    for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
    return el;
  }
  function svg(tag, attrs={}, txt=null){
    const el=D.createElementNS(svgNS,tag);
    for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
    if(txt!==null)el.textContent=txt;
    return el;
  }
  function namedOptions(candidate) {
    return candidate.optionIds.length ? candidate.optionIds.map(id=>state.data.scenario.options.find(o=>o.id===id).label) : [];
  }
  function selected(){
    const c=state.data.candidates[state.mask];
    return {c, p:c.plans[state.policy]};
  }

  function stop(){
    if(state.timer!==null) clearInterval(state.timer);
    state.timer=null;set('play','Play');
    get('play').setAttribute('aria-pressed','false');
  }
  function renderOptionList(){
    const box=get('options');box.replaceChildren();optionInputs.clear();
    state.data.scenario.options.forEach((o,i)=>{
      const label=dom('label',null,{class:'option'});
      const check=dom('input',null,{type:'checkbox'});
      const copy=dom('span');
      copy.append(dom('strong',o.label),dom('small',o.description));
      label.append(check,copy,dom('b',o.cost+' u',{'aria-label':o.cost+' units'}));
      check.addEventListener('change',()=>{
        const bit=1<<i;
        state.mask=check.checked?state.mask|bit:state.mask&~bit;
        render();
      });
      optionInputs.set(i,check);box.append(label);
    });
    if(!optionInputs.size)box.append(dom('p','This scenario has no predefined interventions.',{class:'subtle'}));
  }
  function activate(index, prepared){
    const result=prepared||E.analyze(scenarios[index]);
    stop();
    state.data=result;state.policy='protect';state.mask=0;state.minute=0;
    get('stress').value='0';
    const max=result.candidates.at(-1).cost;
    state.budget=Math.min(result.scenario.id==='unverified-recovery-point'?3:5,max);
    get('budget').max=max;get('budget').disabled=max===0;
    for(const p of all('input[name="policy"]'))p.checked=p.value===state.policy;
    set('case-title',result.scenario.title);set('case-summary',result.scenario.summary);
    renderOptionList();
    get('scenario-select').value=String(index);
    alert('');
    render();
  }
  function alert(message){
    const el=get('problem');el.textContent=message;el.hidden=!message;
  }
  function badge(status){
    return dom('span',statusName[status],{class:'status '+(status==='n/a'?'na':status)});
  }
  function renderServices(plan){
    const body=get('services');body.replaceChildren();
    for(const s of plan.services){
      const row=dom('tr');
      const name=dom('th',s.label,{scope:'row'});
      name.append(dom('small','Priority '+s.weight));
      const timing=dom('td');
      timing.append(dom('span',s.restoreMinute+' min / '+s.rto+' min',{class:'nowrap'}),badge(s.rtoStatus));
      if(s.late) {
        timing.append(dom('small',s.late+' min late · '+s.earliestWithoutCrewWait+' min with no crew wait'));
        if(s.earliestWithoutCrewWait>s.rto)timing.append(dom('small','Prerequisites alone exceed the target.'));
      }
      const backup=dom('td');
      if(s.rpo===null) {
        backup.append(badge('n/a'));backup.append(dom('small','No data-loss target'));
      }else if(s.backupAge===null){
        backup.append(dom('span','No verified point'),badge('unknown'));
        backup.append(dom('small','Target: '+s.rpo+' min'));
      }else {
        backup.append(dom('span',s.backupAge+' min / '+s.rpo+' min',{class:'nowrap'}),badge(s.rpoStatus));
        if(s.rpoStatus==='miss')backup.append(dom('small',(s.backupAge-s.rpo)+' min older than target'));
      }
      row.append(name,timing,backup);body.append(row);
    }
  }
  function insight(c,p){
    const alt=c.plans[state.policy==='protect'?'fastest':'protect'];
    const baseline=state.data.candidates[0].plans[state.policy];
    if(c.cost>state.budget)return 'The selected interventions cost '+c.cost+' units and exceed the '+state.budget+'-unit budget. The recommendation stays within budget.';
    const impossible=p.services.find(s=>s.earliestWithoutCrewWait>s.rto);
    if(impossible)return impossible.label+' needs at least '+impossible.earliestWithoutCrewWait+' minutes of prerequisite work even with no crew wait. Adding staff alone cannot reach its '+impossible.rto+'-minute target in this model.';
    if(state.data.stress>0&&p.unmet){
      const targets=p.services.filter(s=>s.rtoStatus==='miss').map(s=>s.label);
      if(targets.length)return 'With tasks '+state.data.stress+'% longer, the time target is missed for '+targets.join(', ')+'. Compare the recommendation at the same budget before assuming the plan has enough margin.';
    }
    const newlyLate=alt.services.filter(s=>s.rtoStatus==='miss'&&p.services.find(x=>x.id===s.id).rtoStatus==='met');
    const saved=alt.services.filter(s=>s.rtoStatus==='met'&&p.services.find(x=>x.id===s.id).rtoStatus==='miss');
    if(c.mask===0&&state.policy==='protect'&&alt.makespan<p.makespan&&newlyLate.length){
      return 'Finishing every task '+(p.makespan-alt.makespan)+' minutes sooner would miss the time target for '+newlyLate.map(s=>s.label).join(', ')+'.';
    }
    if(c.mask===0&&state.policy==='fastest'&&alt.makespan>p.makespan&&saved.length){
      return 'This schedule finishes '+(alt.makespan-p.makespan)+' minutes sooner, but misses a time target that the target-first plan meets: '+saved.map(s=>s.label).join(', ')+'.';
    }
    if(p.unknown){
      return p.services.filter(s=>s.rpoStatus==='unknown').map(s=>s.label).join(', ')+' has no verified recovery point in these inputs. A faster schedule cannot establish data recovery.';
    }
    if(c.mask!==0&&p.weightedNonPass===baseline.weightedNonPass&&p.weightedLate===baseline.weightedLate) {
      return 'This bundle does not improve the priority-weighted target results compared with the no-investment plan on the same policy.';
    }
    if(p.unmet===0){
      return 'All modeled recovery targets are met. The data-loss checks still depend on the input assumption that the stated backup is recoverable.';
    }
    const missedBackups=p.services.filter(s=>s.rpoStatus==='miss').map(s=>s.label);
    if(missedBackups.length)return 'Backup age is outside the target for '+missedBackups.join(', ')+'. Changing task order alone does not make a backup fresher.';
    return 'The remaining time targets are missed on this plan. Check the prerequisites and which specialists are booked in the timeline.';
  }

  function renderChart(candidate,plan){
    const target=get('chart');target.replaceChildren();
    const width=900,left=142,right=24,span=width-left-right, row=40, top=30;
    const rowInfo=[];
    for(const [i,c] of candidate.crews.entries()){
      for(let lane=1;lane<=c.lanes;lane++)rowInfo.push({crew:c.id,lane,label:c.label+' · '+lane,color:colors[i]});
    }
    const max=Math.max(30,plan.makespan);
    const tick=max>270?60:max>120?30:15;
    const maxAxis=Math.ceil(max/tick)*tick;
    const px=v=>left+v/maxAxis*span;
    const height=top+rowInfo.length*row+11;
    const graphic=svg('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-labelledby':'gantt-title gantt-desc'});
    graphic.append(svg('title',{id:'gantt-title'},'Recovery schedule by specialist lane'),
      svg('desc',{id:'gantt-desc'},'Read the schedule table below the chart for exact job start, end, team and dependency values.'));
    for(let v=0;v<=maxAxis;v+=tick){
      graphic.append(svg('line',{x1:px(v),x2:px(v),y1:21,y2:height-9,class:'timeline-grid'}),
        svg('text',{x:px(v),y:15,'text-anchor':v===maxAxis?'end':v===0?'start':'middle',class:'timeline-axis'},v+'m'));
    }
    const bars=[];
    for(const [i,l] of rowInfo.entries()){
      const y=top+i*row;
      graphic.append(svg('text',{x:10,y:y+19,class:'timeline-label'},l.label.length>22?l.label.slice(0,21)+'…':l.label),
        svg('line',{x1:left,x2:width-right,y1:y+29,y2:y+29,class:'timeline-grid'}));
      for(const j of plan.jobs.filter(j=>j.crew===l.crew&&j.lane===l.lane)){
        const x=px(j.start),w=px(j.end)-x;
        const r=svg('rect',{x,y:y+1,width:Math.max(1,w),height:23,rx:4,fill:l.color,class:'timeline-task'});
        const group=svg('g');
        group.append(svg('title',{},j.label+' | '+j.start+'–'+j.end+' min | '+l.label),r);
        if(w>37){
          const maxchars=Math.max(2,Math.floor((w-8)/5.8));
          group.append(svg('text',{x:x+5,y:y+16,class:'timeline-bar-label'},j.label.length>maxchars?j.label.slice(0,maxchars-1)+'…':j.label));
        }
        graphic.append(group);bars.push({frame:r,job:j});
      }
    }
    const line=svg('line',{x1:px(0),x2:px(0),y1:23,y2:height-8,class:'timeline-line'});
    graphic.append(line);target.append(graphic);
    state.chart={px,line,bars};
    const labels=new Map(plan.jobs.map(j=>[j.id,j.label]));
    const crewLabels=new Map(candidate.crews.map(c=>[c.id,c.label]));
    const taskRows=get('tasks');taskRows.replaceChildren();
    for(const j of plan.jobs.slice().sort((a,b)=>a.start-b.start||a.end-b.end||a.id.localeCompare(b.id))){
      const r=dom('tr');
      r.append(dom('th',j.label,{scope:'row'}),dom('td',crewLabels.get(j.crew)+' · '+j.lane),
        dom('td',j.start+'–'+j.end,{class:'nowrap'}),dom('td',j.after.length?j.after.map(x=>labels.get(x)).join(', '):'None'));
      taskRows.append(r);
    }
  }
  function replay(minute){
    state.minute=minute;get('minute').value=String(minute);
    set('minute-label',minute+'m');
    const {p}=selected();
    const completed=p.services.filter(s=>s.restoreMinute<=minute).length;
    set('replay-state',completed+' of '+p.services.length+' services restored');
    if(!state.chart)return;
    const x=state.chart.px(minute);
    state.chart.line.setAttribute('x1',x);state.chart.line.setAttribute('x2',x);
    for(const {frame,job} of state.chart.bars){
      frame.classList.toggle('pending',job.start>minute);
      frame.classList.toggle('active',job.start<=minute&&job.end>minute);
    }
  }
  function budgetRow(){
    const body=get('frontier');body.replaceChildren();
    const costs=Array.from(new Set(state.data.candidates.map(x=>x.cost))).sort((a,b)=>a-b);
    let previous=null;
    const best=E.bestWithinBudget(state.data,state.budget,state.policy).candidate;
    for(const budget of costs){
      const {candidate:c}=E.bestWithinBudget(state.data,budget,state.policy);
      if(c.mask===previous)continue;
      previous=c.mask;
      const p=c.plans[state.policy],r=dom('tr',null,{'aria-current':c.mask===best.mask?'true':'false'});
      const b=dom('button',budget+' units',{class:'button tiny',type:'button','aria-label':'Set budget to '+budget+' units'});
      b.addEventListener('click',()=>{state.budget=budget;render();});
      const h=dom('th',null,{scope:'row'});h.append(b);
      r.append(h,dom('td',namedOptions(c).join(' + ')||'No investment'),dom('td',p.unmet+' / '+p.unknown),dom('td',p.makespan+' min'));
      body.append(r);
    }
  }
  function render(){
    stop();
    const {c,p}=selected();
    for(const [i,check] of optionInputs)check.checked=Boolean(state.mask&(1<<i));
    const {candidate:winner,affordable}=E.bestWithinBudget(state.data,state.budget,state.policy);
    const wp=winner.plans[state.policy];
    const baseline=state.data.candidates[0].plans[state.policy];
    get('budget').value=state.budget;
    set('budget-value',state.budget+' units');
    set('selection',(state.policy==='fastest'?'Finish fastest':'Protect targets')+' · '+(namedOptions(c).join(' + ')||'No investment')+' · '+c.cost+' units'+(state.data.stress?' · +'+state.data.stress+'% task duration':''));
    set('finish',p.makespan+'m');set('misses',p.unmet);set('unknowns',p.unknown);
    const delta=p.makespan-baseline.makespan;
    set('finish-context',delta===0?'Same as this policy’s baseline':Math.abs(delta)+'m '+(delta<0?'faster':'slower')+' than baseline');
    const nTime=p.services.filter(s=>s.rtoStatus==='miss').length;
    set('miss-context',nTime+' time · '+(p.unmet-nTime)+' data');
    set('insight',insight(c,p));
    set('rec-title',winner.cost?winner.cost+'-unit bundle':'No investment recommended');
    set('rec-detail',(namedOptions(winner).join(' + ')||'No change to the modeled inputs')+'. '+wp.unmet+' missed and '+wp.unknown+' unknown target'+(wp.unknown===1?'':'s')+'.');
    set('rec-scope',affordable+' of '+state.data.stats.bundles+' bundles are affordable under this budget.');
    const a=get('apply-plan');a.disabled=c.mask===winner.mask;
    a.onclick=()=>{state.mask=winner.mask;render();};
    set('scope',state.data.stats.layouts+' lane orderings tested across '+state.data.stats.uniqueScheduleModels+
      ' distinct crew and duration models; '+state.data.stats.feasible+' orderings were feasible. '+
      state.data.stats.bundles+' investment bundles evaluated. For each crew assignment and order, the simulator starts each job as soon as its prerequisites and lane allow.');
    renderServices(p);renderChart(c,p);
    get('minute').max=p.makespan;replay(Math.min(state.minute,p.makespan));
    budgetRow();
  }
  function download(filename, data){
    const blob=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'});
    const href=URL.createObjectURL(blob),a=dom('a',null,{download:filename,href});
    D.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(href),2000);
  }

  try {
    scenarios=JSON.parse(get('fixtures').textContent);
    const selector=get('scenario-select');selector.replaceChildren();
    for(const [i,m] of scenarios.entries())selector.append(dom('option',m.title,{value:i}));
    selector.addEventListener('change',()=>activate(Number(selector.value)));
    for(const x of all('input[name="policy"]'))x.addEventListener('change',()=>{if(x.checked){state.policy=x.value;render();}});
    get('budget').addEventListener('input',e=>{state.budget=Number(e.target.value);render();});
    get('stress').addEventListener('change',e=>{
      try{
        state.data=E.analyze(state.data.scenario,Number(e.target.value));
        alert('');render();
      }catch(err){e.target.value=state.data.stress;alert('Stress setting not changed. '+err.message);}
    });
    get('reset-options').addEventListener('click',()=>{state.mask=0;render();});
    get('minute').addEventListener('input',e=>{stop();replay(Number(e.target.value));});
    get('play').addEventListener('click',()=>{
      if(state.timer!==null){stop();return;}
      const max=selected().p.makespan;
      if(state.minute>=max)replay(0);
      set('play','Pause');get('play').setAttribute('aria-pressed','true');
      const stride=Math.max(1,Math.ceil(max/120));
      state.timer=setInterval(()=>{
        const m=Math.min(max,state.minute+stride);
        replay(m);if(m===max)stop();
      },95);
    });
    get('scenario-export').addEventListener('click',()=>download(state.data.scenario.id+'.json',state.data.scenario));
    get('export-plan').addEventListener('click',()=>{
      const {c}=selected();
      const {candidate,affordable}=E.bestWithinBudget(state.data,state.budget,state.policy);
      download(state.data.scenario.id+'-plan.json',{
        format:'recovery-flight-plan/v1',planningOnly:true,scenario:state.data.scenario,policy:state.policy,
        budget:state.budget,durationStressPercent:state.data.stress,units:'fictional planning units',currentOverBudget:c.cost>state.budget,
        current:c,recommendation:candidate,affordableBundles:affordable,modelSearch:state.data.stats,
        note:'Time is minutes since outage. RPO uses assumed recoverable backup age; no backup was verified by the simulator.',
      });
    });
    get('import-file').addEventListener('change',async e=>{
      const f=e.target.files[0];
      if(!f)return;
      try{
        if(f.size>65536)throw Error('Choose a JSON file no larger than 64 KB.');
        const next=E.analyze(JSON.parse(await f.text()));
        scenarios.push(next.scenario);
        const i=scenarios.length-1;
        selector.append(dom('option',next.scenario.title+' (imported)',{value:i}));
        activate(i,next);
      }catch(err){alert('Scenario not changed. '+err.message);}finally{e.target.value='';}
    });
    activate(0);
  }catch(err) {
    alert('The simulator could not start. '+err.message);
  }
})(document, globalThis.RecoveryEngine);
