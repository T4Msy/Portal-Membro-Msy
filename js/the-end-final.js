'use strict';
(() => {
  const card = document.querySelector('#final-app');
  const mode = document.querySelector('#final-mode');
  const tally = document.querySelector('#final-tally');
  const categories = window.MSYTheEndCategories;
  const demo = location.hash === '#demo';
  const e = (tag, message, attrs = {}) => {
    const node = document.createElement(tag);
    if (message !== null) node.textContent = message;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  };
  const btn = (label, action, primary = false) => {
    const node = e('button', label, {type:'button', class:primary ? 'final-primary' : ''});
    node.addEventListener('click', action);
    return node;
  };
  const kinds = {prize:'Prêmio oficial',recognition:'Reconhecimento da casa',joke:'Categoria da resenha',bonus:'Categoria especial'};
  const descriptions = {melhor_pessoa:'O bônus de encerramento. Uma escolha, sem prêmio oficial.',meme:'Vote no meme que virou referência na Masayoshi.',momento:'Vote no acontecimento que mais marcou o ano.'};
  const heading = label => e('h2',label,{tabindex:'-1'});
  const selected = {};
  let model, step = 0, submitting = false, db;
  const opts = id => model?.slate?.[id] || [];
  const rpc = async (name,args) => {
    const {data,error} = await db.rpc('the_end_final_'+name,args);
    if (error) throw error;
    return data;
  };
  function draw(nodes, focus = false) {
    const wrap = e('div',null,{class:'final-step'});
    wrap.append(...nodes);
    card.replaceChildren(wrap);
    if (focus) wrap.querySelector('h2')?.focus();
  }
  function message(title,body) {
    draw([heading(title),e('p',body,{role:'status'})]);
  }
  function saved() {
    message(demo ? 'Simulação concluída.' : 'Voto registrado.',
      demo ? 'Nenhum voto foi salvo. Você pode voltar ao começo e testar de novo.' :
      'Sua cédula foi recebida. A apuração não é exibida aos votantes.');
    if (demo) card.append(btn('Testar de novo',() => {
      for (const key of Object.keys(selected)) delete selected[key];
      step=0; render(true);
    },true));
  }
  function render(focus = false) {
    if (step === categories.length) return review(focus);
    const c = categories[step];
    const top = e('div',null,{class:'final-meta'});
    top.append(e('span',kinds[c.kind]),e('span',`${step+1} de ${categories.length}`));
    const progress = e('progress',null,{class:'final-progress',max:categories.length,value:step+1,'aria-label':'Etapa da cédula'});
    const track = e('div',null,{class:'final-track','aria-hidden':'true'});
    for (const [i,item] of categories.entries()) {
      const state=i===step?'current':selected[item.id]?'done':'pending';
      track.append(e('span',null,{'data-state':state}));
    }
    const title = heading(c.name); title.id='final-category';
    const list = e('div',null,{class:'final-options',role:'radiogroup','aria-labelledby':'final-category'});
    const next = btn(step===categories.length-1 ? 'Revisar cédula' : 'Continuar', () => {
      if (!selected[c.id]) return;
      step++; render(true);
    },true);
    next.disabled = !selected[c.id];
    for (const option of opts(c.id)) {
      const label = e('label',null);
      const input = e('input',null,{name:c.id,type:'radio'});
      input.checked = selected[c.id]===option.id;
      input.addEventListener('change',() => {selected[c.id]=option.id; next.disabled=false;});
      label.append(input,e('span',option.label,{class:'final-option-name'}),e('span','✓',{'aria-hidden':'true',class:'final-option-check'}));
      list.append(label);
    }
    if (!list.children.length) list.append(e('p','Nenhum finalista elegível nesta categoria. A votação não será aberta assim.',{class:'final-muted'}));
    const nav = e('div',null,{class:'final-nav'});
    if (step) nav.append(btn('Voltar',() => {step--; render(true);}));
    nav.append(next);
    draw([top,progress,track,title,e('p',descriptions[c.id] || c.desc,{class:'final-muted'}),list,nav],focus);
  }
  function review(focus) {
    const list=e('ol',null,{class:'final-review'});
    const stepLabel=e('p','ÚLTIMA ETAPA · REVISÃO',{class:'final-meta'});
    for (const [index,c] of categories.entries()) {
      const choice=opts(c.id).find(x=>x.id===selected[c.id]);
      const li=e('li',null); const main=e('div',null);
      main.append(e('strong',c.name),e('span',choice?.label || 'Não respondida'));
      li.append(main,btn('Editar',()=>{step=index;render(true);}));
      li.lastChild.setAttribute('aria-label','Editar: '+c.name);
      list.append(li);
    }
    const status=e('p','',{role:'status',class:'final-error'});
    const confirm=btn(demo ? 'Simular envio' : 'Confirmar e enviar',async ()=>{
      if (submitting || !categories.every(c=>opts(c.id).some(x=>x.id===selected[c.id]))) return;
      if (demo) return saved();
      submitting=true; confirm.disabled=true;
      try { await rpc('submit',{p_picks:{...selected}}); saved(); }
      catch (error) {
        if(error?.code==='23505') return saved();
        status.textContent=error?.code==='55000' ? 'A votação ainda não foi aberta. Nenhum voto foi gravado.' :
          'Não consegui confirmar agora. Você pode tentar novamente.';
      } finally {submitting=false; confirm.disabled=model.state!=='open'&&!demo;}
    },true);
    confirm.disabled = (!demo && model.state!=='open') || !categories.every(c=>opts(c.id).some(x=>x.id===selected[c.id]));
    const nav=e('div',null,{class:'final-nav'});
    nav.append(btn('Voltar',()=>{step--;render(true);}),confirm);
    draw([stepLabel,heading('Revise suas escolhas'),e('p',!demo&&model.state==='draft' ?
      'Prévia: o envio está desativado.' : 'Confira suas escolhas. Depois de confirmar, sua cédula não pode ser editada.'),list,nav,status],focus);
  }
  function showSlate() {
    const groups=e('div',null,{class:'final-slate'});
    for (const c of categories) {
      const options=opts(c.id);
      const group=e('details',null,{class:'final-group'});
      const summary=e('summary',null);
      summary.append(e('span',c.name),e('span',String(options.length),{class:'final-count','aria-label':options.length+' opções'}));
      const list=e('ul',null);
      for(const option of options)list.append(e('li',option.label));
      if(!options.length)list.append(e('li','Sem finalista elegível'));
      group.append(summary,list);groups.append(group);
    }
    const intro=e('p',model.reviewed ?
      'Esta é a lista revisada da final. Você pode testar a cédula inteira, mas a prévia não registra voto.' :
      'Só a Diretoria vê esta lista. A cédula ainda não registra votos.',{class:'final-muted'});
    const preview=btn('Experimentar a cédula',()=>render(true),true);
    preview.disabled=categories.some(c=>!opts(c.id).length);
    const actions=e('div',null,{class:'final-nav final-slate-actions'});
    const toggle=btn('Expandir todas',()=>{
      const all=[...groups.querySelectorAll('details')];
      const next=all.some(item=>!item.open);
      for(const item of all)item.open=next;
      toggle.textContent=next?'Recolher todas':'Expandir todas';
    });
    groups.addEventListener('toggle',()=>{toggle.textContent=[...groups.querySelectorAll('details')].every(item=>item.open)?'Recolher todas':'Expandir todas';},true);
    actions.append(preview,toggle);
    draw([e('p','11 CATEGORIAS + 1 BÔNUS',{class:'final-meta'}),heading('Finalistas para validação'),intro,actions,groups]);
  }
  function showTally() {
    tally.hidden=false;
    const detail=e('div',null,{role:'status'});
    tally.append(heading('Apuração da Diretoria'),btn('Consultar apuração',async ()=>{
      detail.textContent='Carregando…';
      try {
        const result=await rpc('tally');
        detail.replaceChildren(e('p',`${result.total} cédula(s) registrada(s).`));
        for(const c of categories) {
          const list=e('ul',null);
          const entries=opts(c.id).map(x=>({label:x.label,count:result.counts?.[c.id]?.[x.id]??0}));
          entries.sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'pt-BR'));
          list.append(...entries.map(x=>e('li',`${x.label}: ${x.count}`)));
          detail.append(e('h3',c.name),list);
        }
      } catch {detail.textContent='Não consegui carregar a apuração.';}
    }),detail);
  }
  function banner(label){ mode.textContent=label; mode.hidden=false; }
  function fixture(c) {
    const labels = c.id==='momento'?['A primeira entrega','O encontro de dezembro']:
      c.id==='meme'?['O microfone aberto','O print da madrugada']:
      c.kind==='bonus'?['Tales','T4']:['Pessoa fictícia A','Pessoa fictícia B','Pessoa fictícia C'];
    return labels.map((label,i)=>({id:String(i),label}));
  }
  function loadScript(src) {
    return new Promise((resolve,reject)=>{
      const script=e('script',null,{src});
      script.addEventListener('load',resolve,{once:true});
      script.addEventListener('error',reject,{once:true});
      document.head.append(script);
    });
  }
  async function loadPortal() {
    if(window.MSY?.Auth)return;
    try { await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'); }
    catch { await loadScript('https://unpkg.com/@supabase/supabase-js@2'); }
    if(!window.supabase?.createClient)throw new Error();
    await Promise.all([loadScript('js/config.js'),loadScript('js/core/cache.js')]);
    await loadScript('js/app.js?v=20261126-sem-halloween');
  }
  document.addEventListener('DOMContentLoaded',async()=>{
    if(demo){
      banner('Demonstração com dados fictícios · nenhum voto será gravado');
      model={state:'open',slate:Object.fromEntries(categories.map(c=>[c.id,fixture(c)]))};
      render();return;
    }
    try{
      await loadPortal();
      if (!window.MSY?.Auth) throw new Error();
      ({db}=window.MSY);
      if (!await window.MSY.Auth.requireAuth()) return;
      model=await rpc('snapshot');
      if(model.state==='draft'){
        if(!model.admin) return message('Votação ainda não abriu.','A lista de finalistas ainda está em validação.');
        banner('Prévia da Diretoria · votação não aberta');
        return showSlate();
      }
      banner('Etapa 02 · Votação final · 1 escolha por categoria');
      if(model.savedAt) saved();
      else if(model.state==='closed') message('Votação encerrada.','Os vencedores serão anunciados pela organização.');
      else render();
      if(model.admin) showTally();
    }catch(err){
      message('Votação indisponível.',err?.code==='42501' ? 'Esta etapa é destinada aos membros ativos do Portal.' :
        'Não foi possível carregar a cédula do Portal agora.');
    }
  });
})();
