'use strict';
(() => {
  const memory = new WeakMap();
  const kinds = {prize:'Prêmio oficial',recognition:'Reconhecimento',joke:'Brincadeira',bonus:'Pergunta extra'};
  const aliases = {tales:'Tales', t4:'T4'};
  const cmp = new Intl.Collator('pt-BR',{sensitivity:'base'});
  const date = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
  const norm = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
  const el = (tag, text, attrs) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    for (const [k,v] of Object.entries(attrs ?? {})) n.setAttribute(k,v);
    return n;
  };
  const action = (text, cls, fn) => {
    const b = el('button',text,{type:'button',class:cls});
    b.addEventListener('click',fn);
    return b;
  };
  function picksFor(raw,cat,names) {
    if (cat.kind==='bonus') {
      if (!Object.hasOwn(aliases,raw)) return [];
      return [{key:raw,label:aliases[raw]}];
    }
    if (Array.isArray(raw)) return [...new Set(raw)].map(id=>({key:id,label:names.get(id) ?? 'Membro fora da lista atual'}));
    if (!raw || typeof raw.title!=='string' || !raw.title.trim()) return [];
    const title = raw.title.trim();
    return [{key:norm(title),label:title,note:raw.context || raw.credits,path:raw.media_path}];
  }
  function tally(ballots,cat,names) {
    const rows = new Map();
    for(const ballot of ballots) for(const entry of picksFor(ballot.picks?.[cat.id],cat,names)) {
      const row=rows.get(entry.key) ?? {...entry,voters:[]};
      row.voters.push(ballot.member.name);
      rows.set(entry.key,row);
    }
    return [...rows.values()].sort((a,b)=>b.voters.length-a.voters.length || cmp.compare(a.label,b.label));
  }
  function stamp(value) {
    if (!value) return '';
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? date.format(d) : '';
  }
  const countText = (n,singular,plural) => n+' '+(n===1?singular:plural);
  function mount(section,{data,categories,onToggle,onRefresh,makeMediaButton}) {
    const open = Boolean(data?.open);
    const ballots = [...(data?.ballots ?? [])].sort((a,b)=>cmp.compare(a.member.name,b.member.name));
    const names = new Map((data?.roster ?? []).map(p=>[p.id,p.name]));
    const tallies = new Map(categories.map(c=>[c.id,tally(ballots,c,names)]));
    const state = memory.get(section) ?? {mode:'recebidas',category:categories[0]?.id,search:'',onlyReview:false,member:null};
    memory.set(section,state);
    const reviewCount = ballots.filter(b=>b.needsReview).length;
    const participantNames = (r) => r.voters.slice().sort(cmp.compare).join(', ');

    const shell = el('section',null,{class:'end-apuracao','aria-label':'Apuração privada das indicações'});
    const head = el('header',null,{class:'ea-header'}), identity = el('div');
    identity.append(el('p','DIRETORIA · ACESSO RESTRITO',{class:'ea-overline'}),el('h2','Apuração das indicações'),el('p','Esta etapa define quem entra na lista. Os vencedores são escolhidos depois.',{class:'ea-description'}));
    const round = el('span',open?'Rodada aberta':'Rodada fechada',{class:'ea-round '+(open?'ea-is-open':'')});
    const controls = el('div',null,{class:'ea-actions'}), status = el('p',null,{class:'ea-status',role:'status','aria-live':'polite'});
    async function run(trigger,fn) {
      if (typeof fn!=='function') return;
      const items = [...controls.querySelectorAll('button')];
      items.forEach(b=>b.disabled=true);
      trigger.setAttribute('aria-busy','true');
      status.textContent='Atualizando…';
      try {
        const next=await fn();
        if(next && typeof next==='object') {
          const nextControl=trigger.dataset.eaControl;
          mount(section,{data:next,categories,onToggle,onRefresh,makeMediaButton});
          section.querySelector('[data-ea-control="'+nextControl+'"]')?.focus();
          const message=section.querySelector('.ea-status');
          if(message) message.textContent='Atualizado.';
        } else status.textContent='Atualizado.';
      }
      catch { status.textContent='Não foi possível concluir. Tente novamente.'; }
      finally { items.forEach(b=>b.disabled=false); trigger.removeAttribute('aria-busy'); }
    }
    const toggle = action(open?'Fechar rodada':'Abrir rodada','ea-button ea-primary',()=>{
      if (!window.confirm(open?'Fechar o recebimento de indicações agora?':'Abrir as indicações para os membros?')) return;
      void run(toggle,()=>onToggle(!open));
    });
    const refresh = action('Atualizar dados','ea-button',()=>void run(refresh,onRefresh));
    toggle.dataset.eaControl='toggle';refresh.dataset.eaControl='refresh';
    if(typeof onToggle==='function') controls.append(toggle);
    if(typeof onRefresh==='function') controls.append(refresh);
    head.append(identity,round);

    const stats=el('dl',null,{class:'ea-stats'});
    const scored=categories.filter(c=>c.kind!=='bonus');
    const total=scored.reduce((sum,c)=>sum+(tallies.get(c.id)??[]).reduce((n,r)=>n+r.voters.length,0),0);
    for(const [label,value] of [['Cédulas recebidas',ballots.length],['Indicações válidas',total],['Cédulas para revisar',reviewCount]]){
      const tile=el('div',null,{class:'ea-stat'}); tile.append(el('dt',label),el('dd',String(value))); stats.append(tile);
    }

    const modes=el('div',null,{class:'ea-switch','aria-label':'Visualização da apuração'}), content=el('div',null,{class:'ea-content'});
    const catMode=action('Quem recebeu indicações','ea-mode',()=>setMode('recebidas'));
    const voterMode=action('Quem indicou quem','ea-mode',()=>setMode('membros'));
    modes.append(catMode,voterMode);
    function setMode(mode) {
      state.mode=mode;
      catMode.setAttribute('aria-pressed',String(mode==='recebidas'));
      voterMode.setAttribute('aria-pressed',String(mode==='membros'));
      if(mode==='recebidas') received(); else voters();
    }
    function received() {
      const layout=el('div',null,{class:'ea-layout'});
      const catalog=el('div',null,{class:'ea-catalog','aria-label':'Categorias'});
      const picker=el('label','Categoria',{class:'ea-picker'});
      const select=el('select',null,{class:'ea-input'});
      const detail=el('div',null,{class:'ea-detail','aria-live':'polite'});
      const groupOptions=[['Premiação e categorias','standard'],['Fora da premiação','bonus']];
      for(const [label,key] of groupOptions) {
        const opts=el('optgroup',null,{label});
        const group=categories.filter(c=>(c.kind==='bonus')===(key==='bonus'));
        for(const c of group) opts.append(el('option',c.name,{value:c.id}));
        if(group.length) select.append(opts);
      }
      picker.append(select);
      catalog.append(picker);
      const list=el('div',null,{class:'ea-category-list'});
      function choose(id) {state.category=id;draw();}
      select.addEventListener('change',()=>choose(select.value));
      const buttons=new Map();
      for(const c of categories){
        const rows=tallies.get(c.id)??[], votes=rows.reduce((sum,r)=>sum+r.voters.length,0);
        const card=action(null,'ea-category',()=>choose(c.id));
        card.append(el('span',c.name),el('small',c.kind==='bonus'?'Fora da premiação':countText(votes,'indicação','indicações')));
        list.append(card);buttons.set(c.id,card);
      }
      catalog.append(list);layout.append(catalog,detail);content.replaceChildren(layout);
      function draw(){
        const c=categories.find(item=>item.id===state.category)??categories[0];
        if(!c) {detail.replaceChildren(el('p','Nenhuma categoria disponível.',{class:'ea-empty'}));return;}
        state.category=c.id;
        select.value=c.id;
        for(const [id,b] of buttons)b.setAttribute('aria-pressed',String(id===c.id));
        const rows=tallies.get(c.id)??[];
        const sectionHeader=el('header',null,{class:'ea-detail-head'});
        sectionHeader.append(el('p',kinds[c.kind]??'Categoria',{class:'ea-overline'}),el('h3',c.name));
        if(c.kind==='bonus') sectionHeader.append(el('p','Pergunta extra. Não define vencedores nem gera prêmio.',{class:'ea-description'}));
        if(!rows.length){detail.replaceChildren(sectionHeader,el('p','Nenhuma indicação nesta categoria ainda.',{class:'ea-empty'}));return;}
        const totalVotes=rows.reduce((sum,r)=>sum+r.voters.length,0);
        const comment=el('p',countText(totalVotes,c.kind==='bonus'?'resposta':'indicação',c.kind==='bonus'?'respostas':'indicações'),{class:'ea-description'});
        const items=el('ul',null,{class:'ea-rank'});
        for(const row of rows){
          const item=el('li',null,{class:'ea-rank-row'});
          const line=el('div',null,{class:'ea-rank-line'});
          line.append(el('strong',row.label),el('span',countText(row.voters.length,c.kind==='bonus'?'resposta':'indicação',c.kind==='bonus'?'respostas':'indicações'),{class:'ea-number'}));
          const meter=el('progress',null,{value:String(row.voters.length),max:String(rows[0].voters.length),'aria-label':'Indicações de '+row.label});
          const voters=el('details',null,{class:'ea-voter-list'});
          voters.append(el('summary','Ver quem indicou'),el('p',participantNames(row)));
          item.append(line,meter,voters);items.append(item);
        }
        detail.replaceChildren(sectionHeader,comment,items);
      }
      draw();
    }
    function voters() {
      const layout=el('div',null,{class:'ea-layout'}), sidebar=el('div',null,{class:'ea-voter-catalog'}), detail=el('div',null,{class:'ea-detail','aria-live':'polite'});
      const search=el('label','Buscar membro');
      const input=el('input',null,{type:'search',class:'ea-input',placeholder:'Digite um nome…',autocomplete:'off'});
      input.value=state.search; search.append(input);
      const filter=el('label',null,{class:'ea-check'});
      const check=el('input',null,{type:'checkbox'});
      check.checked=state.onlyReview; filter.append(check,el('span','Só cédulas para revisar'));
      const choices=el('div',null,{class:'ea-ballot-list','aria-label':'Membros com cédula'});
      sidebar.append(search,filter,choices);layout.append(sidebar,detail);content.replaceChildren(layout);
      function drawBallot(ballot) {
        if(!ballot){detail.replaceChildren(el('p',ballots.length?'Nenhuma cédula corresponde ao filtro.':'Nenhum membro enviou indicações ainda.',{class:'ea-empty'}));return;}
        const heading=el('header',null,{class:'ea-detail-head'});
        heading.append(el('p','CÉDULA INDIVIDUAL',{class:'ea-overline'}),el('h3',ballot.member.name));
        const when = stamp(ballot.savedAt);
        if(when) heading.append(el('p','Último envio: '+when+' (Uberlândia)',{class:'ea-description'}));
        if(ballot.needsReview) heading.append(el('p','Esta cédula foi enviada antes das regras atuais. Indicações válidas foram preservadas.',{class:'ea-review'}));
        const items=el('dl',null,{class:'ea-picks'});
        for(const cat of categories){
          const row=el('div',null,{class:'ea-pick-row'+(cat.kind==='bonus'?' ea-bonus':'')});
          row.append(el('dt',cat.name));
          const cell=el('dd');
          const picks=picksFor(ballot.picks?.[cat.id],cat,names);
          if(!picks.length) cell.append(el('span',cat.kind==='bonus'?'Sem resposta nesta cédula':'Sem indicação válida',{class:'ea-description'}));
          else for(const pick of picks) {
            cell.append(el('span',pick.label,{class:'ea-chip'}));
            if(pick.note) cell.append(el('p',pick.note,{class:'ea-description'}));
            if(pick.path && typeof makeMediaButton==='function') cell.append(makeMediaButton(pick.path));
          }
          if(cat.kind==='bonus') row.append(el('span','Não concorre a prêmio',{class:'ea-description'}));
          row.append(cell);items.append(row);
        }
        detail.replaceChildren(heading,items);
      }
      function drawList(){
        const q=norm(state.search), visible=ballots.filter(b=>(!state.onlyReview||b.needsReview)&&(!q||norm(b.member.name).includes(q)));
        if(!visible.some(b=>b.member.id===state.member))state.member=visible[0]?.member.id??null;
        choices.replaceChildren();
        const buttons = new Map();
        for(const b of visible){
          const button=action(null,'ea-ballot',()=>{
            state.member=b.member.id;
            for(const [id,entry] of buttons)entry.setAttribute('aria-pressed',String(id===state.member));
            drawBallot(b);
          });
          button.setAttribute('aria-pressed',String(b.member.id===state.member));
          button.append(el('span',b.member.name),el('small',b.needsReview?'Revisar':stamp(b.savedAt)));
          choices.append(button);buttons.set(b.member.id,button);
        }
        drawBallot(visible.find(b=>b.member.id===state.member));
      }
      input.addEventListener('input',()=>{state.search=input.value;drawList();});
      check.addEventListener('change',()=>{state.onlyReview=check.checked;drawList();});
      drawList();
    }
    shell.append(head,controls,stats,modes,content,status);
    section.replaceChildren(shell);
    section.hidden=false;
    setMode(state.mode);
  }
  window.MSYTheEndAdmin = {mount};
})();
