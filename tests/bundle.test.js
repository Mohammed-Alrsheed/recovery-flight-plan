'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const bundled=fs.readFileSync(path.join(__dirname,'..','Recovery-Flight-Plan.html'),'utf8');
const split=Array.from(bundled.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi));
const cleanText=(x)=>String(x ?? '');

class Element {
  constructor(tag='div'){
    this.tagName=tag;this.children=[];this.handlers={};this.attrs={};this._text='';
    this.value='';this.checked=false;this.hidden=false;this.disabled=false;this.files=[];
    this.classList={toggle:(name,on)=>{
      const values=new Set((this.attrs.class||'').split(/\s+/).filter(Boolean));
      if(on)values.add(name);else values.delete(name);
      this.attrs.class=Array.from(values).join(' ');
    }};
  }
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  set textContent(x){this._text=cleanText(x);this.children=[];}
  append(...children){for(const c of children){c.parent=this;this.children.push(c);}}
  replaceChildren(...children){this._text='';this.children=[];this.append(...children);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
  setAttribute(k,v){this.attrs[k]=cleanText(v);}
  addEventListener(k,fn){(this.handlers[k]??=[]).push(fn);}
  click(){void this.event('click');}
  async event(k){
    if(k==='click'&&this.onclick)await this.onclick({target:this});
    for(const f of this.handlers[k]??[])await f({target:this});
  }
}
function fixture(){
  const html=bundled.slice(0,bundled.indexOf('<script'));
  const ids=new Map(Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>[m[1],new Element()]));
  const required=['fixtures','stress','budget','scenario-select','apply-plan','services','finish','insight','problem','options'];
  assert(required.every(id=>ids.has(id)||id==='fixtures'));
  const data=new Element('script');
  data.textContent=split.find(s=>s[1].includes('id="fixtures"'))[2];
  ids.set('fixtures',data);
  const policies=[new Element('input'),new Element('input')];
  policies[0].value='protect';policies[1].value='fastest';
  const jobs=new Map(), exported=[];
  const document={
    getElementById:id=>ids.get(id),
    querySelectorAll:sel=>sel==='input[name="policy"]'?policies:[],
    createElement:s=>new Element(s),createElementNS:(ns,s)=>new Element(s),body:new Element('body'),
  };
  const env={
    document,Blob,
    URL:{createObjectURL:b=>{exported.push(b);return 'blob:fixture';},revokeObjectURL:()=>{}},
    setTimeout:f=>{f();return 0;},setInterval:f=>{const n=jobs.size+1;jobs.set(n,f);return n;},
    clearInterval:n=>jobs.delete(n),
  };
  for(const s of split.filter(m=>!m[1].includes('application/json')))vm.runInNewContext(s[2],env,{timeout:3000});
  return {node:id=>ids.get(id),policies,exported,jobs};
}
const getText=(f,x)=>f.node(x).textContent;
test('the standalone bundle embeds two fixtures and no external scripts or styles',()=>{
  assert.equal(split.length,3);
  assert(bundled.includes("connect-src 'none'"));
  assert(!/<(?:script|iframe)[^>]+\bsrc=|<link[^>]+rel=["']stylesheet/i.test(bundled));
  assert.equal(JSON.parse(split[0][2]).length,2);
  assert(!bundled.includes('ENGINE_SLOT'));
});
test('interactive controls render the verified baseline, policy swap and affordable bundle',async()=>{
  const f=fixture();assert.equal(getText(f,'finish'),'120m');
  assert.equal(getText(f,'misses'),'2');
  f.policies[1].checked=true;await f.policies[1].event('change');
  assert.equal(getText(f,'finish'),'90m');assert.match(getText(f,'insight'),/Checkout/);
  f.policies[0].checked=true;await f.policies[0].event('change');
  await f.node('apply-plan').event('click');
  assert.equal(getText(f,'finish'),'115m');assert.equal(getText(f,'misses'),'0');
  assert.equal(f.node('chart').children[0].tagName,'svg');
  f.node('minute').value='115';await f.node('minute').event('input');
  assert.equal(getText(f,'replay-state'),'3 of 3 services restored');
});
test('stress, playback, and plan export update the same selected bundle',async()=>{
  const f=fixture();await f.node('apply-plan').event('click');
  f.node('stress').value='10';await f.node('stress').event('change');
  assert.equal(getText(f,'finish'),'132m');assert.equal(getText(f,'misses'),'1');
  assert.match(getText(f,'insight'),/Dispatch/);
  await f.node('play').event('click');assert.equal(f.jobs.size,1);
  f.jobs.values().next().value();
  assert.notEqual(getText(f,'minute-label'),'0m');
  await f.node('play').event('click');assert.equal(f.jobs.size,0);
  await f.node('export-plan').event('click');
  const plan=JSON.parse(await f.exported[0].text());
  assert.equal(plan.durationStressPercent,10);
  assert.equal(plan.current.plans.protect.makespan,132);
  assert.equal(plan.current.cost,5);assert.equal(plan.planningOnly,true);
});
test('scenario switches preserve unknown evidence, and imports fail without replacing the current scenario',async()=>{
  const f=fixture();f.node('scenario-select').value='1';await f.node('scenario-select').event('change');
  assert.equal(getText(f,'unknowns'),'1');
  f.node('import-file').files=[{size:2,text:async()=>'{!'}];await f.node('import-file').event('change');
  assert.equal(getText(f,'unknowns'),'1');assert.match(getText(f,'problem'),/^Scenario not changed/);
  const scenarios=JSON.parse(split[0][2]);scenarios[0].title='A <b>literal</b>';
  f.node('import-file').files=[{size:1024,text:async()=>JSON.stringify(scenarios[0])}];
  await f.node('import-file').event('change');
  assert.equal(getText(f,'case-title'),'A <b>literal</b>');
  assert.equal(f.node('case-title').children.length,0);
  assert.equal(f.node('problem').hidden,true);
});
