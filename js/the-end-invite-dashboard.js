'use strict';
(() => {
const e=(tag,label,attrs={})=>{const x=document.createElement(tag); if(label!=null)x.textContent=label; for(const [k,v] of Object.entries(attrs))x.setAttribute(k,v);return x;};
const app=document.querySelector('#invite-app');
const start=()=>{app.replaceChildren(e('p','Carregando painel…',{role:'status'}));};
const fmt=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
const base='https://www.masayoshi.com.br/the-end.html#convite=';
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = e('script', null, {src});
      script.addEventListener('load', resolve, {once:true});
      script.addEventListener('error', reject, {once:true});
      document.head.append(script);
    });
  }
  async function loadPortal() {
    if (window.MSY?.Auth) return;
    try { await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'); }
    catch { await loadScript('https://unpkg.com/@supabase/supabase-js@2'); }
    if (!window.supabase?.createClient) throw new Error('supabase-js indisponível');
    await Promise.all([loadScript('js/config.js'), loadScript('js/core/cache.js')]);
    await loadScript('js/app.js?v=20261126-sem-halloween');
  }

async function render(){
start();
try {
 const {data,error}=await window.MSY.db.rpc('the_end_invite_dashboard');
 if(error)throw error;
 if(!Array.isArray(data))throw new Error('invalid result');
 const sorted=data.slice().sort((a,b)=>a.opens-b.opens || a.name.localeCompare(b.name,'pt-BR'));
 const started=sorted.filter(m=>m.opens>0).length; const total=sorted.reduce((n,m)=>n+m.opens,0);
 const top=e('header');const reload=e('button','Atualizar',{type:'button',class:'fx-btn'});reload.onclick=render;
 top.append(e('h2','Aberturas'),reload);
 const msg=e('p',null,{role:'status',class:'invite-msg'});
 const list=e('ul',null,{class:'invite-list'});
 for(const m of sorted){
   const row=e('li');const box=e('div');
   box.append(e('strong',m.name), e('p',m.opens===0?'Nenhuma abertura registrada':m.opens===1?'1 abertura':m.opens+' aberturas',{class:'invite-metrics'}));
   if(m.first&&m.last)box.append(e('small','Primeira: '+fmt.format(new Date(m.first))+' · Última: '+fmt.format(new Date(m.last))));
   const copy=e('button','Copiar link',{type:'button',class:'fx-btn','aria-label':'Copiar link de '+m.name});
   copy.onclick=async()=>{const link=base+m.code;
     try{await navigator.clipboard.writeText(link);msg.textContent='Link copiado: '+m.name+'.';}
     catch(err){let field=row.querySelector('input');if(!field){field=e('input',null,{readonly:'',value:link,'aria-label':'Link de '+m.name});row.append(field);}field.focus();field.select();msg.textContent='Link selecionado; copie para enviar.';}
   };
   row.append(box,copy);list.append(row);
 }
 app.replaceChildren(top,e('p',started+' de '+sorted.length+' links com abertura registrada · '+total+' aberturas no total',{class:'invite-metrics'}),e('p','Só conta ao abrir a carta, não na prévia do WhatsApp. Se o link for encaminhado, a abertura continua atribuída ao link original.'),list,msg);
} catch(err){
 const denied=err?.code==='42501';
 app.replaceChildren(e('h2',denied?'Acesso restrito':'Painel indisponível'),e('p',denied?'Só a Diretoria e a Hariany têm acesso.':'Não foi possível carregar as aberturas agora.'));
 if(!denied){const retry=e('button','Tentar de novo',{type:'button',class:'fx-btn'});retry.onclick=render;app.append(retry);}
}
}
document.addEventListener('DOMContentLoaded',async()=>{
try{await loadPortal();if(await window.MSY.Auth.requireAuth())await render();}
catch{app.replaceChildren(e('p','Não foi possível conectar ao Portal. Recarregue a página para tentar de novo.',{role:'alert'}));}
});
})();