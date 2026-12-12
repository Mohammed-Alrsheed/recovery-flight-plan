'use strict';
const fs=require('node:fs');
const path=require('node:path');
const E=require('./engine.js');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const names=['checkout-and-dispatch','unverified-recovery-point'];
const cases=names.map(id=>E.validate(JSON.parse(read('scenarios/'+id+'.json'))));
const json=JSON.stringify(cases).replace(/[<>&\u2028\u2029]/g,x=>'\\u'+x.charCodeAt(0).toString(16).padStart(4,'0'));
let html=read('shell.html');
const inputs={'CSS_SLOT':read('ui.css'),'SCENARIOS_SLOT':json,'ENGINE_SLOT':read('engine.js'),'APP_SLOT':read('app.js')};
for(const [slot,content] of Object.entries(inputs)){
  const key='/* '+slot+' */';
  if(!html.includes(key))throw Error('Missing template slot '+slot);
  if((slot==='ENGINE_SLOT'||slot==='APP_SLOT')&&/<\/script/i.test(content))throw Error('Script would close the container early');
  html=html.replace(key,()=>content.trim());
}
const target=path.join(__dirname,'Recovery-Flight-Plan.html');
fs.writeFileSync(target,html,'utf8');
process.stdout.write('Built '+path.basename(target)+' ('+Buffer.byteLength(html)+' bytes)\n');
