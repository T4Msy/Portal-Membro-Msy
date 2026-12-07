/* One-category-at-a-time flow; persistence is supplied by the host. */
(() => {
  'use strict';
  const B = 20 * 1024 * 1024;
  const types = { 'image/jpeg': /\.jpe?g$/i, 'image/png': /\.png$/i, 'image/webp': /\.webp$/i, 'image/gif': /\.gif$/i, 'video/mp4': /\.mp4$/i, 'video/webm': /\.webm$/i, 'video/quicktime': /\.mov$/i };
  const accept = Object.keys(types).join(',') + ',.jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.mov';
  // The final type and size are also checked by the host and the private bucket.
  function mediaType(file) {
    if (Object.hasOwn(types, file.type)) return file.type;
    if (file.type && file.type !== 'application/octet-stream') return null;
    return Object.keys(types).find(type => types[type].test(file.name)) || null;
  }
  const marks = { prize: 'Premiação oficial · Vale prêmio', recognition: 'Reconhecimento da casa · Sem prêmio', joke: 'Categoria da casa · Brincadeira · Sem prêmio', bonus: 'Categoria especial · Sem prêmio' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const gem = '<svg aria-hidden="true" viewBox="0 0 20 20"><path d="M10 1c.65 5.25 3.75 8.35 9 9-5.25.65-8.35 3.75-9 9-.65-5.25-3.75-8.35-9-9 5.25-.65 8.35-3.75 9-9Z" fill="currentColor"/></svg>';
  let sequence = 0;
  const mounts = new WeakMap();

  function mount(panel, opts) {
    if (!panel || !opts || !Array.isArray(opts.categories) || !opts.categories.length) return;
    mounts.get(panel)?.();
    const categories = opts.categories;
    const roster = Array.isArray(opts.roster) ? opts.roster : [];
    const byId = new Map(roster.map(person => [String(person.id), String(person.name)]));
    const ns = 'end-wizard-' + (++sequence);
    const mediaKey = 'meme';
    const storyKey = 'momento';
    const bonusKey = 'melhor_pessoa';
    const bonusLabels = {tales:'Tales',t4:'T4'};
    const isStory = c => c?.id === storyKey || c?.id === mediaKey;
    const rosterFor = c => c.id === 'revelacao' ? roster.filter(p => p.eligibleRevelacao === true) : roster;
    const draft = Object.fromEntries(categories.filter(c => !isStory(c) && c.id !== bonusKey).map(c => [
      c.id,
      new Set((Array.isArray(opts.picks?.[c.id]) ? opts.picks[c.id] : []).map(String).filter(id => rosterFor(c).some(p => String(p.id) === id)))
    ]));
    let meme = { title: opts.picks?.meme?.title || '', credits: opts.picks?.meme?.credits || '', media_path: opts.picks?.meme?.media_path || '' };
    let bonus = Object.hasOwn(bonusLabels,opts.picks?.[bonusKey]) ? opts.picks[bonusKey] : '';
    let moment = { title: opts.picks?.momento?.title || '', context: opts.picks?.momento?.context || '' };
    let file = null, fileURL = '', kind = null, step = 0, dir = 'next', savedAt = opts.savedAt || null, pending = false, finished = false;
    let persisted = Boolean(savedAt);
    let needsReview = Boolean(opts.needsReview);
    const open = Boolean(opts.open);
    const titleId = ns + '-heading';
    const mediaId = ns + '-file';
    const stepText = num => String(num).padStart(2, '0');
    const fresh = () => {
      const all = {};
      for (const [id, ids] of Object.entries(draft)) if (ids.size) all[id] = [...ids];
      if (meme.title.trim()) {
        all.meme = { title: meme.title.trim(), credits: meme.credits.trim() };
        if (meme.media_path) all.meme.media_path = meme.media_path;
      }
      if (moment.title.trim()) all.momento = { title: moment.title.trim(), context: moment.context.trim() };
      if(bonus) all[bonusKey]=bonus;
      return all;
    };
    const hasStep = c => c.id === mediaKey ? Boolean(meme.title.trim()) : c.id === storyKey ? Boolean(moment.title.trim()) : c.id === bonusKey ? Boolean(bonus) : Boolean(draft[c.id]?.size);
    const complete = () => categories.every(hasStep);
    const readyMeme = () => !((meme.credits.trim() || file || meme.media_path) && !meme.title.trim());
    const ownerName = String(opts.member?.name ?? '').trim();
    const ownerId = String(opts.member?.id ?? '');
    const releaseFile = () => { if (fileURL) URL.revokeObjectURL(fileURL); fileURL = ''; file = null; kind = null; };
    function setTitleFocus() {
      const title = panel.querySelector('#' + titleId);
      if (!title) return;
      title.focus({ preventScroll: true });
      const box = panel.getBoundingClientRect();
      if (box.top < 0 || box.top > window.innerHeight * .78) {
        panel.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    }
    function notify(text) {
      const node = panel.querySelector('[data-notice]');
      if (node) node.textContent = text || '';
    }
    function checkMeme() {
      if (readyMeme()) return true;
      notify('Dê um título ao meme antes de continuar com os créditos ou o anexo.');
      panel.querySelector('[data-meme-title]')?.focus();
      return false;
    }
    function move(index) {
      if (pending) return;
      if (index > step && categories[step]) {
        const current=categories[step];
        if (current.id === mediaKey && !checkMeme()) return;
        if (!hasStep(current)) {
          notify(current.id === mediaKey ? 'Escreva o título do meme para continuar.' : current.id === storyKey ? 'Dê um título ao momento para continuar.' : current.id === bonusKey ? 'Escolha Tales ou T4 para continuar.' : 'Indique pelo menos uma pessoa nesta categoria para continuar.');
          panel.querySelector(current.id === mediaKey ? '[data-meme-title]' : current.id === storyKey ? '[data-moment-title]' : current.id === bonusKey ? '[data-bonus]' : '[data-person]')?.focus();
          return;
        }
      }
      dir = index < step ? 'back' : 'next';
      step = index; finished = false;
      render(true);
    }
    function meter() {
      const inReview = step === categories.length;
      return '<div class="ew-status"><span>INDICAÇÕES PARA O THE END</span><span>' + (finished ? 'CONCLUÍDO' : inReview ? 'REVISÃO' : 'CATEGORIA ' + stepText(step + 1) + ' / ' + stepText(categories.length)) + '</span></div>'
        + '<div class="ew-meter" role="progressbar" aria-label="Progresso nas categorias" aria-valuemin="0" aria-valuemax="' + categories.length + '" aria-valuenow="' + (inReview || finished ? categories.length : step + 1) + '">' + categories.map((_,i) => '<span class="' + (i < step || finished ? 'is-past' : i === step ? 'is-current' : '') + '"></span>').join('') + '</div>';
    }
    const footer = content => '<div class="ew-nav">' + content + '</div>';
    const button = (label, action, style='') => '<button type="button" class="ew-btn ' + style + '" data-action="' + action + '">' + label + '</button>';
    function mediaField() {
      const chosen = file ? '<div class="ew-file-card">' + (fileURL && kind?.startsWith('image/') ? '<img src="' + esc(fileURL) + '" alt="" width="54" height="54">' : '<span class="ew-file-icon" aria-hidden="true">' + gem + '</span>') + '<div><strong>' + esc(file.name) + '</strong><span>' + (file.size / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB</span></div>' + button('Remover', 'remove', 'ew-btn-sub') + '</div>'
        : (meme.media_path ? '<div class="ew-file-card"><span class="ew-file-icon" aria-hidden="true">' + gem + '</span><div><strong>Mídia já enviada</strong><span>Você pode substituir ou remover este anexo.</span></div>' + button('Remover', 'remove', 'ew-btn-sub') + '</div>' : '');
      return '<div class="ew-fields"><label>Título do meme<input maxlength="100" type="text" value="' + esc(meme.title) + '" data-meme-title placeholder="Ex.: A call das três da manhã"></label>'
        + '<label>Créditos <span class="ew-optional">opcional</span><input maxlength="150" type="text" value="' + esc(meme.credits) + '" data-meme-credits placeholder="Quem participou? Pode colocar mais de um nome."></label>'
        + '<div class="ew-upload"><div><strong>Mídia <span class="ew-optional">opcional</span></strong><p id="' + ns + '-media-help">Uma imagem ou vídeo de até 20 MB.</p></div><label class="ew-btn ew-btn-out ew-upload-label" for="' + mediaId + '">' + (chosen ? 'Trocar mídia' : 'Anexar mídia') + '</label><input id="' + mediaId + '" class="ew-file-input" data-file type="file" aria-describedby="' + ns + '-media-help" aria-label="' + (chosen ? 'Trocar mídia' : 'Anexar mídia') + '" accept="' + accept + '"></div>' + chosen + '</div>';
    }
    function momentField() {
      return '<div class="ew-fields"><label>Título do momento<input maxlength="100" type="text" value="' + esc(moment.title) + '" data-moment-title placeholder="Ex.: A primeira entrega da Masayoshi"></label>'
        + '<label>O que aconteceu? <span class="ew-optional">opcional</span><input maxlength="320" type="text" value="' + esc(moment.context) + '" data-moment-context placeholder="Conte em uma frase o que marcou esse momento."></label></div>';
    }
    function bonusField() {
      return '<fieldset class="ew-options"><legend class="ew-sr">Escolha uma opção</legend>' + Object.entries(bonusLabels).map(([id,label]) => '<label class="ew-person"><input type="radio" name="' + ns + '-bonus" data-bonus value="' + id + '"' + (bonus===id?' checked':'') + '><span class="ew-tick" aria-hidden="true">✓</span><span>' + label + '</span></label>').join('') + '</fieldset>';
    }
    function people(c) {
      const opts=rosterFor(c);
      if (!opts.length) return '<p class="ew-dim">Nenhum membro está disponível nesta categoria.</p>';
      return '<fieldset class="ew-options"><legend class="ew-sr">Indique pelo menos um membro. Você pode escolher mais de um.</legend>' + opts.map(person => {
        const id = String(person.id);
        const isMe = id === ownerId;
        return '<label class="ew-person"><input type="checkbox" data-person value="' + esc(id) + '"' + (draft[c.id].has(id) ? ' checked' : '') + '>'
          + '<span class="ew-tick" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="m4 10 4 4 8-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span>' + esc(person.name) + (isMe ? ' <small>Você</small>' : '') + '</span></label>';
      }).join('') + '</fieldset>';
    }
    function category() {
      const c = categories[step];
      return '<div class="ew-frame ew-' + dir + '"><div class="ew-category-head"><span class="ew-gem" aria-hidden="true">' + gem + '</span><div class="ew-kicker ew-' + esc(c.kind) + '">' + esc(marks[c.kind] || marks.recognition) + '</div><h2 id="' + titleId + '" tabindex="-1">' + esc(c.name) + '</h2><p>' + esc(c.desc) + '</p></div>'
        + (c.id === mediaKey ? mediaField() : c.id === storyKey ? momentField() : c.id === bonusKey ? bonusField() : '<div class="ew-selection"><span>Indique pelo menos uma pessoa. Pode marcar várias.</span><strong data-count aria-live="polite"></strong></div>' + people(c))
        + '<p class="ew-notice" data-notice role="alert"></p>' + footer((step ? button('Voltar', 'back', 'ew-btn-out') : '')
          + button(step + 1 === categories.length ? 'Revisar indicações' : 'Próxima categoria', 'next', 'ew-btn-primary')) + '</div>';
    }
    function reviewTitle(c, index, readonly) {
      if (readonly) return '';
      return '<button type="button" class="ew-btn ew-btn-sub" data-edit="' + index + '" aria-label="Editar ' + esc(c.name) + '">Editar</button>';
    }
    function summary(readonly) {
      return '<ul class="ew-summary">' + categories.map((c,i) => {
        const names = c.id === mediaKey ? (meme.title.trim() ? [meme.title.trim()] : []) : c.id === storyKey ? (moment.title.trim() ? [moment.title.trim()] : []) : c.id === bonusKey ? (bonus ? [bonusLabels[bonus]] : []) : [...draft[c.id]].map(id => byId.get(id)).filter(Boolean);
        return '<li><div><span class="ew-summary-kind">' + esc(marks[c.kind] || marks.recognition) + '</span><strong>' + esc(c.name) + '</strong><p>'
          + (names.length ? esc(names.join(', ')) : 'Sem indicação') + '</p>' + (c.id === mediaKey && names.length && (meme.credits.trim() || file || meme.media_path) ? '<p class="ew-dim">' + (meme.credits.trim() ? 'Créditos: ' + esc(meme.credits.trim()) : '') + (file || meme.media_path ? (meme.credits.trim() ? ' · ' : '') + 'Com mídia' : '') + '</p>' : '') + (c.id === storyKey && moment.context.trim() ? '<p class="ew-dim">' + esc(moment.context.trim()) + '</p>' : '') + '</div>'
          + reviewTitle(c, i, readonly) + '</li>';
      }).join('') + '</ul>';
    }
    function review() {
      const count = Object.keys(fresh()).length;
      const total = categories.length;
      return '<div class="ew-frame ew-' + dir + '"><div class="ew-category-head"><span class="ew-gem" aria-hidden="true">' + gem + '</span><div class="ew-kicker">ÚLTIMA OLHADA</div><h2 id="' + titleId + '" tabindex="-1">Antes de enviar</h2>'
        + '<p>' + (count === total ? 'Todas as etapas respondidas. Confira as indicações. Enviar aqui não decide o resultado.'
          : count + ' de ' + total + ' etapas respondidas. Complete todas para enviar.') + '</p></div>' + summary(false)
        + '<p class="ew-notice" data-notice role="alert"></p>' + footer(button('Voltar', 'back', 'ew-btn-out') + '<button type="button" data-action="submit" class="ew-btn ew-btn-primary"' + (count === total ? '' : ' disabled') + '>' + (persisted ? 'Salvar alterações' : 'Enviar indicações') + '</button>') + '</div>';
    }
    function stop() {
      const isSaved = finished || persisted;
      return '<div class="ew-frame ew-quiet"><div class="ew-category-head"><span class="ew-gem" aria-hidden="true">' + gem + '</span><div class="ew-kicker">' + (finished ? 'INDICAÇÕES ENVIADAS' : 'RODADA FECHADA') + '</div><h2 id="' + titleId + '" tabindex="-1">'
        + (finished ? (opts.demo ? 'Teste concluído.' : 'Indicações registradas.') : 'A rodada está fechada.') + '</h2><p>'
        + (finished ? (opts.demo ? 'Nada foi salvo na apuração do evento.' : 'Suas escolhas foram registradas. Você pode editar enquanto a rodada estiver aberta.') : (isSaved ? 'Estas são as suas indicações. Agora elas não podem ser editadas.' : 'Quando a organização abrir a rodada, você poderá indicar quem entra em cada categoria.'))
        + '</p></div>' + (isSaved ? summary(true) : '') + (finished && open ? footer(button('Rever e editar', 'edit-after', 'ew-btn-primary')) : '') + '</div>';
    }
    function refreshChoice(c) {
      const count = panel.querySelector('[data-count]');
      if (count) {
        const n = draft[c.id]?.size || 0;
        count.textContent = n === 1 ? '1 escolhido' : n + ' escolhidos';
      }
    }
    function render(focus) {
      panel.innerHTML = '<section class="end-wizard" aria-labelledby="' + titleId + '">'
        + ((opts.demo || ownerName) ? '<div class="ew-owner">' + (opts.demo ? '<span>PRÉVIA PRIVADA</span>' : '') + (ownerName ? '<span>' + esc(ownerName) + '</span>' : '') + '</div>' : '')
        + (needsReview && !finished ? '<p class="ew-notice" role="status">A lista foi atualizada depois do seu envio. As escolhas válidas estão mantidas. Revise as etapas e salve quando terminar.</p>' : '')
        + (open && !finished ? meter() : '') + (finished || !open ? stop() : step === categories.length ? review() : category()) + '</section>';
      if (open && !finished && step < categories.length) refreshChoice(categories[step]);
      if (focus) setTitleFocus();
    }
    const click = async ev => {
      const control = ev.target.closest('button');
      if (!control || !panel.contains(control) || pending) return;
      if (control.hasAttribute('data-edit')) { move(Number(control.dataset.edit)); return; }
      switch(control.dataset.action) {
        case 'back': move(Math.max(0, step - 1)); break;
        case 'next': move(step + 1); break;
        case 'edit-after': move(0); break;
        case 'remove':
          releaseFile(); meme.media_path = ''; render(false);
          panel.querySelector('[data-file]')?.focus();
          break;
        case 'submit': {
          if (!readyMeme() || !complete() || typeof opts.onSubmit !== 'function') return;
          pending = true;
          const orig = control.textContent; control.disabled = true; control.textContent = 'Enviando…';
          const scope = panel.querySelector('.end-wizard');
          scope?.setAttribute('aria-busy', 'true');
          try {
            const result = await opts.onSubmit({ picks: fresh(), file });
            if (result?.picks?.meme) meme = { title: result.picks.meme.title || '', credits: result.picks.meme.credits || '', media_path: result.picks.meme.media_path || '' };
            if (result?.picks?.momento) moment = { title: result.picks.momento.title || '', context: result.picks.momento.context || '' };
            releaseFile();
            savedAt = result?.savedAt || new Date().toISOString();
            persisted = true; needsReview = false; finished = true; render(true);
          } catch(err) {
            scope?.removeAttribute('aria-busy');
            control.disabled = false; control.textContent = orig;
            notify(err?.message || 'Não foi possível enviar. Revise as indicações e tente novamente.');
          } finally { pending = false; }
          break;
        }
      }
    };
    const change = ev => {
      const node = ev.target;
      const c = categories[step];
      if (!c) return;
      if(node.matches('[data-bonus]') && c.id === bonusKey && node.checked && Object.hasOwn(bonusLabels,node.value)){bonus=node.value;notify('');return;}
      if (node.matches('[data-person]') && draft[c.id] && rosterFor(c).some(p=>String(p.id)===node.value)) {
        if (node.checked) draft[c.id].add(node.value); else draft[c.id].delete(node.value);
        if (hasStep(c)) notify('');
        refreshChoice(c);
      }
      if (node.matches('[data-file]')) {
        const candidate = node.files?.[0];
        if (!candidate) return;
        const match = mediaType(candidate);
        if (!match || !candidate.size || candidate.size > B) {
          notify('Escolha uma imagem JPG, PNG, WebP ou GIF, ou vídeo MP4, WebM ou MOV, de até 20 MB.');
          node.value = ''; return;
        }
        // Keep the previous persisted path implicit until a replacement is successfully saved.
        releaseFile(); file = candidate; kind = match;
        if (match.startsWith('image/')) fileURL = URL.createObjectURL(candidate);
        render(false);
        panel.querySelector('[data-action="remove"]')?.focus();
      }
    };
    const input = ev => {
      const node = ev.target;
      if (node.matches('[data-meme-title]')) meme.title = node.value;
      else if (node.matches('[data-meme-credits]')) meme.credits = node.value;
      else if (node.matches('[data-moment-title]')) moment.title = node.value;
      else if (node.matches('[data-moment-context]')) moment.context = node.value;
      else return;
      if (readyMeme()) notify('');
      if (categories[step]) refreshChoice(categories[step]);
    };
    panel.addEventListener('click', click);
    panel.addEventListener('change', change);
    panel.addEventListener('input', input);
    render(false);
    const dispose = () => {
      if (mounts.get(panel) === dispose) mounts.delete(panel);
      releaseFile();
      panel.removeEventListener('click', click);
      panel.removeEventListener('change', change);
      panel.removeEventListener('input', input);
    };
    mounts.set(panel, dispose);
    return dispose;
  }
  window.MSYTheEndWizard = { mount, mediaType };
})();
