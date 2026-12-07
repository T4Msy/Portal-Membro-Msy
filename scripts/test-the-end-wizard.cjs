const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const sandbox = { window: { innerHeight: 800, matchMedia: () => ({matches:true}) }, URL };
for (const f of ['the-end-categories.js','the-end-wizard.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),sandbox);
const categories = sandbox.window.MSYTheEndCategories;
const mount = sandbox.window.MSYTheEndWizard.mount;
class Panel {
  innerHTML=''; listeners={}; nodes=new Map();
  addEventListener(e,fn){this.listeners[e]=fn}
  removeEventListener(e){delete this.listeners[e]}
  querySelector(s){if(!this.nodes.has(s))this.nodes.set(s,{focus(){},setAttribute(){},removeAttribute(){}});return this.nodes.get(s)}
  getBoundingClientRect(){return {top:0}}
  contains(){return true}
  click(action) {const button={dataset:{action},hasAttribute:()=>false,textContent:''}; return this.listeners.click({target:{closest:()=>button}})}
  field(event,selector,props){return this.listeners[event]({target:{...props,matches:s=>s===selector}})}
}
(async()=>{
 const panel=new Panel();
 const member={id:'member',name:'Membro fictício',eligibleRevelacao:true};
 const older={id:'older',name:'Membro antigo',eligibleRevelacao:false};
 let submission;
 assert.equal(categories.length,12);
 assert.equal(categories.filter(s=>s.kind==='prize').length,3);
 assert.equal(categories.some(c=>c.id==='dramatico'),false);
 mount(panel,{categories,member,roster:[member,older],open:true,picks:{},onSubmit:async ({picks,file})=>{submission={picks,file};return {picks,savedAt:'2026-12-07T04:00:00Z'}}});
 for(const c of categories){
  assert.ok(panel.innerHTML.includes(c.name));
  await panel.click('next');
  assert.ok(panel.innerHTML.includes(c.name),'empty category must not advance: '+c.id);
  if(c.id==='momento'){
   assert.doesNotMatch(panel.innerHTML,/type="file"|type="checkbox"/);
   panel.field('input','[data-moment-title]',{value:'Primeira entrega'});
   panel.field('input','[data-moment-context]',{value:'A comemoração da equipe'});
  }else if(c.id==='meme'){
   assert.match(panel.innerHTML,/type="file"/);
   panel.field('input','[data-meme-title]',{value:'Áudio da call'});
  }else if(c.id==='melhor_pessoa'){
   assert.equal((panel.innerHTML.match(/type="radio"/g)||[]).length,2);
   assert.doesNotMatch(panel.innerHTML,/type="checkbox"|Membro antigo|value="member"/);
   panel.field('change','[data-bonus]',{value:'tales',checked:true});
   panel.field('change','[data-bonus]',{value:'t4',checked:true});
  }else if(c.id==='revelacao'){
   assert.doesNotMatch(panel.innerHTML,/Membro antigo/);
   panel.field('change','[data-person]',{value:member.id,checked:true});
  }else panel.field('change','[data-person]',{value:member.id,checked:true});
  await panel.click('next');
 }
 assert.match(panel.innerHTML,/Todas as etapas respondidas/);
 assert.match(panel.innerHTML,/Primeira entrega/);
 await panel.click('submit');
 assert.equal(Object.keys(submission.picks).length,12);
 assert.equal(submission.picks.momento.context,'A comemoração da equipe');
 assert.deepEqual(Array.from(submission.picks.comprometido),[member.id]);
 assert.deepEqual(Array.from(submission.picks.criativo),[member.id]);
 assert.equal(submission.picks.melhor_pessoa,'t4');
 assert.match(panel.innerHTML,/Indicações registradas/);
 const talePanel=new Panel(); mount(talePanel,{categories,member:{id:'tales-self',name:'Tales'},roster:[member,older],open:true,picks:{},needsReview:true});
 assert.doesNotMatch(talePanel.innerHTML,/value="tales-self"/);
 assert.match(talePanel.innerHTML,/As escolhas válidas estão mantidas/);
 console.log('OK: 12 etapas com pergunta final, 3 prêmios, só elegíveis em Revelação, Tales fora das opções regulares e cédula completa.');
})().catch(err=>{console.error(err);process.exitCode=1});
