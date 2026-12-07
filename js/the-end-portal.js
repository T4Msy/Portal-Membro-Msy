'use strict';
(() => {
  const panel = document.querySelector('#end-panel');
  const section = document.querySelector('#end-admin');
  const categories = window.MSYTheEndCategories;
  const bucket = 'the-end-meme-2026';
  const maxMedia = 20 * 1024 * 1024;
  const accepted = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov'};
  const byExt = Object.fromEntries(Object.entries(accepted).map(([k,v])=>[v,k]));
  const own = (o,k) => Object.hasOwn(o,k);
  const el = (tag, text, attrs={}) => {
    const node=document.createElement(tag);
    if (text!=null) node.textContent=text;
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
    return node;
  };
  const badge = kind => ({prize:'Prêmio oficial · vale prêmio',recognition:'Reconhecimento da casa · sem prêmio material',joke:'Brincadeira · sem prêmio material',bonus:'Categoria especial · sem prêmio material'})[kind];
  const notice = (node,message) => node.replaceChildren(el('p',message,{role:'status'}));
  let db,profile,model;
  async function rpc(name,args) {
    const {data,error}=await db.rpc(name,args);
    if(error)throw error;
    return data;
  }
  function safeError(error) {
    if(error?.code==='42501')return 'Seu perfil não tem acesso a esta etapa.';
    if(error?.code==='PGRST202'||error?.code==='PGRST205')return 'O acesso às indicações ainda está sendo preparado no Portal.';
    if(error?.code==='22023')return 'Confira as categorias, a pergunta final e o anexo antes de enviar. Se a lista de membros mudou, recarregue a página.';
    if(error?.code==='55000')return 'A rodada foi fechada. Suas últimas indicações salvas continuam registradas.';
    return 'Não consegui concluir agora. Tente novamente.';
  }
  function showGuide() {
    const node=document.querySelector('#end-guide');
    for(const cat of categories.filter(item=>item.kind!=='bonus')) {
      const item=el('article');
      item.append(el('span',badge(cat.kind)),el('h3',cat.name),el('p',cat.desc));
      node.append(item);
    }
  }
  function mediaType(file) {
    const ext=file.name.toLowerCase().split('.').at(-1);
    if(own(accepted,file.type))return file.type;
    if(file.type && file.type!=='application/octet-stream')return null;
    const key=ext==='jpeg'?'jpg':ext;
    return own(byExt,key)?byExt[key]:null;
  }
  async function saveBallot({picks,file}) {
    const before=model.picks?.meme?.media_path??null;
    let uploaded=null;
    try {
      if(file) {
        const mime=mediaType(file);
        if(!mime||file.size<1||file.size>maxMedia)throw new Error('Anexe uma imagem ou um vídeo de até 20 MB.');
        if(!picks?.meme?.title?.trim())throw new Error('Escreva o título do meme antes de anexar a mídia.');
        const path=profile.id+'/'+crypto.randomUUID()+'.'+accepted[mime];
        const {error}=await db.storage.from(bucket).upload(path,file,{contentType:mime,upsert:false,cacheControl:'0'});
        if(error)throw new Error('O anexo não foi enviado. A indicação anterior não mudou.');
        uploaded=path;
        picks={...picks,meme:{...picks.meme,media_path:path}};
      }
      const result=await rpc('the_end_nom_save',{p_picks:picks});
      model={...model,...result,needsReview:false};
      const after=result.picks?.meme?.media_path??null;
      if(before&&before!==after)void db.storage.from(bucket).remove([before]).catch(()=>{});
      return result;
    } catch(error) {
      if(uploaded && /^(22|23|42|55)/.test(error?.code??''))void db.storage.from(bucket).remove([uploaded]).catch(()=>{});
      throw new Error(error instanceof Error ? error.message : safeError(error));
    }
  }
  function wizard() {
    window.MSYTheEndWizard.mount(panel,{...model,categories,onSubmit:saveBallot});
  }
  function mediaButton(path) {
    const wrapper=el('span');
    const button=el('button','Preparar link do anexo',{type:'button'});
    const status=el('span',null,{role:'status'});
    wrapper.append(button,status);
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try {
        const {data,error}=await db.storage.from(bucket).createSignedUrl(path,120,{download:true});
        if(error||!data?.signedUrl)throw error||new Error();
        const url=new URL(data.signedUrl);
        if(url.protocol!=='https:'&&url.hostname!=='localhost'&&url.hostname!=='127.0.0.1')throw new Error();
        status.replaceChildren(el('a','Baixar anexo (link válido por 2 min)',{href:url.href,rel:'noreferrer noopener',target:'_blank'}));
      } catch { status.textContent='Não consegui preparar o anexo. Você pode tentar de novo.'; }
      finally {button.disabled=false;}
    });
    return wrapper;
  }
  async function renderAdmin() {
    const data=await rpc('the_end_nom_admin');
    section.hidden=false;
    window.MSYTheEndAdmin.mount(section,{
      data,
      categories,
      makeMediaButton:mediaButton,
      onRefresh:async()=>rpc('the_end_nom_admin'),
      onToggle:async next=>{
        const changed=await rpc('the_end_nom_set_open',{p_open:next});
        model={...model,open:changed.open};
        wizard();
        return rpc('the_end_nom_admin');
      }
    });
  }
  document.addEventListener('DOMContentLoaded',async()=>{
    try {
      showGuide();
      if(!window.MSY?.Auth||!window.MSYTheEndWizard||!window.MSYTheEndAdmin)throw new Error();
      ({db}=window.MSY);
      const current=await window.MSY.Auth.requireAuth();
      if(!current)return;
      model=await rpc('the_end_nom_bootstrap');
      profile=model.member;
      wizard();
      if(model.admin){
        section.hidden=false;
        const button=el('button','Ver gestão das indicações',{type:'button'});
        const status=el('p',null,{role:'status'});
        section.append(button,status);
        button.addEventListener('click',async()=>{
          button.disabled=true;
          try { await renderAdmin(); }
          catch(error){status.textContent=safeError(error);button.disabled=false;}
        });
      }
    } catch(error) {notice(panel,safeError(error));}
  });
})();
