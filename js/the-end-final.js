'use strict';
(() => {
  const card = document.querySelector('#final-app');
  const mode = document.querySelector('#final-mode');
  const tally = document.querySelector('#final-tally');
  const turnout = document.querySelector('#final-turnout');
  const categories = window.MSYTheEndCategories;
  const demo = location.hash === '#demo';
  const SVGNS = 'http://www.w3.org/2000/svg';
  const e = (tag, text, attrs = {}) => {
    const node = document.createElement(tag);
    if (text !== null && text !== undefined) node.textContent = text;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  };
  const btn = (label, action, kind = '') => {
    const node = e('button', label, {type:'button', class:kind === 'link' ? 'fx-link' : kind === 'primary' ? 'fx-btn fx-primary' : 'fx-btn'});
    node.addEventListener('click', action);
    return node;
  };
  const kinds = {prize:'Prêmio oficial',recognition:'Reconhecimento da casa',joke:'Categoria da resenha',bonus:'Bônus'};
  const descriptions = {melhor_pessoa:'O bônus de encerramento. Uma escolha, sem prêmio oficial.',meme:'Vote no meme que virou referência na Masayoshi.',momento:'Vote no acontecimento que mais marcou o ano.'};
  const notPeople = new Set(['momento','meme']);
  const heading = label => e('h2', label, {tabindex:'-1'});
  const initials = name => {
    try {
      const fromUtils = window.MSY?.Utils?.getInitials?.(name);
      if (fromUtils) return fromUtils;
    } catch (err) { console.error('[MSY][the-end-final] iniciais', err); }
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length-1][0] : '')).toUpperCase() || '·';
  };
  const selected = {};
  let model, step = 0, submitting = false, db;
  const opts = id => model?.slate?.[id] || [];
  const rpc = async (name, args) => {
    const {data, error} = await db.rpc('the_end_final_' + name, args);
    if (error) throw error;
    return data;
  };
  function draw(nodes, focus = false) {
    const wrap = e('div', null, {class:'fx-step'});
    wrap.append(...nodes);
    card.replaceChildren(wrap);
    if (focus) wrap.querySelector('h2')?.focus();
    return wrap;
  }
  function seal(kind) {
    const box = e('div', null, {class:'fx-seal','aria-hidden':'true'});
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('d', kind === 'ok' ? 'M5 12.5l4.2 4.2L19 7' : kind === 'lock' ? 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z' : 'M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z');
    svg.append(path);
    box.append(svg);
    return box;
  }
  function message(title, body, kind = 'wait', extra = []) {
    const wrap = draw([seal(kind), heading(title), e('p', body, {role:'status'}), ...extra]);
    wrap.classList.add('fx-done');
  }
  function saved() {
    const extra = [];
    if (demo) {
      const nav = e('div', null, {class:'fx-nav'});
      nav.append(btn('Testar de novo', () => {
        for (const key of Object.keys(selected)) delete selected[key];
        step = 0; render(true);
      }, 'primary'));
      extra.push(nav);
    }
    message(demo ? 'Simulação concluída.' : 'Voto registrado.',
      demo ? 'Nenhum voto foi salvo. Você pode voltar ao começo e testar de novo.' :
      'Sua cédula foi recebida. O voto é secreto e o resultado sai na noite da premiação.', 'ok', extra);
  }
  function render(focus = false) {
    if (step === categories.length) return review(focus);
    const c = categories[step];
    const top = e('div', null, {class:'fx-meta'});
    top.append(e('span', kinds[c.kind], {class:'fx-kind'}), e('span', `${String(step+1).padStart(2,'0')} / ${String(categories.length).padStart(2,'0')}`, {class:'fx-count'}));
    const progress = e('p', `Etapa ${step+1} de ${categories.length}`, {class:'fx-sr'});
    const track = e('div', null, {class:'fx-track','aria-hidden':'true'});
    for (const [i, item] of categories.entries()) {
      const state = i === step ? 'current' : selected[item.id] ? 'done' : 'pending';
      track.append(e('span', null, {'data-state':state}));
    }
    const title = heading(c.name); title.id = 'final-category';
    const people = !notPeople.has(c.id);
    const list = e('div', null, {class:'fx-options' + (people ? ' is-people' : ''), role:'radiogroup', 'aria-labelledby':'final-category'});
    const next = btn(step === categories.length-1 ? 'Revisar cédula' : 'Continuar', () => {
      if (!selected[c.id]) return;
      step++; render(true);
    }, 'primary');
    next.disabled = !selected[c.id];
    for (const [i, option] of opts(c.id).entries()) {
      const label = e('label', null, {class:'fx-option'});
      const input = e('input', null, {name:c.id, type:'radio'});
      input.checked = selected[c.id] === option.id;
      input.addEventListener('change', () => { selected[c.id] = option.id; next.disabled = false; });
      label.append(input,
        e('span', people ? initials(option.label) : String(i+1).padStart(2,'0'), {class:'fx-avatar' + (people ? '' : ' is-num'), 'aria-hidden':'true'}),
        e('span', option.label, {class:'fx-name'}),
        e('span', null, {class:'fx-radio','aria-hidden':'true'}));
      list.append(label);
    }
    if (!list.children.length) list.append(e('p', 'Nenhum finalista elegível nesta categoria. A votação não será aberta assim.', {class:'fx-muted'}));
    const nav = e('div', null, {class:'fx-nav'});
    if (step) nav.append(btn('Voltar', () => { step--; render(true); }));
    nav.append(next);
    draw([top, progress, track, title, e('p', descriptions[c.id] || c.desc, {class:'fx-desc'}), list, nav], focus);
  }
  function review(focus) {
    const complete = () => categories.every(c => opts(c.id).some(x => x.id === selected[c.id]));
    const list = e('ol', null, {class:'fx-review'});
    const top = e('div', null, {class:'fx-meta'});
    top.append(e('span', 'Última etapa', {class:'fx-kind'}), e('span', 'Revisão', {class:'fx-count'}));
    for (const [index, c] of categories.entries()) {
      const choice = opts(c.id).find(x => x.id === selected[c.id]);
      const li = e('li', null); const main = e('div', null);
      main.append(e('span', c.name, {class:'fx-cat'}), e('span', choice?.label || 'Não respondida', {class:'fx-pick' + (choice ? '' : ' is-missing')}));
      const edit = btn('Editar', () => { step = index; render(true); }, 'link');
      edit.setAttribute('aria-label', 'Editar: ' + c.name);
      li.append(main, edit);
      list.append(li);
    }
    const status = e('p', '', {role:'status', class:'fx-error'});
    const confirm = btn(demo ? 'Simular envio' : 'Confirmar e enviar', async () => {
      if (submitting || !complete()) return;
      if (demo) return saved();
      submitting = true; confirm.disabled = true;
      try { await rpc('submit', {p_picks:{...selected}}); saved(); }
      catch (error) {
        if (error?.code === '23505') return saved();
        console.error('[MSY][the-end-final] envio', error);
        status.textContent = error?.code === '55000' ? 'A votação ainda não foi aberta. Nenhum voto foi gravado.' :
          'Não consegui confirmar agora. Você pode tentar novamente.';
      } finally { submitting = false; confirm.disabled = model.state !== 'open' && !demo; }
    }, 'primary');
    confirm.disabled = (!demo && model.state !== 'open') || !complete();
    const nav = e('div', null, {class:'fx-nav'});
    nav.append(btn('Voltar', () => { step--; render(true); }), confirm);
    draw([top, e('div', null, {class:'fx-track','aria-hidden':'true'}), heading('Revise suas escolhas'), e('p', !demo && model.state === 'draft' ?
      'Prévia: o envio está desativado.' : 'Depois de confirmar, a cédula não pode ser editada.', {class:'fx-desc'}), list, nav, status], focus);
    card.querySelector('.fx-track').append(...categories.map(() => e('span', null, {'data-state':'done'})));
  }
  function showSlate() {
    const groups = e('div', null, {class:'fx-slate'});
    for (const c of categories) {
      const options = opts(c.id);
      const group = e('details', null, {class:'fx-group'});
      const summary = e('summary', null);
      summary.append(e('span', c.name, {class:'fx-gname'}), e('span', String(options.length), {class:'fx-gcount','aria-label':options.length + ' opções'}));
      const list = e('ul', null);
      for (const option of options) list.append(e('li', option.label));
      if (!options.length) list.append(e('li', 'Sem finalista elegível'));
      group.append(summary, list); groups.append(group);
    }
    const intro = e('p', model.reviewed ?
      'Esta é a lista revisada da final. Você pode testar a cédula inteira, mas a prévia não registra voto.' :
      'Só a Diretoria vê esta lista. A cédula ainda não registra votos.', {class:'fx-desc'});
    const preview = btn('Experimentar a cédula', () => render(true), 'primary');
    preview.disabled = categories.some(c => !opts(c.id).length);
    const actions = e('div', null, {class:'fx-actions'});
    const toggle = btn('Expandir todas', () => {
      const all = [...groups.querySelectorAll('details')];
      const next = all.some(item => !item.open);
      for (const item of all) item.open = next;
      toggle.textContent = next ? 'Recolher todas' : 'Expandir todas';
    });
    groups.addEventListener('toggle', () => { toggle.textContent = [...groups.querySelectorAll('details')].every(item => item.open) ? 'Recolher todas' : 'Expandir todas'; }, true);
    actions.append(preview, toggle);
    const top = e('div', null, {class:'fx-meta'});
    top.append(e('span', 'Prévia da Diretoria', {class:'fx-kind'}), e('span', '11 + 1 bônus', {class:'fx-count'}));
    draw([top, heading('Finalistas para validação'), intro, actions, groups]);
  }
  function bar(value, max) {
    const outer = e('div', null, {class:'fx-bar','aria-hidden':'true'});
    outer.append(e('span', null, {style:`width:${max ? Math.round(value / max * 100) : 0}%`}));
    return outer;
  }
  function panelHead(title, sub, action) {
    const head = e('div', null, {class:'fx-panel-head'});
    const left = e('div', null);
    left.append(e('h2', title), e('p', sub));
    head.append(left);
    if (action) head.append(action);
    return head;
  }
  function showTurnout(load) {
    turnout.hidden = false;
    const body = e('div', null, {'aria-live':'polite'});
    const refresh = btn('Atualizar', () => fill(), 'link');
    turnout.replaceChildren(panelHead('Quem já votou', 'Mostra só se a pessoa votou, nunca em quem.', refresh), body);
    async function fill() {
      body.replaceChildren(e('p', 'Carregando…', {class:'fx-muted'}));
      try {
        const data = await load();
        const big = e('p', null, {class:'fx-big'});
        big.append(String(data.voted), e('small', ` de ${data.total} membros votaram`));
        const list = e('ul', null, {class:'fx-people'});
        for (const m of data.members || []) {
          const li = e('li', null);
          li.append(e('span', initials(m.name), {class:'fx-avatar','aria-hidden':'true'}), e('span', m.name, {class:'fx-pname'}),
            e('span', m.voted ? 'Votou' : 'Pendente', {class:'fx-chip' + (m.voted ? ' is-yes' : '')}));
          list.append(li);
        }
        body.replaceChildren(big, bar(data.voted, data.total), list);
      } catch (err) {
        console.error('[MSY][the-end-final] comparecimento', err);
        body.replaceChildren(e('p', err?.code === '42501' ? 'Você não tem acesso a esta lista.' : 'Não consegui carregar agora.', {class:'fx-muted'}));
      }
    }
    fill();
  }
  function showTally(load) {
    tally.hidden = false;
    const body = e('div', null, {'aria-live':'polite'});
    const open = btn('Ver apuração', () => fill(), 'primary');
    tally.replaceChildren(panelHead('Apuração', 'Visível só para o Tales e a Naíra. Mostra totais por categoria, sem dizer quem votou em quem.', open), body);
    async function fill() {
      open.textContent = 'Atualizar';
      open.className = 'fx-link';
      body.replaceChildren(e('p', 'Carregando…', {class:'fx-muted'}));
      try {
        const result = await load();
        const results = e('div', null, {class:'fx-results'});
        for (const c of categories) {
          const entries = opts(c.id).map(x => ({label:x.label, count:result.counts?.[c.id]?.[x.id] ?? 0}));
          entries.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'));
          const max = entries[0]?.count || 0;
          const tie = max > 0 && entries.filter(x => x.count === max).length > 1;
          const block = e('section', null, {class:'fx-result'});
          const rows = e('ul', null, {class:'fx-rows'});
          for (const x of entries) {
            const row = e('li', null, {class:'fx-row' + (max > 0 && x.count === max ? ' is-top' : '')});
            const name = e('span', x.label, {class:'fx-rname'});
            if (tie && x.count === max) name.append(e('span', 'empate', {class:'fx-tie'}));
            row.append(name, e('span', `${x.count} ${x.count === 1 ? 'voto' : 'votos'}`, {class:'fx-rnum'}), bar(x.count, result.total || max));
            rows.append(row);
          }
          block.append(e('h3', c.name), rows);
          results.append(block);
        }
        const big = e('p', null, {class:'fx-big'});
        big.append(String(result.total), e('small', result.total === 1 ? ' cédula registrada' : ' cédulas registradas'));
        body.replaceChildren(big, results);
      } catch (err) {
        console.error('[MSY][the-end-final] apuração', err);
        body.replaceChildren(e('p', err?.code === '42501' ? 'A apuração é restrita.' : 'Não consegui carregar a apuração.', {class:'fx-muted'}));
      }
    }
  }
  function banner(label) { mode.textContent = label; mode.hidden = false; }
  function fixture(c) {
    const labels = c.id === 'momento' ? ['A primeira entrega','O encontro de dezembro'] :
      c.id === 'meme' ? ['O microfone aberto','O print da madrugada'] :
      c.kind === 'bonus' ? ['Tales','T4'] : ['Pessoa fictícia A','Pessoa fictícia B','Pessoa fictícia C'];
    return labels.map((label, i) => ({id:String(i), label}));
  }
  function demoTurnout() {
    const names = ['Pessoa fictícia A','Pessoa fictícia B','Pessoa fictícia C','Pessoa fictícia D','Pessoa fictícia E','Pessoa fictícia F'];
    const members = names.map((name, i) => ({name, voted:i % 3 !== 0}));
    members.sort((a, b) => a.voted - b.voted || a.name.localeCompare(b.name, 'pt-BR'));
    return Promise.resolve({total:names.length, voted:members.filter(m => m.voted).length, members});
  }
  function demoTally() {
    const counts = {};
    for (const c of categories) counts[c.id] = Object.fromEntries(opts(c.id).map((x, i) => [x.id, Math.max(0, 4 - i * 2 + (c.id.length % 2))]));
    return Promise.resolve({total:4, counts});
  }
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
  document.addEventListener('DOMContentLoaded', async () => {
    if (demo) {
      banner('Demonstração com dados fictícios · nenhum voto será gravado');
      model = {state:'open', slate:Object.fromEntries(categories.map(c => [c.id, fixture(c)]))};
      render();
      showTurnout(demoTurnout);
      showTally(demoTally);
      return;
    }
    try {
      await loadPortal();
      if (!window.MSY?.Auth) throw new Error('Portal indisponível');
      ({db} = window.MSY);
      if (!await window.MSY.Auth.requireAuth()) return;
      model = await rpc('snapshot');
      if (model.canTurnout) showTurnout(() => rpc('turnout'));
      if (model.state === 'draft') {
        if (!model.admin) return message('A votação ainda não abriu.', 'A lista de finalistas está em validação. Assim que abrir, a cédula aparece aqui.');
        banner('Prévia da Diretoria · votação não aberta');
        return showSlate();
      }
      banner('Votação final · 1 escolha por categoria');
      if (model.savedAt) saved();
      else if (model.state === 'closed') message('Votação encerrada.', 'Os vencedores serão anunciados na noite da premiação.', 'lock');
      else render();
      if (model.canTally) showTally(() => rpc('tally'));
    } catch (err) {
      console.error('[MSY][the-end-final] carregar', err);
      message('Votação indisponível.', err?.code === '42501' ? 'Esta etapa é destinada aos membros ativos do Portal.' :
        'Não foi possível carregar a cédula do Portal agora.', 'lock');
    }
  });
})();
