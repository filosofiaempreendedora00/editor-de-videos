// Editor de vídeos — interface. Sem build: JS puro.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = {
  status: null,
  p: null,          // projeto
  c: null,          // dados calculados pelo servidor (trechos, legendas, inserções)
  history: [], future: [],
  wave: [],
  curWord: -1,
  ovEls: {},
  motionEls: {},
  sel: null,        // [i0, i1]
  filter: 'all',
  lastOut: 0,
  formatos: [],
};

const ENGINE_LABEL = {
  regras: 'Regras locais (grátis)',
  ollama: 'IA local Ollama (grátis)',
  claude_api: 'Claude API (pago)',
};
const TYPE_INFO = {
  text: ['Aa', 'Texto'], media: ['▣', 'B-roll'], motion: ['✦', 'Motion'], sfx: ['♪', 'Som'],
  zoom: ['⊕', 'Zoom'], flash: ['✺', 'Flash'], transition: ['☀', 'Transição'], behind: ['◐', 'Texto atrás'], perspective: ['◇', '3D'],
  emphasis: ['★', 'Destaque'], greenscreen: ['🟩', 'Tela verde'],
};
const TOPO_H = 0.40, TOPO_DY = 0.13, MEIO_S = 1.0, HEAD_TOP = 0.15;   // telas divididas (mesmos números do render)
// TV numa sala de verdade (render.TV_SALA): janela que acompanha a TV na sala e o retângulo da tela dentro dela
const TV_SALA = { file: 'tv_sala_estavel.mp4', alpha: 'tv_sala_estavel_alpha.webm', margin: 8, x0: 193, vx: 0, y0: 80, cw: 640, dur: 23.3, sx: 105, sy: 166, sw: 430, sh: 238 };
const VISUAL = new Set(['text', 'media', 'motion', 'behind', 'perspective', 'emphasis', 'greenscreen']);
const SOURCE_HINT = {
  wikipedia: 'Fotos reais de pessoas, empresas, lugares e eventos citados — e prints de artigos.',
  commons: 'Fotos históricas, documentos, mapas, ilustrações e vídeos (Wikimedia Commons).',
  arquivo: 'Filmes antigos de domínio público — ótimos para metáforas visuais. Busque em inglês.',
  nasa: 'Imagens e vídeos da NASA (domínio público).',
  noticias: 'Manchetes recentes: vira um card limpo com logo, título e foto da matéria. (RSS para uso pessoal)',
  site: 'Cole a URL de qualquer página para virar um card de manchete ou um print.',
  meus: 'Arquivos que você já subiu ou baixou neste projeto.',
};

// ------------------------------------------------------------------ utilidades
const fmt = (t) => {
  t = Math.max(0, t || 0);
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
};
async function api(path, opts = {}) {
  const o = { ...opts };
  if (o.json !== undefined) {
    o.body = JSON.stringify(o.json);
    o.headers = { 'Content-Type': 'application/json' };
    delete o.json;
  }
  const r = await fetch(path, o);
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = await r.json(); msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch {}
    throw new Error(msg);
  }
  return r.json();
}
function toast(msg, err = false, ms = 3500, action = null) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : '');
  if (action) {                                     // botão no aviso (ex.: "Desfazer"), some junto com ele
    const b = document.createElement('button');
    b.className = 'toast-act'; b.textContent = action.label;
    b.onclick = () => { clearTimeout(toast._t); t.classList.add('hidden'); action.fn(); };
    t.appendChild(b);
  }
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function show(view) {
  $$('.view').forEach(v => v.classList.toggle('hidden', v.id !== view));
  if (view === 'home' || view === 'editor') state.edView = view;     // de onde o "2 · Edição" volta
  renderSteps(view);
}

// MENU DAS ETAPAS (pedido dele, 03/11): 1 Roteiros → 2 Edição → 3 Agenda, a atual "apertada". UM menu só (#steps),
// fixo no topo e centralizado: não muda de lugar entre as telas, nem no editor (a barra dele reserva o meio, .top-c).
// Referências moram dentro da Edição (link ao lado dos projetos); Formatos saiu do menu.
const STEPS = [['roteiros', 'Roteiros'], ['edicao', 'Edição'], ['agenda', 'Agenda']];
function telaAtual() { return $$('.view').find(v => !v.classList.contains('hidden'))?.id || 'home'; }
function renderSteps(view = telaAtual()) {
  const n = $('#steps');
  if (!n) return;
  const ativo = { roteiros: 'roteiros', agenda: 'agenda' }[view] || 'edicao';
  n.dataset.tema = ['roteiros', 'agenda', 'refs'].includes(view) ? 'claro' : 'escuro';
  n.innerHTML = STEPS.map(([k, t], i) => `<button data-step="${k}" class="${ativo === k ? 'on' : ''}"
    ${ativo === k ? 'aria-current="page"' : ''}><i>${i + 1}</i>${t}</button>`).join('<span class="steps-sep" aria-hidden="true"></span>');
  document.documentElement.style.setProperty('--steps-w', n.offsetWidth + 'px');
}
function goStep(k) {
  $('#video').pause();
  const aqui = telaAtual();
  if ((k === 'roteiros' && aqui !== 'roteiros') || (k === 'agenda' && aqui !== 'agenda') || (k === 'edicao' && aqui !== 'home'))
    window.scrollTo(0, 0);                       // cada etapa abre no topo (a rolagem da anterior não "empurra" a seguinte)
  if (k === 'roteiros') return loadRoteiros();
  if (k === 'agenda') return loadAgenda();
  if (aqui === 'home') return;
  // 2 · Edição: de Roteiros/Agenda volta para o vídeo aberto (se era lá que ele estava); senão, a lista de projetos
  if (aqui !== 'editor' && aqui !== 'refs' && state.p && state.edView === 'editor') {
    show('editor'); history.replaceState(null, '', '#' + state.p.id);
    return setTimeout(() => { layoutFrame(); drawTimeline(); }, 30);
  }
  return loadHome();
}
document.addEventListener('click', e => { const b = e.target.closest('#steps [data-step]'); if (b) goStep(b.dataset.step); });
async function waitJob(id, onProgress) {
  while (true) {
    const j = await api(`/api/jobs/${id}`);
    onProgress && onProgress(j);
    if (j.status === 'done') return j;
    if (j.status === 'error') throw new Error(j.message || 'Falhou');
    await new Promise(r => setTimeout(r, 700));
  }
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mediaUrl = (f) => `/media/${state.p.id}/${f}`;
const assetUrl = (f) => mediaUrl('assets/' + encodeURIComponent(f));
const isVideo = f => /\.(mp4|mov|m4v|webm|mkv)$/i.test(f || '');
const uid = () => Math.random().toString(36).slice(2, 10);
function dialog(html) {
  // troca o elemento: os cliques de diálogos anteriores não se acumulam
  const old = $('#dialog-body'), body = old.cloneNode(false);
  old.replaceWith(body);
  body.innerHTML = html;
  $('#dialog').classList.remove('hidden');
  return body;
}
$$('[data-close]').forEach(b => b.onclick = () => b.closest('.modal').classList.add('hidden'));

async function loadStatus() {
  state.status = await api('/api/status');
  state.formatos = await api('/api/formatos');
  const eng = state.status.engines;
  const opts = Object.entries(ENGINE_LABEL).map(([k, v]) =>
    `<option value="${k}" ${eng[k] ? '' : 'disabled'}>${v}${eng[k] ? '' : ' — indisponível'}</option>`).join('');
  $('#opt-engine').innerHTML = opts;
  $('#plan-engine').innerHTML = opts;
  const best = eng.claude_api ? 'claude_api' : eng.ollama ? 'ollama' : 'regras';
  $('#opt-engine').value = best;
  $('#plan-engine').value = best;
  const fopts = '<option value="">Padrão</option>' + state.formatos.map(f => `<option value="${esc(f.slug)}">${esc(f.name)}</option>`).join('');
  $('#opt-formato').innerHTML = fopts;
  $('#proj-formato').innerHTML = fopts;
  if (document.activeElement !== $('#vocab')) $('#vocab').value = (state.status.vocab || []).join('\n');
}

// ------------------------------------------------------------------ início
async function loadHome() {
  show('home');
  history.replaceState(null, '', '/');
  await loadStatus();
  const list = await api('/api/projects');
  const box = $('#projects');
  box.innerHTML = list.length ? '' : '<div class="empty">Nenhum projeto ainda.</div>';
  for (const p of list) {
    const el = document.createElement('div');
    const dest = p.kanban === 'destaque';        // coluna ✦ Destaques: publicado e muito acima da média
    const pub = dest || p.kanban === 'publicado';       // está na coluna "Publicado" do kanban de roteiros
    const edit = !pub && p.kanban === 'editado';        // edição APROVADA por ele (coluna "Editado"), ainda não postado
    el.className = 'pcard' + (pub ? ' published' : '') + (dest ? ' destaque' : '') + (edit ? ' edited' : '');
    el.innerHTML = `<div class="thumb" style="background-image:url('/media/${p.id}/thumb.jpg')">${dest
        ? `<span class="pub-badge dest" title="Na coluna Destaques do kanban (${esc(p.kanban_code || '')})">✦ Destaque</span>`
        : pub ? `<span class="pub-badge" title="Na coluna Publicado do kanban (${esc(p.kanban_code || '')})">✓ Publicado</span>`
        : edit ? `<span class="pub-badge edited" title="Na coluna Editado do kanban (${esc(p.kanban_code || '')}): edição aprovada">✓ Editado</span>` : ''}</div>
      <div class="meta"><div class="name"></div><div class="sub">${fmt(p.duration)} · ${new Date(p.updated * 1000).toLocaleDateString('pt-BR')}</div></div>
      <button class="del" title="Apagar">✕</button>`;
    $('.name', el).textContent = p.name;
    el.onclick = () => openProject(p.id);
    $('.del', el).onclick = async (e) => {
      e.stopPropagation();
      if (!confirm(`Apagar o projeto "${p.name}"?`)) return;
      await api(`/api/projects/${p.id}`, { method: 'DELETE' });
      loadHome();
    };
    box.appendChild(el);
  }
}

// ------------------------------------------------------------------ envio (vídeo principal + arquivos de apoio)
const stage = { main: [], extra: [] };
const natKey = n => n.toLowerCase().split(/(\d+)/).map((t, i) => i % 2 ? t.padStart(12, '0') : t).join('');
const byName = (a, b) => natKey(a.name) < natKey(b.name) ? -1 : natKey(a.name) > natKey(b.name) ? 1 : 0;
const isVid = f => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(f.name);
const isImg = f => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic)$/i.test(f.name);
const fmtSize = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : (n / 1e6).toFixed(0) + ' MB';

function stageFiles(files, col) {
  for (const f of files) {
    if (!isVid(f) && !isImg(f)) { toast(`${f.name}: formato não suportado`, true); continue; }
    if ([...stage.main, ...stage.extra].some(x => x.name === f.name && x.size === f.size)) continue;
    // vídeos vão para a gravação principal; imagens sempre são apoio
    (col === 'extra' || !isVid(f) ? stage.extra : stage.main).push(f);
  }
  renderStage();
}

function renderStage() {
  stage.main.sort(byName);
  stage.extra.sort(byName);
  const any = stage.main.length + stage.extra.length > 0;
  $('#upstage').classList.toggle('hidden', !any);
  $('#drop').classList.toggle('compact', any);
  $('.drop-title', $('#drop')).textContent = any ? '＋ Arraste mais arquivos aqui' : 'Arraste seu vídeo cru aqui';
  const row = (f, col, k) => {
    const url = f._url || (f._url = URL.createObjectURL(f));
    const th = isVid(f) ? `<video src="${url}#t=0.5" muted preload="metadata"></video>` : `<img src="${url}">`;
    const move = isVid(f) ? `<button class="act mv" title="${col === 'main' ? 'Usar como vídeo de apoio (B-roll)' : 'Usar como parte da gravação principal'}">${col === 'main' ? '→ apoio' : '← principal'}</button>` : '';
    return `<div class="up-item" data-col="${col}" data-k="${k}">${th}
      <div class="up-name">${col === 'main' && stage.main.length > 1 ? `<b>${k + 1}.</b> ` : ''}${esc(f.name)}<div class="muted">${fmtSize(f.size)}</div></div>
      ${move}<button class="x" title="Tirar">✕</button></div>`;
  };
  $('#up-main').innerHTML = stage.main.map((f, k) => row(f, 'main', k)).join('') ||
    '<div class="hint">Falta o vídeo principal: arraste sua gravação.</div>';
  $('#up-extra').innerHTML = stage.extra.map((f, k) => row(f, 'extra', k)).join('') ||
    '<div class="hint">Opcional. Arraste aqui prints e vídeos que você quer mostrar.</div>';
  const n = stage.main.length;
  $('#up-info').textContent = n > 1 ? `${n} gravações serão juntadas nessa ordem` : '';
  $('#up-go').disabled = !n;
}

function setupDrop() {
  const drop = $('#drop');
  const over = (el, on) => el.classList.toggle('over', on);
  for (const el of [drop, ...$$('.up-col')]) {
    ['dragenter', 'dragover'].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); over(el, true); }));
    ['dragleave', 'drop'].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); over(el, false); }));
    el.addEventListener('drop', e => stageFiles([...e.dataTransfer.files], el.dataset.col === 'extra' ? 'extra' : null));
  }
  $('#file').onchange = e => { stageFiles([...e.target.files]); e.target.value = ''; };
  $('#up-add').onclick = () => $('#file').click();
  $('#up-clear').onclick = () => { stage.main = []; stage.extra = []; renderStage(); };
  $('#upstage').addEventListener('click', e => {
    const it = e.target.closest('.up-item'); if (!it) return;
    const from = stage[it.dataset.col], k = +it.dataset.k;
    if (e.target.closest('.x')) from.splice(k, 1);
    else if (e.target.closest('.mv')) (it.dataset.col === 'main' ? stage.extra : stage.main).push(from.splice(k, 1)[0]);
    else return;
    renderStage();
  });
  $('#up-go').onclick = () => upload(stage.main, stage.extra);
}

function upload(mains, extras = []) {
  // nome no formato das exportações do editor ("...-20261003-235315.mp4"): provavelmente já editado
  const exported = mains.filter(f => /-\d{8}-\d{6}\.mp4$/i.test(f.name));
  if (exported.length &&
      !confirm(`"${exported[0].name}" parece ser um vídeo EXPORTADO por este editor (já cortado e com legendas gravadas na imagem).\n\nPara editar, use o vídeo cru original. Continuar mesmo assim?`)) {
    return;
  }
  show('processing');
  $('#proc-title').textContent = mains.length > 1 ? `Enviando ${mains.length} gravações…` : 'Enviando vídeo…';
  $('#proc-msg').textContent = mains.map(f => f.name).join(', ') + (extras.length ? ` + ${extras.length} de apoio` : '');
  const fd = new FormData();
  mains.forEach(f => fd.append('file', f));
  extras.forEach(f => fd.append('extras', f));
  fd.append('language', $('#opt-lang').value);
  fd.append('engine', $('#opt-engine').value);
  fd.append('formato', $('#opt-formato').value);
  fd.append('autofill', $('#opt-autofill').checked ? 'true' : 'false');
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/projects');
  xhr.upload.onprogress = e => { if (e.lengthComputable) $('#proc-bar').style.width = (e.loaded / e.total * 100) + '%'; };
  xhr.onload = async () => {
    if (xhr.status >= 300) {
      let m = 'Falha no envio';
      try { m = JSON.parse(xhr.responseText).detail; } catch {}
      toast(m, true); loadHome(); return;
    }
    stage.main = []; stage.extra = []; renderStage();
    const { project, job } = JSON.parse(xhr.responseText);
    await processing(project.id, job.id);
  };
  xhr.onerror = () => { toast('Falha no envio', true); loadHome(); };
  xhr.send(fd);
}

async function processing(pid, jobId) {
  show('processing');
  $('#proc-title').textContent = 'Editando seu vídeo…';
  $('#proc-bar').style.width = '0%';
  try {
    await waitJob(jobId, j => {
      $('#proc-bar').style.width = (j.progress * 100) + '%';
      $('#proc-msg').textContent = j.message || '';
    });
  } catch (e) { toast('Erro no processamento: ' + e.message, true, 8000); }
  openProject(pid);
}

// ------------------------------------------------------------------ roteiros (+ inteligência + Google Drive)
const RT_ST = { ideia: 'Ideia', ideia_aprovada: 'Ideia aprovada', rascunho: 'Roteiro para aprovar', aprovado: 'Roteiro aprovado', preeditado: 'Pré-editado',
  gravado: 'Gravado', editado: 'Editado', publicado: 'Publicado', destaque: 'Destaques' };
const RT_HINT = { ideia: 'suas e da IA', ideia_aprovada: 'vão virar roteiro', rascunho: 'escritos no seu tom · falta o seu ok', aprovado: 'texto fechado',
  preeditado: 'vídeo montado, falta você gravar', gravado: 'gravação feita',
  editado: 'vídeo pronto', publicado: 'no ar', destaque: 'muito acima da média · peso máximo na inteligência' };
const rt = { items: [], ideas: [], status: Object.keys(RT_ST), sel: null, q: '', tab: 'lista', projects: [], arch: false, engine: 'claude_code', api: false };

async function loadRoteiros(tab) {
  show('roteiros');
  if (tab) rt.tab = tab;
  history.replaceState(null, '', '#roteiros');
  $$('#rt-tabs button').forEach(b => b.classList.toggle('on', b.dataset.rt === rt.tab));
  $$('.rt-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'rt-' + rt.tab));
  if (rt.tab === 'lista') await refreshBoard();
  else if (rt.tab === 'cerebro') { renderBrain(await api('/api/inteligencia')); renderDocs(await api('/api/inteligencia/docs')); }
  else renderDrive(await api('/api/drive'));
}

async function refreshBoard() {
  const [r, ids, projs] = await Promise.all([api('/api/roteiros'), api('/api/ideias'), api('/api/projects')]);
  rt.items = r.items; rt.status = r.status; rt.ideas = ids.items; rt.engine = ids.engine; rt.api = ids.api; rt.projects = projs;
  rt.formats = ids.formats || [];
  const fs = $('#rt-idea-fmt'), keep = fs?.value;
  if (fs) { fs.innerHTML = '<option value="">Livre</option>' + rt.formats.map(f => `<option value="${esc(f.slug)}">${esc(f.title.charAt(0) + f.title.slice(1).toLowerCase())}</option>`).join(''); fs.value = keep; }
  renderBoard();
  clearTimeout(rt.poll);    // ideia na fila/gerando: confere de tempos em tempos se os roteiros chegaram
  if (rt.ideas.some(i => i.status === 'na_fila' || i.status === 'gerando') && !$('#roteiros').classList.contains('hidden') && rt.tab === 'lista')
    rt.poll = setTimeout(() => { if (!rt.sel) refreshBoard(); else rt.poll = setTimeout(refreshBoard, 8000); }, 8000);
}

const fmtName = slug => { const f = (rt.formats || []).find(x => x.slug === slug); return f ? f.title.charAt(0) + f.title.slice(1).toLowerCase() : slug; };

function renderIdeas() {
  const eng = rt.engine === 'claude_api' && rt.api;
  $('#rt-engine').innerHTML = eng ? '⚡ gera na hora (Claude API, pago)' :
    `🤖 gera pelo Claude Code: depois de enviar, peça <b>"gera os roteiros"</b> no chat`;
  const open = rt.ideas.filter(i => i.status !== 'pronto').concat(rt.ideas.filter(i => i.status === 'pronto').slice(-3)).reverse();
  $('#rt-ideas').innerHTML = open.map(i => {
    const st = i.status === 'pronto' ? `<span class="rt-ist ok">✓ ${i.codes.length} roteiros: ${i.codes.join(', ')}</span>`
      : i.status === 'gerando' ? '<span class="rt-ist run">✨ escrevendo…</span>'
      : i.status === 'catalogada' ? '<span class="rt-ist wait">📌 catalogada — peça "gera os roteiros da ' + esc(i.id) + '" quando quiser</span>'
      : `<span class="rt-ist wait">⏳ na fila do Claude Code</span>`;
    return `<div class="rt-idea-item"><span class="rt-code">${esc(i.id)}</span>${rtOrigem(i)}${i.formato ? `<span class="rt-fmt">${esc(fmtName(i.formato))}</span>` : ''}<p>${esc(i.text)}</p>${st}
      ${i.error ? `<small class="rt-err">${esc(i.error)}</small>` : ''}
      ${i.status !== 'pronto' ? `<button class="rt-del" data-delidea="${esc(i.id)}" title="Cancelar este pedido">✕</button>` : ''}</div>`;
  }).join('');
}

// CANAIS (pedido dele, 03/11): nos publicados, o Instagram (canal principal — publicado = publicado nele) aceso e
// YouTube Shorts / TikTok cinza até ele marcar com um clique que também postou lá (fica no card: r.canais)
const RT_CANAIS = [
  { k: 'ig', nome: 'Instagram', curto: 'IG', svg: '<rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.1" cy="6.9" r="1.2" fill="currentColor"/>' },
  { k: 'yt', nome: 'YouTube Shorts', curto: 'Shorts', svg: '<rect x="6" y="2.5" width="12" height="19" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10.4 8.8v6.4l5.2-3.2z" fill="currentColor"/>' },
  { k: 'tt', nome: 'TikTok', curto: 'TikTok', svg: '<path d="M13.6 3h3a4.4 4.4 0 0 0 4 4v3a7.3 7.3 0 0 1-4-1.2v6.3a5.6 5.6 0 1 1-5.6-5.6c.3 0 .6 0 .9.1v3.1a2.6 2.6 0 1 0 1.7 2.4z" fill="currentColor"/>' },
];
function rtCanais(r) {
  if (!['publicado', 'destaque'].includes(r.status) || r.archived) return '';
  const on = { ...(r.canais || {}), ig: true };
  return `<div class="rt-canais">${RT_CANAIS.map(c => {
    const ok = !!on[c.k], fixo = c.k === 'ig';
    const tip = fixo ? 'Publicado no Instagram (canal principal)' : ok ? `Postado no ${c.nome} — clique para desmarcar` : `Ainda não postado no ${c.nome} — clique quando postar`;
    return `<span class="rt-ch ${c.k} ${ok ? 'on' : 'off'}" ${fixo ? '' : `data-ch="${c.k}" data-code="${esc(r.code)}" role="button"`} title="${tip}">
      <svg viewBox="0 0 24 24" aria-hidden="true">${c.svg}</svg>${c.curto}${ok ? '<i>✓</i>' : ''}</span>`;
  }).join('')}</div>`;
}
async function rtToggleCanal(code, k) {
  const r = rt.items.find(x => x.code === code);
  if (!r) return;
  const c = RT_CANAIS.find(x => x.k === k);
  r.canais = { ...(r.canais || {}), [k]: !(r.canais || {})[k] };
  renderBoard();
  await rtSave(code, { canais: r.canais }, true);
  toast(r.canais[k] ? `${code}: postado no ${c.nome} ✓` : `${code}: desmarcado do ${c.nome}`);
}

function renderBoard() {
  const q = rt.q.toLowerCase();
  const vis = rt.items.filter(r => (rt.arch || !r.archived) &&
    (!q || [r.code, r.title, r.hook, r.body, r.cta, r.notes, r.angle].join(' ').toLowerCase().includes(q)));
  const cols = rt.status.map(st => ({ st, col: vis.filter(r => r.status === st).sort((a, b) => b.code.localeCompare(a.code, undefined, { numeric: true })) }));
  // estrutura fixa: uma barra de títulos presa no topo + a área das colunas, que rola na HORIZONTAL (os títulos acompanham)
  const keepX = $('#rt-board .rt-body')?.scrollLeft ?? rt.scrollX ?? 0;
  $('#rt-board').innerHTML = `<div class="rt-heads-vp"><div class="rt-heads">${cols.map(({ st, col }) =>
    `<header class="rt-head" data-col="${st}"><b>${st === 'destaque' ? '<i class="rt-star">✦</i><em>Destaques</em>' : RT_ST[st]}${st === 'ideia' ? '<button class="rt-add" data-add-idea title="Nova ideia de vídeo">＋</button>' : ''}</b><span>${col.length}</span><small>${RT_HINT[st]}</small></header>`).join('')}</div></div>
    <div class="rt-body"><div class="rt-grid">${cols.map(({ st, col }) => `<section class="rt-col" data-col="${st}"><div class="rt-cards">${col.map(r => `<article class="rt-card ${r.status === 'destaque' ? 'dest' : ''} ${r.archived ? 'arch' : ''} ${r.status === 'rascunho' && !r.archived ? 'pending' : ''}" data-code="${esc(r.code)}">
        <div class="rt-card-top"><span class="rt-code">${esc(r.code)}</span>${rtOrigem(r)}${r.idea ? `<span class="rt-tag">${esc(r.idea)}</span>` : ''}${r.formato ? `<span class="rt-fmt">${esc(fmtName(r.formato))}</span>` : ''}
          ${r.archived ? '<span class="rt-tag off">descartado</span>' : ''}</div>
        ${r.status === 'rascunho' && !r.archived ? `<span class="rt-pending">⏳ ${(r.versions || []).length ? 'reescrito · ' : ''}roteiro aguardando sua aprovação</span>` : ''}
        ${r.status === 'destaque' ? `<span class="rt-dest-tag" title="${esc(r.resultado || '')}">✦ Destaque${(r.resultado || '').match(/~?\d+(?:[.,]\d+)?\s*[×x]/) ? ` · ${esc(r.resultado.match(/~?\d+(?:[.,]\d+)?\s*[×x]/)[0].replace(/\s/g, ''))}` : ''}</span>` : ''}
        <b class="rt-card-t">${esc(r.title)}</b>
        ${r.angle ? `<span class="rt-angle">${esc(r.angle)}</span>` : ''}
        ${r.hook ? `<p class="rt-card-hook">“${esc(plainRt(r.hook))}”</p>` : ''}
        ${rtCanais(r)}
        ${(r.comments || []).length ? `<span class="rt-card-cm">💬 ${(r.comments || []).filter(c => c.status === 'aberto').length} aberto${(r.comments || []).filter(c => c.status === 'aberto').length === 1 ? '' : 's'} · ${(r.comments || []).length} no histórico</span>` : ''}
      </article>`).join('') || '<p class="rt-col-empty">—</p>'}</div></section>`).join('')}</div></div>`;
  $('#rt-board .rt-body').scrollLeft = keepX;
  rtSyncX();
}

// rolagem horizontal do kanban: os títulos seguem as colunas; setas e sombras nas pontas mostram que há mais colunas
function rtSyncX() {
  const b = $('#rt-board .rt-body'), vp = $('#rt-board .rt-heads-vp');
  if (!b || !vp) return;
  vp.scrollLeft = b.scrollLeft;
  rt.scrollX = b.scrollLeft;
  const start = b.scrollLeft < 4, end = b.scrollLeft + b.clientWidth > b.scrollWidth - 4;
  $('#rt-board').classList.toggle('more-l', !start);
  $('#rt-board').classList.toggle('more-r', !end);
  $('#rt-prev') && ($('#rt-prev').disabled = start);
  $('#rt-next') && ($('#rt-next').disabled = end);
}

function rtScrollCols(dir) {
  const b = $('#rt-board .rt-body'), col = $('#rt-board .rt-col');
  if (!b || !col) return;
  // cliques seguidos somam (o próximo parte do destino do anterior, não do meio da animação) e param numa coluna inteira
  const step = col.offsetWidth + 10, from = rt.navTo != null && Math.abs(rt.navTo - b.scrollLeft) > 2 ? rt.navTo : b.scrollLeft;
  rt.navTo = Math.max(0, Math.min(b.scrollWidth - b.clientWidth, Math.round(from / step + dir) * step));
  b.scrollTo({ left: rt.navTo, behavior: 'smooth' });
}

async function rtRefresh(code) {
  // sempre a versão do DISCO antes de editar: uma aba esquecida aberta não pode salvar texto velho por cima
  const d = await api('/api/roteiros').catch(() => null);
  if (!d) return false;
  const fresh = d.items.find(x => x.code === code), cur = rt.items.find(x => x.code === code);
  if (fresh && cur && fresh.updated !== cur.updated) { Object.assign(cur, fresh); return true; }
  return false;
}
async function openRt(code) {
  if (rt.sel !== code) { rtCompose = rtDraftLoad(code); rtActive = null; }
  rt.sel = code;
  $('#rt-drawer').classList.remove('hidden');
  renderRtEditor();
  if (await rtRefresh(code) && rt.sel === code) renderRtEditor();
}
window.addEventListener('focus', async () => {
  // voltou para a aba: se o roteiro aberto mudou no disco (Claude ou outra aba) e não há nada pendente, recarrega
  if (!rt.sel || $('#rt-drawer')?.classList.contains('hidden') || Object.keys(rtPending).length) return;
  if (await rtRefresh(rt.sel)) { renderRtEditor(); $('#rt-saved') && ($('#rt-saved').textContent = '↻ atualizado'); }
});
function closeRt() { if (rtCompose && ditOn(rtCompose.el)) ditStop(true);      // fechou falando: desliga o microfone (o texto fica no rascunho)
  rt.sel = null; $('#rt-drawer').classList.add('hidden'); renderBoard(); }

async function checkRtDocs(code) {
  // tem Google Docs na pasta do vídeo e o roteiro ainda não foi copiado de lá? oferece importar
  const r = rt.items.find(x => x.code === code);
  if (!r || r.doc) return;
  const { docs } = await api(`/api/roteiros/${code}/docs`).catch(() => ({ docs: [] }));
  if (!docs.length || rt.sel !== code) return;
  $('#rt-doc').innerHTML = `📄 Achei o Google Docs <b>${esc(docs[0])}</b> na pasta deste vídeo.
    <button class="rf-btn rt-import-btn" id="rt-import">⤓ Trazer o roteiro para cá</button>
    <button class="rf-link" id="rt-push">⤒ ou criar um Docs novo com este texto</button>`;
}

const linkify = t => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

function rtVideos(r) {
  // projetos de edição deste roteiro (ensaio e gravação real), o mais recente primeiro
  return (rt.projects || []).filter(p => p.roteiro === r.code || p.id === r.project).sort((a, b) => (b.updated || 0) - (a.updated || 0));
}
function renderRtEditor() {
  const box = $('#rt-editor'), r = rt.items.find(x => x.code === rt.sel);
  if (!r) { closeRt(); return; }
  setTimeout(() => checkRtDocs(r.code), 0);
  const k = rt.status.indexOf(r.status);
  const projOpts = '<option value="">— nenhum —</option>' + rt.projects.map(p =>
    `<option value="${esc(p.id)}" ${p.id === r.project ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  const words = [r.hook, r.body, r.cta].join(' ').split(/\s+/).filter(Boolean).length;
  const review = r.status === 'rascunho' || r.archived ? `<div class="rt-review ${r.archived ? '' : 'pending'}">
      ${r.archived ? '' : `<span class="rt-pending-tag">⏳ ${(r.versions || []).length ? 'Reescrito — ' : ''}ainda NÃO aprovado</span>`}
      <span class="rt-review-hint">${r.archived ? 'Descartado.' : 'Fale do roteiro todo em Comentários (🎙) ou selecione um trecho para falar só dele.'}</span>
      ${r.archived ? '<button class="rf-back" data-review="restaurar">↺ Restaurar</button>' :
        '<button class="rf-back danger" data-review="descartar">Descartar</button><button class="rf-btn" data-review="aprovar">✓ Aprovar</button>'}</div>` : '';
  const prodOk = !['ideia', 'ideia_aprovada', 'rascunho'].includes(r.status);    // nessa fase, só o texto (pedido dele)
  const nAch = (r.ativos || []).filter(a => a.status === 'achado').length;
  box.innerHTML = `<div class="rt-top"><span class="rt-code">${esc(r.code)}</span>${rtOrigem(r)}
      <input class="rt-title" data-k="title" value="${esc(r.title)}" placeholder="Título do vídeo">
      <span class="rt-saved" id="rt-saved"></span>
      ${rtVideos(r).length ? `<button class="rf-back rt-tovideo" id="rt-tovideo" title="${esc(rtVideos(r).map(p => p.name).join(' · '))}">🎬 Abrir edição${rtVideos(r).length > 1 ? ` (${rtVideos(r).length})` : ''}</button>` : ''}
      ${['gravado', 'editado', 'publicado', 'destaque'].includes(r.status) ? `<button class="rf-back" id="rt-capa" title="As 3 opções de capa deste vídeo (headline + o seu melhor rosto)">🖼 Capa${r.capa?.escolhida != null ? ' ✓' : ''}</button>` : ''}
      <button class="rf-back rt-copy" id="rt-copy" title="Copia o roteiro pronto para colar no WhatsApp (HOOK, corpo e CTA, com *negrito*)">📋 Copiar</button>
      <button class="rt-ico" id="rt-folder" title="Abre (e cria, se faltar) a pasta deste vídeo no Google Drive">📁</button>
      <button class="rt-ico" id="rt-del" title="Apagar roteiro">🗑</button>
      <button class="rt-close" id="rt-close" title="Fechar (Esc)">✕</button></div>
    <div class="rt-pipe">${rt.status.map((st, i) => `<button data-st="${st}" class="${i < k ? 'done' : i === k ? 'on' : ''}">${i < k ? '✓ ' : ''}${RT_ST[st]}</button>`).join('')}</div>
    ${review}
    ${r.origem === 'ia' && !prodOk && r.notes ? `<details class="rt-ia-box"><summary>✦ Por que a IA sugeriu esta ideia <span>a história, as fontes e o que confirmar</span></summary>
      <div class="rt-ia-notes">${linkify(r.notes)}</div></details>` : ''}
    ${r.status === 'destaque' ? `<div class="rt-dest-box"><label>✦ Por que é destaque <span>o resultado — pesa mais na inteligência de roteiro e de edição</span></label>
      <input data-k="resultado" value="${esc(r.resultado || '')}" placeholder="Ex.: ~5× a média em views, comentários e seguidores"></div>` : ''}
    <div class="rt-docwrap"><div class="rt-paper">
      <div class="rt-p-moral"><label>Moral</label><textarea data-k="moral" rows="1" placeholder="a lição que a pessoa leva">${esc(r.moral || '')}</textarea></div>
      <div class="rt-p-hook"><label>Gancho</label><div class="rt-rich" contenteditable="true" data-k="hook" spellcheck="true">${richHtml(r.hook)}</div></div>
      <div class="rt-p-body"><label>Roteiro <span class="rt-hint">Ctrl+B destaca — vira o destaque dourado da legenda na edição</span></label><div class="rt-rich" contenteditable="true" data-k="body" spellcheck="true">${richHtml(r.body)}</div></div>
      <div class="rt-p-cta"><label>Chamada final</label><div class="rt-rich" contenteditable="true" data-k="cta" spellcheck="true">${richHtml(r.cta)}</div></div>
      <div class="rt-p-foot"><span>${words} palavras · ~${Math.round(words / 3.6)} s falando</span>
        <span class="rt-doc" id="rt-doc">${r.doc ? `📄 <a href="${esc(r.doc)}" target="_blank" rel="noopener">Google Docs ↗</a>
          <button class="rf-link" id="rt-import" title="Traz o texto do Docs para cá (a versão atual fica guardada)">⤓ trazer</button>
          <button class="rf-link rt-push" id="rt-push" title="Grava este roteiro no Google Docs">⤒ salvar no Docs</button>`
          : `<button class="rf-link rt-push" id="rt-push">📄 criar Google Docs</button>`}</span>
        ${(r.versions || []).length ? `<details class="rt-versions"><summary>↶ versões (${r.versions.length})</summary>
          ${r.versions.map((v, i) => `<div class="rt-version"><span>${new Date(v.when).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · ${esc(v.motivo || '')}</span>
            <em>${esc(plainRt(v.hook || v.body).slice(0, 90))}…</em><button class="rf-link" data-version="${i}">restaurar</button></div>`).join('')}</details>` : ''}</div>
    </div><aside class="rt-rail" id="rt-rail"></aside></div>
    <div id="rt-pop" class="rt-pop hidden"></div>
    <div id="rt-selbar" class="rt-selbar hidden"><button data-mk="copy" data-falar="1">🎙 Falar</button><button data-mk="copy">💬 Comentar</button><button data-mk="edicao">🎬 Sugerir edição</button></div>
    ${prodOk ? `<details class="rt-prod"><summary>🎬 Produção <span>legenda, notas${(r.ativos || []).length ? `, ativos ${nAch}/${r.ativos.length}` : ''}, projeto</span></summary>
      <div class="rt-field"><label>Legenda do post</label><textarea data-k="caption" rows="3">${esc(r.caption || '')}</textarea></div>
      <div class="rt-field"><label>Notas <span>B-roll, provas na tela, o que confirmar</span></label><textarea data-k="notes" rows="4">${esc(r.notes)}</textarea></div>
      ${(r.ativos || []).length ? `<div class="rt-field"><label>Curadoria de ativos <span>clique no status para marcar</span></label>
        <div class="rt-assets">${r.ativos.map((a, i) => `<div class="rt-asset ${a.status === 'achado' ? 'ok' : ''}">
          <button class="rt-asset-st" data-asset="${i}">${a.status === 'achado' ? '✓ achado' : '○ pendente'}</button>
          <div><small>${esc(a.momento || '')}</small><b>${esc(a.o_que || '')}</b>
          <span>${linkify(a.onde || '')}</span></div></div>`).join('')}</div></div>` : ''}
      <div class="rt-grid2">
        <div class="rt-field"><label>Projeto no editor</label><select data-k="project">${projOpts}</select></div>
        <div class="rt-field"><label>Link no Drive</label><input data-k="drive" value="${esc(r.drive)}" placeholder="pasta ou arquivo deste vídeo"></div>
      </div></details>` : ''}`;
  box.querySelectorAll('.rt-paper textarea, .rt-prod textarea').forEach(autosize);
  renderRail(r);
  // celular: as etapas rolam de lado; a atual fica à vista
  const pipe = box.querySelector('.rt-pipe'), on = pipe?.querySelector('.on');
  if (pipe && on && pipe.scrollWidth > pipe.clientWidth) pipe.scrollLeft = on.offsetLeft - (pipe.clientWidth - on.offsetWidth) / 2;
}

// Destaque no roteiro: **palavra** no texto salvo ↔ negrito na tela (Ctrl/Cmd+B). Na edição do vídeo, o que está
// destacado vira o destaque da legenda (CAIXA ALTA dourada) nas mesmas palavras da fala.
const plainRt = t => (t || '').replace(/\*\*/g, '');
// quem teve a IDEIA do vídeo: ele (✍) ou a inteligência de ideias (✦ IA) — pedido dele: sempre visível nos cards
const rtOrigem = r => r.origem === 'ia'
  ? '<span class="rt-orig ia" title="Ideia sugerida pela IA, a partir do que ela aprendeu sobre o seu gosto">✦ ideia da IA</span>'
  : '<span class="rt-orig eu" title="Ideia sua">✍ sua ideia</span>';
function richHtml(t) {
  return esc(t || '').replace(/\*\*([\s\S]+?)\*\*/g, '<b>$1</b>');
}
function richText(el) {
  let out = '';
  const walk = (n, bold) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { out += bold ? c.nodeValue : c.nodeValue; continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName;
      if (tag === 'BR') { out += '\n'; continue; }
      const isB = !bold && (tag === 'B' || tag === 'STRONG' || +getComputedStyle(c).fontWeight >= 700 && tag === 'SPAN');
      const block = (tag === 'DIV' || tag === 'P') && out && !out.endsWith('\n');
      if (block) out += '\n';
      if (isB) out += '**';
      walk(c, bold || isB);
      if (isB) { const m = out.match(/[\s,.;:]+$/); out = m ? out.slice(0, -m[0].length) + '**' + m[0] : out + '**'; }
    }
  };
  walk(el, false);
  return out.replace(/\*\*\*\*/g, '').replace(/\*\*(\s*)\*\*/g, '$1').replace(/\*\*(\s+)/g, '$1**').replace(/(\s+)\*\*(?=\s|$)/g, '**$1');
}
function richKeys(e) {
  const el = e.target.closest?.('.rt-rich');
  if (!el) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); document.execCommand('bold'); el.dispatchEvent(new Event('input', { bubbles: true })); }
  else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertLineBreak'); }
  else if ((e.ctrlKey || e.metaKey) && ['i', 'u'].includes(e.key.toLowerCase())) e.preventDefault();
}
function richPaste(e) {
  if (!e.target.closest?.('.rt-rich')) return;
  e.preventDefault();
  document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
}

// ---------------------------------------------------------------- 🎙 ditado (13/11: "quero editar falando, não apenas
// escrevendo") — nas caixas de observação do editor e de 💬 comentário / 🎬 sugestão de edição do roteiro: clica (ou ⌥M),
// fala, clica de novo; o Whisper do Mac transcreve (/api/ditado, nada sai do computador) e o texto entra na caixa, no
// cursor, para ele conferir. Enter (observação) / ⌘Enter (roteiro) durante a gravação = para, transcreve e salva.
const dit = { rec: null, chunks: [], ta: null, btn: null, t0: 0, timer: null, stream: null, busy: null, live: null, semLive: false };
const DIT_LABEL = '🎙 Falar';
// 16/11 ("na minha outra ferramenta o texto já começa a ser escrito enquanto eu falo… mais natural e menos demorado;
// o botão Falar às vezes trava e demora"): MODO AO VIVO com o reconhecimento de fala do próprio navegador (Chrome/Safari:
// SpeechRecognition, pt-BR, resultados parciais) — o texto aparece no cursor enquanto ele fala. O Whisper do Mac
// (/api/ditado) fica de reserva: navegador sem o recurso ou sem internet.
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
function micAttach(ta, row) {
  if (!ta || !row || row.querySelector('.mic-btn')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'mic-btn'; b.innerHTML = DIT_LABEL;
  b.title = 'Falar em vez de escrever: clique e fale — o texto aparece enquanto você fala. Clique de novo (ou Enter) para parar. Atalho ⌥M.';
  b.onmousedown = e => e.preventDefault();          // não tira o foco/cursor da caixa
  b.onclick = e => { e.preventDefault(); e.stopPropagation(); ditToggle(ta, b); };
  row.prepend(b);
  ta.addEventListener('keydown', e => { if (e.altKey && e.code === 'KeyM') { e.preventDefault(); ditToggle(ta, b); } });
}
// grafia do que o navegador ouviu: jargão de edição e nomes do vocabulário dele (o mesmo do Whisper)
let ditVocab = null;
function ditLoadVocab() {
  if (ditVocab) return;
  ditVocab = [];
  fetch('/api/status').then(r => r.json()).then(j => { ditVocab = (j.vocab || []).filter(t => t.length >= 3 && !(t === t.toUpperCase() && t.length > 3)).sort((a, b) => b.length - a.length); }).catch(() => {});
}
const DIT_JARGAO = [[/\b(?:ti|te)\s?v[ieê]\s?zinha\b/gi, 'tvzinha'], [/\bt\.?\s?v\.?\s?zinha\b/gi, 'tvzinha'],
  [/\bb[iy]?[\s-]?r[oó]l+s?\b/gi, 'B-roll'], [/\bp[oó]s[\s-]?(?:h|r)[oóu]+(?:ck|k|que)\b/gi, 'pós-hook']];
function ditGrafia(t) {
  for (const [re, rep] of DIT_JARGAO) t = t.replace(re, rep);
  for (const v of ditVocab || []) {
    const esc_ = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp('(^|[^\\wÀ-ÿ])' + esc_ + '(?=$|[^\\wÀ-ÿ])', 'gi'), (m, pre) => pre + v);
  }
  return t;
}
function ditTick(b, t0, ta) {
  return () => {
    if (!document.body.contains(ta)) return ditStop(false);        // a caixa fechou: descarta
    const s = Math.floor((Date.now() - t0) / 1000);
    b.innerHTML = `<i></i>Ouvindo… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · parar`;
  };
}
function ditLive(ta, b) {
  ditLoadVocab();
  const r = new SpeechRec();
  r.lang = 'pt-BR'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
  const a = ta.selectionStart ?? ta.value.length, z = ta.selectionEnd ?? a;
  const st = { r, ta, btn: b, orig: ta.value, before: ta.value.slice(0, a), after: ta.value.slice(z), fin: '', inter: '',
               on: true, heard: false, t0: Date.now() };
  const capital = !st.before.trim() || /[.!?…]\s*$/.test(st.before);
  st.render = () => {
    let txt = ditGrafia((st.fin + ' ' + st.inter).replace(/\s+/g, ' ').trim());
    if (txt && capital) txt = txt[0].toUpperCase() + txt.slice(1);
    const sep = txt && st.before && !/\s$/.test(st.before) ? ' ' : '';
    const tail = txt && st.after && !/^\s/.test(st.after) ? ' ' : '';
    if (!document.body.contains(ta)) return;
    ta.value = st.before + sep + txt + tail + st.after;
    const pos = (st.before + sep + txt).length;
    ta.setSelectionRange(pos, pos);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  r.onresult = ev => {
    st.heard = true;
    let inter = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const t = ev.results[i][0].transcript;
      if (ev.results[i].isFinal) st.fin += (st.fin ? ' ' : '') + t.trim(); else inter += t;
    }
    st.inter = inter;
    st.render();
  };
  r.onerror = ev => {
    if (ev.error === 'no-speech' || ev.error === 'aborted') return;
    st.on = false;
    if (ev.error === 'not-allowed') {
      toast('Não consegui usar o microfone: libere o acesso no navegador (ícone do cadeado/câmera na barra de endereço).', true, 8000);
    } else if (!st.heard) {     // 'network', 'service-not-allowed'…: o navegador não reconhece aqui → o Whisper do Mac
      dit.semLive = true;
      st.fallback = true;
    } else toast('Ditado ao vivo parou (' + ev.error + ') — o que já entrou ficou na caixa.', true, 6000);
  };
  r.onend = () => {
    if (st.on && dit.live === st) {        // o Chrome encerra sozinho depois de pausas longas: guarda o parcial e continua
      if (st.inter.trim()) { st.fin += (st.fin ? ' ' : '') + st.inter.trim(); st.inter = ''; }
      try { r.start(); } catch {} return;
    }
    ditLiveEnd(st);
  };
  try { r.start(); } catch (e) { dit.semLive = true; return ditToggle(ta, b); }
  dit.live = st; dit.ta = ta; dit.btn = b;
  b.classList.add('rec');
  const tick = ditTick(b, st.t0, ta);
  tick(); dit.timer = setInterval(tick, 500);
}
function ditLiveEnd(st) {
  if (st.ended) return;
  st.ended = true;
  clearInterval(dit.timer);
  if (st.keep === false) {
    if (document.body.contains(st.ta)) {
      const dito = st.ta.value, por = v => { st.ta.value = v; st.ta.dispatchEvent(new Event('input', { bubbles: true })); };
      por(st.orig);
      if (dito.length - st.orig.length > 60) toast('Ditado desfeito.', false, 9000, { label: 'Recuperar', fn: () => document.body.contains(st.ta) && por(dito) });   // Esc sem querer numa fala longa
    }
  }
  else { st.fin += (st.fin && st.inter ? ' ' : '') + st.inter.trim(); st.inter = ''; st.render(); }
  st.btn.classList.remove('rec'); st.btn.innerHTML = DIT_LABEL;
  if (dit.live === st) dit.live = null;
  st.resolve?.();
  if (st.fallback) { toast('Ditado ao vivo indisponível neste navegador — usando o modo do Mac (grava, clique de novo para transcrever).', false, 7000); ditToggle(st.ta, st.btn); return; }
  if (document.body.contains(st.ta)) st.ta.focus();
}
async function ditToggle(ta, b) {
  if (dit.busy) return;
  if (dit.rec || dit.live) return ditStop(true);
  if (SpeechRec && !dit.semLive) return ditLive(ta, b);
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Este navegador não grava áudio — use o Chrome ou o Safari.', true, 6000);
  try {
    dit.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    return toast('Não consegui usar o microfone: libere o acesso no navegador (ícone do cadeado/câmera na barra de endereço).', true, 8000);
  }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(m => MediaRecorder.isTypeSupported?.(m)) || '';
  dit.rec = new MediaRecorder(dit.stream, mime ? { mimeType: mime } : undefined);
  Object.assign(dit, { chunks: [], ta, btn: b, t0: Date.now() });
  dit.rec.ondataavailable = e => { if (e.data.size) dit.chunks.push(e.data); };
  dit.rec.start(250);
  b.classList.add('rec');
  const t_ = ditTick(b, dit.t0, ta);
  const tick = () => { t_(); if (Date.now() - dit.t0 >= 180000) ditStop(true); };
  tick(); dit.timer = setInterval(tick, 500);
}
function ditStop(keep = true) {
  if (dit.live) {
    const st = dit.live;
    st.on = false; st.keep = keep;
    return new Promise(res => {
      st.resolve = res;
      try { keep ? st.r.stop() : st.r.abort(); } catch { ditLiveEnd(st); }
      setTimeout(() => ditLiveEnd(st), 1500);          // o navegador às vezes não avisa o fim
    });
  }
  if (dit.busy) return dit.busy;
  const { rec, stream, ta, btn } = dit;
  if (!rec) return Promise.resolve();
  clearInterval(dit.timer);
  dit.busy = (async () => {
    const parado = new Promise(r => { rec.onstop = r; });
    try { rec.stop(); } catch {}
    await parado;
    stream?.getTracks().forEach(t => t.stop());
    dit.rec = null;
    btn.classList.remove('rec');
    if (!keep || !dit.chunks.length) { btn.innerHTML = DIT_LABEL; return; }
    const blob = new Blob(dit.chunks, { type: rec.mimeType || 'audio/webm' });
    btn.innerHTML = '⏳ Transcrevendo…'; btn.disabled = true;
    try {
      const r = await fetch('/api/ditado', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || r.statusText);
      if (j.text) ditInsert(ta, j.text); else toast(j.aviso || 'Não ouvi nada.', true, 5000);
    } catch (e) { toast('Ditado: ' + e.message, true, 7000); }
    btn.disabled = false; btn.innerHTML = DIT_LABEL;
    if (document.body.contains(ta)) ta.focus();
  })();
  return dit.busy.finally(() => { dit.busy = null; });
}
const ditOn = el => !!((dit.live || dit.rec || dit.busy) && el?.contains(dit.ta));      // o microfone está ligado nesta caixa?
function ditInsert(ta, text) {
  if (!document.body.contains(ta)) return;
  const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
  const before = ta.value.slice(0, a), after = ta.value.slice(b);
  const sep = before && !/\s$/.test(before) ? ' ' : '';
  ta.value = before + sep + text + (after && !/^\s/.test(after) ? ' ' : '') + after;
  const pos = (before + sep + text).length;
  ta.setSelectionRange(pos, pos);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

// ---------------------------------------------------------------- comentários (estilo Google Docs)
// Selecionou um trecho → "💬 Comentar" (copy) ou "🎬 Sugerir edição" (como o trecho deve aparecer no vídeo). Ficam no
// card (histórico), o trecho fica marcado no texto (CSS Highlights, sem mexer no texto) e o Claude implementa quando
// ele pedir ("implemente o que eu falei no card V009"), marcando cada um como resolvido com o que fez.
const RT_FIELDS = { hook: 'Gancho', body: 'Roteiro', cta: 'Chamada final' };
let rtCompose = null, rtActive = null;
function rtFieldEl(f) { return document.querySelector(`#rt-editor .rt-rich[data-k="${f}"]`); }
function rtTextMap(el) {
  const nodes = [], tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n, full = '';
  while ((n = tw.nextNode())) { nodes.push([n, full.length]); full += n.nodeValue; }
  return { nodes, full };
}
function rtRangeOf(el, quote, ctx) {
  if (!el || !quote) return null;
  const { nodes, full } = rtTextMap(el);
  let i = ctx ? full.indexOf(ctx + quote) : -1;
  i = i >= 0 ? i + ctx.length : full.indexOf(quote);
  if (i < 0) return null;
  const at = off => { for (let k = nodes.length - 1; k >= 0; k--) if (nodes[k][1] <= off) return [nodes[k][0], off - nodes[k][1]]; return null; };
  const a = at(i), b = at(i + quote.length);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a[0], Math.min(a[1], a[0].nodeValue.length)); r.setEnd(b[0], Math.min(b[1], b[0].nodeValue.length));
  return r;
}
function rtMarks(r) {
  if (!window.CSS?.highlights) return;
  const hc = new Highlight(), he = new Highlight(), ha = new Highlight();
  for (const c of (r.comments || []).filter(c => c.status === 'aberto')) {
    const rg = rtRangeOf(rtFieldEl(c.field), c.quote, c.ctx);
    if (!rg) continue;
    (c.id === rtActive ? ha : c.kind === 'edicao' ? he : hc).add(rg);
  }
  CSS.highlights.set('rt-com', hc); CSS.highlights.set('rt-ed', he); CSS.highlights.set('rt-act', ha);
}
// 08/12 ("clico num botão, abro o microfone e, à medida que eu vou falando, vai escrevendo… um feedback geral sobre o texto
// inteiro, ou seleciono uma parte"): feedback FALADO. 🎙 no topo da coluna = roteiro inteiro (field "geral", sem trecho);
// 🎙 na barra da seleção = só aquele trecho. A caixa é UM nó que sobrevive às remontagens da coluna (antes, clicar noutro
// comentário ou voltar para a aba apagava o que ele tinha falado) e o texto fica de rascunho no navegador até o OK.
const rtDraftKey = code => 'rt-feedback:' + code;
function rtDraftLoad(code) {
  try { const d = JSON.parse(localStorage.getItem(rtDraftKey(code))); return d?.text?.trim() ? d : null; } catch { return null; }
}
function rtDraftSave(code, c) {
  try {
    if (c?.text?.trim()) localStorage.setItem(rtDraftKey(code), JSON.stringify({ kind: c.kind, field: c.field, quote: c.quote, ctx: c.ctx, text: c.text }));
    else localStorage.removeItem(rtDraftKey(code));
  } catch {}
}
const rtQuote = c => c.field === 'geral' ? '<div class="rt-cm-all">Roteiro inteiro</div>' : `<q>${esc(c.quote.length > 160 ? c.quote.slice(0, 160) + '…' : c.quote)}</q>`;
function rtComposeEl(c, code) {
  if (c.el) return c.el;
  const el = c.el = document.createElement('div'), geral = c.field === 'geral';
  el.className = `rt-cm compose ${c.kind}`;
  el.innerHTML = `<div class="rt-cm-h"><span class="rt-cm-k">${geral ? '💬 Feedback geral' : c.kind === 'edicao' ? '🎬 Sugestão de edição' : '💬 Comentário na copy'}</span></div>
    ${rtQuote(c)}
    <textarea id="rt-cm-text" rows="${geral ? 6 : 3}" placeholder="${geral ? 'Fale ou escreva tudo o que você achou do roteiro…' : c.kind === 'edicao' ? 'Como esse trecho deve aparecer no vídeo? (ex.: print do post na tvzinha, B-roll da lavanderia, zoom no rosto…)' : 'O que te incomodou / como você quer?'}"></textarea>
    <div class="rt-cm-act"><button class="rf-back" id="rt-cm-cancel">Cancelar</button><button class="rf-btn" id="rt-cm-save">OK, salvar</button></div>`;
  const ta = el.querySelector('textarea');
  ta.value = c.text || '';
  ta.addEventListener('input', () => {
    c.text = ta.value; rtDraftSave(code, c);
    if (ditOn(el)) setTimeout(() => { ta.scrollTop = ta.scrollHeight; }, 0);       // falando: a última frase sempre à vista
  });
  micAttach(ta, el.querySelector('.rt-cm-act'));
  return el;
}
async function rtComposeOpen(info, falar) {
  // já havia um feedback com texto aberto: guarda como comentário antes de abrir o outro (nada se perde)
  if (rtCompose) {
    if (ditOn(rtCompose.el)) await ditStop(true);
    if (rtCompose?.text?.trim() && !await rtCommentSave()) return;
  }
  const { rect, ...c } = info;
  rtCompose = { text: '', ...c };
  renderRail(rt.items.find(x => x.code === rt.sel));
  const ta = rtCompose.el.querySelector('textarea');
  rtCompose.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  ta.focus({ preventScroll: true });
  if (falar) ditToggle(ta, rtCompose.el.querySelector('.mic-btn'));
}
function rtComposeClose() {
  if (!rtCompose) return;
  if (rtCompose.text?.trim() && !confirm('Descartar este feedback?')) return;
  if (ditOn(rtCompose.el)) ditStop(false);
  rtDraftSave(rt.sel, null);
  rtCompose = null;
  renderRail(rt.items.find(x => x.code === rt.sel));
}
function renderRail(r) {
  const rail = $('#rt-rail');
  if (!rail || !r) return;
  const foco = rtCompose?.el?.contains(document.activeElement);
  const all = r.comments || [], open = all.filter(c => c.status === 'aberto'), done = all.filter(c => c.status !== 'aberto');
  const card = c => `<div class="rt-cm ${c.kind} ${c.status !== 'aberto' ? 'done' : ''} ${c.id === rtActive ? 'on' : ''}" data-cid="${esc(c.id)}">
      <div class="rt-cm-h"><span class="rt-cm-k">${c.kind === 'edicao' ? '🎬 Edição' : '💬 Copy'}</span>
        <span class="rt-cm-d">${new Date(c.created).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
        ${c.status === 'aberto' ? `<button class="rf-link" data-cres="${esc(c.id)}" title="Marcar como resolvido">✓</button>`
          : `<button class="rf-link" data-creopen="${esc(c.id)}" title="Reabrir">↺</button>`}
        <button class="rf-link" data-cdel="${esc(c.id)}" title="Apagar">🗑</button></div>
      ${rtQuote(c)}
      <p>${esc(c.text)}</p>
      ${c.resolution ? `<div class="rt-cm-res">✓ ${esc(c.resolution)}</div>` : ''}</div>`;
  rail.innerHTML = `<div class="rt-rail-h">Comentários <span>${open.length ? `${open.length} aberto${open.length > 1 ? 's' : ''}` : 'nenhum aberto'}</span></div>
    ${rtCompose ? '' : `<div class="rt-geral"><button class="rf-btn" data-geral="falar">🎙 Falar do roteiro todo</button>
      <button class="rf-link" data-geral="escrever">ou escrever</button></div>`}
    ${(() => {
      const oc = open.filter(c => c.kind !== 'edicao').sort((a, b) => (b.field === 'geral') - (a.field === 'geral')), oe = open.filter(c => c.kind === 'edicao');
      if (!oc.length && !oe.length) return rtCompose ? '' : '<p class="rt-rail-empty">Para falar só de uma parte, selecione o trecho no texto.</p>';
      return (oc.length ? `<div class="rt-rail-g">💬 Copy <span>${oc.length}</span></div>` + oc.map(card).join('') : '')
        + (oe.length ? `<div class="rt-rail-g ed">🎬 Edição <span>${oe.length} · guardadas para a montagem do vídeo</span></div>` + oe.map(card).join('') : '');
    })()}
    ${done.length ? `<details class="rt-rail-done"><summary>Histórico (${done.length} resolvido${done.length > 1 ? 's' : ''})</summary>${done.map(card).join('')}</details>` : ''}`;
  if (rtCompose) {
    const el = rtComposeEl(rtCompose, r.code), ta = el.querySelector('textarea');
    rail.querySelector('.rt-rail-h').after(el);
    autosize(ta);
    if (foco) ta.focus({ preventScroll: true });
  }
  rtMarks(r);
}
function rtSelInfo() {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return null;
  const rg = sel.getRangeAt(0), el = rg.commonAncestorContainer.nodeType === 1 ? rg.commonAncestorContainer.closest('.rt-rich')
    : rg.commonAncestorContainer.parentElement?.closest('.rt-rich');
  const quote = sel.toString().trim();
  if (!el || !quote) return null;
  const pre = document.createRange(); pre.setStart(el, 0); pre.setEnd(rg.startContainer, rg.startOffset);
  const raw = sel.toString(), lead = raw.length - raw.trimStart().length;
  return { field: el.dataset.k, quote, ctx: (pre.toString() + raw.slice(0, lead)).slice(-40), rect: rg.getBoundingClientRect() };
}
function rtSelbar() {
  const bar = $('#rt-selbar'), info = rtSelInfo();
  if (!bar) return;
  if (!info) { bar.classList.add('hidden'); return; }
  const ed = $('#rt-editor'), er = ed.getBoundingClientRect();
  bar.classList.remove('hidden');
  bar.style.left = Math.max(8, Math.min(ed.clientWidth - bar.offsetWidth - 8, info.rect.left - er.left + info.rect.width / 2 - bar.offsetWidth / 2)) + 'px';
  let top = info.rect.top - er.top - bar.offsetHeight - 8;
  if (top < 4) top = info.rect.bottom - er.top + 8;           // sem espaço em cima: aparece embaixo da seleção
  bar.style.top = (top + ed.scrollTop) + 'px';
  bar._info = info;
}
async function rtCommentSave() {
  // OK, salvar: se ele ainda está falando, para e espera a última frase entrar. Devolve true se salvou.
  const c = rtCompose, code = rt.sel;
  if (!c || c.saving) return false;
  const b = c.el.querySelector('#rt-cm-save');
  c.saving = b.disabled = true;
  try {
    if (ditOn(c.el)) await ditStop(true);
    const text = c.el.querySelector('textarea').value.trim();
    if (!text) { toast('Fale ou escreva o feedback antes de salvar.', true); return false; }
    const { kind, field, quote, ctx } = c;
    const r = await api(`/api/roteiros/${code}/comments`, { method: 'POST', json: { kind, field, quote, ctx, text } });
    Object.assign(rt.items.find(x => x.code === code), r);
    rtDraftSave(code, null);
    if (rtCompose === c) rtCompose = null;
    if (rt.sel === code) renderRail(r);
    toast(`Feedback salvo no ${code}. Quando terminar, é só me pedir para ajustar.`);
    return true;
  } catch (e) { toast('Não salvei: ' + e.message + ' — o texto continua na caixa.', true, 7000); return false; }
  finally { c.saving = b.disabled = false; }
}
async function rtCommentEdit(cid, changes) {
  const r = await api(`/api/roteiros/${rt.sel}/comments/${cid}`, { method: 'PATCH', json: changes });
  Object.assign(rt.items.find(x => x.code === rt.sel), r);
  renderRail(r);
}
function rtPopAt(e) {
  // clicou dentro de um trecho comentado: mostra o que foi dito ali (sem precisar caçar na coluna)
  const pop = $('#rt-pop'), r = rt.items.find(x => x.code === rt.sel);
  if (!pop || !r) return;
  const sel = getSelection(), field = e.target.closest('.rt-rich');
  if (!field || !sel.rangeCount || !sel.isCollapsed) { pop.classList.add('hidden'); return; }
  const hits = (r.comments || []).filter(c => c.status === 'aberto' && c.field === field.dataset.k).filter(c => {
    const rg = rtRangeOf(field, c.quote, c.ctx);
    return rg && rg.isPointInRange(sel.anchorNode, sel.anchorOffset);
  });
  if (!hits.length) { pop.classList.add('hidden'); return; }
  const ed = $('#rt-editor'), er = ed.getBoundingClientRect();
  pop.innerHTML = hits.map(c => `<div class="rt-pop-i ${c.kind}"><b>${c.kind === 'edicao' ? '🎬 Sugestão de edição' : '💬 Comentário'}</b><p>${esc(c.text)}</p></div>`).join('');
  pop.classList.remove('hidden');
  pop.style.left = Math.max(8, Math.min(ed.clientWidth - pop.offsetWidth - 8, e.clientX - er.left - 20)) + 'px';
  pop.style.top = (e.clientY - er.top + ed.scrollTop + 18) + 'px';
}

function rtCommentEvents(ed) {
  ed.addEventListener('click', e => { if (e.target.closest('.rt-rich')) setTimeout(() => rtPopAt(e), 0); else if (!e.target.closest('#rt-pop')) $('#rt-pop')?.classList.add('hidden'); });
  ed.addEventListener('input', () => $('#rt-pop')?.classList.add('hidden'));
  ed.addEventListener('mouseup', () => setTimeout(rtSelbar, 0));
  ed.addEventListener('keyup', e => { if (e.shiftKey || e.key.startsWith('Arrow')) rtSelbar(); });
  ed.addEventListener('scroll', () => { if (!$('#rt-selbar')?.classList.contains('hidden')) rtSelbar(); });
  ed.addEventListener('mousedown', e => { if (e.target.closest('#rt-selbar')) e.preventDefault(); });
  ed.addEventListener('input', e => { if (e.target.closest?.('.rt-rich')) { const r = rt.items.find(x => x.code === rt.sel); r && rtMarks(r); } });
  ed.addEventListener('keydown', e => {
    if (e.target.id === 'rt-cm-text' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); rtCommentSave(); }
    if (e.target.id === 'rt-cm-text' && e.key === 'Escape') { e.stopPropagation(); if (dit.rec || dit.live) return ditStop(false); rtComposeClose(); }
  });
  ed.addEventListener('click', e => {
    const r = rt.items.find(x => x.code === rt.sel);
    const mk = e.target.closest('#rt-selbar [data-mk]');
    if (mk) { const info = $('#rt-selbar')._info; if (!info) return; $('#rt-selbar').classList.add('hidden'); getSelection().removeAllRanges(); return rtComposeOpen({ kind: mk.dataset.mk, ...info }, !!mk.dataset.falar); }
    const ge = e.target.closest('[data-geral]');
    if (ge) return rtComposeOpen({ kind: 'copy', field: 'geral', quote: '', ctx: '' }, ge.dataset.geral === 'falar');
    if (e.target.closest('#rt-cm-save')) return rtCommentSave();
    if (e.target.closest('#rt-cm-cancel')) return rtComposeClose();
    const res = e.target.closest('[data-cres]'); if (res) return rtCommentEdit(res.dataset.cres, { status: 'resolvido' });
    const reo = e.target.closest('[data-creopen]'); if (reo) return rtCommentEdit(reo.dataset.creopen, { status: 'aberto' });
    const del = e.target.closest('[data-cdel]'); if (del) { if (confirm('Apagar este comentário?')) rtCommentEdit(del.dataset.cdel, { delete: true }); return; }
    const cm = e.target.closest('.rt-cm[data-cid]');
    if (cm && r) {
      rtActive = rtActive === cm.dataset.cid ? null : cm.dataset.cid;
      renderRail(r);
      const c = (r.comments || []).find(x => x.id === rtActive);
      const rg = c && rtRangeOf(rtFieldEl(c.field), c.quote, c.ctx);
      rg && rg.startContainer.parentElement.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  });
}

// textarea que cresce até mostrar o texto inteiro (nada de rolagem dentro da gaveta)
function autosize(el) { el.style.height = 'auto'; el.style.height = (el.scrollHeight + 2) + 'px'; }

let rtTimer = null;
let rtPending = {};
function rtSave(code, changes, now) {
  clearTimeout(rtTimer);
  rtPending = { ...(rtPending._code === code ? rtPending : {}), ...changes, _code: code };
  $('#rt-saved') && ($('#rt-saved').textContent = 'salvando…');
  const go = async () => {
    const { _code, ...all } = rtPending; rtPending = {};
    const cur = rt.items.find(x => x.code === code);
    let r;
    try { r = await api(`/api/roteiros/${code}`, { method: 'PATCH', json: { ...all, _base: cur?.updated } }); }
    catch (e) { $('#rt-saved') && ($('#rt-saved').textContent = '⚠ não salvo'); alert(e.message); return; }
    Object.assign(rt.items.find(x => x.code === code), r);
    $('#rt-saved') && ($('#rt-saved').textContent = '✓ salvo');
  };
  if (now) return go();
  rtTimer = setTimeout(go, 600);
}

async function openGoogleSetup() {
  const g = await api('/api/google');
  const body = dialog(`<h3>Ligar o botão "Salvar no Docs" (uma vez só, ~3 min)</h3>
    <ol class="gs-steps">
      <li>Abra <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com → Novo projeto</a> (com a conta dona da pasta Instagram Pessoal).</li>
      <li>Apague o que estiver lá e cole o código abaixo <button class="rf-link" id="gs-copy">⧉ copiar código</button></li>
      <li>Clique em <b>Implantar → Nova implantação</b> → tipo <b>App da Web</b> → "Executar como: <b>Eu</b>" e "Quem pode acessar: <b>Qualquer pessoa</b>" → <b>Implantar</b>. Autorize o acesso quando o Google pedir (é a sua própria conta).</li>
      <li>Copie a <b>URL do app da Web</b> (termina em <code>/exec</code>) e cole aqui:</li>
    </ol>
    <textarea id="gs-code" readonly rows="6" class="gs-code">${esc(g.codigo)}</textarea>
    <div class="row" style="margin-top:10px;gap:8px"><input id="gs-url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(g.script_url)}" style="flex:1">
      <button class="primary" id="gs-save">Salvar</button></div>
    <p class="hint">Segurança: o código tem uma senha só sua e só mexe em documentos dentro da pasta "Instagram Pessoal". Nada passa por servidor nosso.</p>`);
  $('#gs-copy', body).onclick = () => { navigator.clipboard.writeText(g.codigo); toast('Código copiado'); };
  $('#gs-save', body).onclick = async () => {
    const u = $('#gs-url', body).value.trim();
    if (!/^https:\/\/script\.google\.com\/.+\/exec/.test(u)) return toast('Cole a URL do app da Web (termina em /exec)', true);
    await api('/api/google', { method: 'POST', json: { script_url: u } });
    $('#dialog').classList.add('hidden'); toast('Pronto! Agora clique em "Salvar no Docs".');
  };
}

function renderDocs(docs) {
  $('#rt-docs').innerHTML = docs.map((d, i) => `<div class="rf-card rt-docc ${d.key.startsWith('fmt:') ? 'rt-fmtdoc' : ''}"><div class="rt-sec-h"><span class="rt-step">${d.key.startsWith('fmt:') ? 'F' : i + 1}</span><b>${esc(d.title)}</b>
      <span class="rt-saved" data-docsaved="${d.key}"></span></div>
    <textarea data-doc="${d.key}" spellcheck="false">${esc(d.text)}</textarea></div>`).join('') +
    `<div class="rf-card rt-docc rt-step3"><div class="rt-sec-h"><span class="rt-step">3</span><b>Sua ideia</b></div>
      <p class="hint">Na aba <b>Esteira</b>: você escreve a big idea, eu junto 1 + 2 + os roteiros que você já aprovou e escrevo
      vários roteiros com ângulos diferentes. Cada aprovação/descarte (com seu comentário) entra no histórico do Padrão Roberto.</p></div>`;
}

function renderBrain(b) {
  const pend = b.inbox.filter(x => !x.done).length;
  $('#rt-inbox').innerHTML = (b.inbox.length ? `<small class="rf-sub">Caixa de entrada · ${pend} para organizar</small>` : '') +
    b.inbox.slice().reverse().map(x => `<div class="rt-inbox-item ${x.done ? 'done' : ''}"><p>${esc(x.text)}</p>
      <small>${new Date(x.added).toLocaleDateString('pt-BR')}</small>
      <button data-done="${x.id}" title="${x.done ? 'Marcar como pendente' : 'Marcar como organizado'}">${x.done ? '↺' : '✓'}</button>
      <button data-delin="${x.id}" title="Apagar">✕</button></div>`).join('');
  $('#rt-sections').innerHTML = b.sections.map(s => `<div class="rf-card rt-sec"><div class="rt-sec-h"><b>${esc(s.title)}</b>
      <button class="rt-del" data-delsec="${esc(s.id)}" title="Apagar seção">✕</button></div>
      ${s.hint ? `<p class="hint">${esc(s.hint)}</p>` : ''}
      <textarea data-sec="${esc(s.id)}" placeholder="Ainda vazio — escreva aqui ou ensine pela caixa acima">${esc(s.body)}</textarea></div>`).join('');
}

function renderDrive(d) {
  const local = d.local_ok;
  $('#rt-drive-box').innerHTML = `<h3>Pasta dos vídeos no Google Drive</h3>
    <p>Os vídeos ficam organizados pelos códigos dos roteiros. Uma pasta por vídeo, com o código na frente do nome.</p>
    <div class="rt-tree">${esc('📁 Sua pasta do Drive\n├─ 📁 V001 — título do vídeo\n│   ├─ bruto/      (gravações)\n│   ├─ apoio/      (prints, fotos, B-rolls)\n│   └─ final/      (vídeo exportado)\n├─ 📁 V002 — …\n└─ …')}</div>
    <div class="rt-field"><label>Link da pasta</label><input id="rt-drive-url" value="${esc(d.url)}" placeholder="https://drive.google.com/drive/folders/…"></div>
    <span class="rt-pill ${local ? 'ok' : 'wait'}">${local ? '✓ Pasta conectada no computador' : '⏳ Falta conectar a pasta ao computador'}</span>
    ${local ? `<p>Ao exportar um vídeo ligado a um roteiro, o MP4 vai sozinho para <b>V00X — título/final/</b>, e o roteiro passa
      para "Editado". O botão 📁 de cada roteiro abre (e cria) a pasta dele. Nada fora desta pasta é tocado.</p>
      <p class="rf-sub">Pasta: <code>${esc(d.local_path.split('/').slice(-3).join(' / '))}</code></p>` : `<p><b>Como conectar (grátis, uma vez só):</b></p><ol>
      <li>Instale o <b>Google Drive para computador</b> e entre com a conta dona da pasta.</li>
      <li>A pasta passa a aparecer no Finder, sincronizada com a nuvem.</li>
      <li>Avise o Claude Code — ele aponta o editor para ela e passa a organizar os vídeos por código.</li></ol>
      ${d.candidates.length ? `<p>Drive encontrado neste computador: <code>${esc(d.candidates.join(', '))}</code></p>` : ''}`}
    <div class="rt-row"><div class="spacer"></div><button id="rt-drive-save" class="rf-btn">Salvar link</button></div>`;
}

function setupRoteiros() {
  setupObs();
  $('#to-script').onclick = async () => {
    const l = state.p?.roteiro_link;
    if (l) { $('#video').pause(); await loadRoteiros('lista'); return openRt(l.code); }
    // sem roteiro ligado: escolher qual é
    const { items } = await api('/api/roteiros');
    const body = dialog(`<h3>De qual roteiro é este vídeo?</h3>
      <div class="rt-link-list">${items.filter(r => !r.archived).map(r => `<button class="rf-back" data-link="${esc(r.code)}"><b>${esc(r.code)}</b> ${esc(r.title)}</button>`).join('')}</div>`);
    body.onclick = async e => {
      const b = e.target.closest('[data-link]'); if (!b) return;
      const p = await api(`/api/projects/${state.p.id}/roteiro`, { method: 'POST', json: { code: b.dataset.link } });
      state.p.roteiro_link = p.roteiro_link; renderScriptLink(); $('#dialog').classList.add('hidden');
      toast(`Ligado ao roteiro ${b.dataset.link}.`);
    };
  };
  $('#rt-tabs').onclick = e => { const b = e.target.closest('[data-rt]'); if (b) loadRoteiros(b.dataset.rt); };
  if ($('#rt-new')) $('#rt-new').onclick = async () => {
    const r = await api('/api/roteiros', { method: 'POST', json: { title: '' } });
    rt.items.push(r); renderBoard(); openRt(r.code);
    $('#rt-editor .rt-title').select();
  };
  const ideaPopup = () => {
    const opts = '<option value="">Livre</option>' + (rt.formats || []).map(f => `<option value="${esc(f.slug)}">${esc(f.title)}</option>`).join('');
    const body = dialog(`<h3>💡 Nova ideia de vídeo</h3>
      <label class="rt-np-l">Título do card</label>
      <input id="np-title" class="rt-np-title" placeholder="Ex.: O dia em que precificamos errado o primeiro contrato grande">
      <label class="rt-np-l">A ideia <span>big idea, o caso, o que a pessoa deve sentir, direcionamentos…</span></label>
      <textarea id="np-text" rows="5" placeholder="Escreva do seu jeito."></textarea>
      <label class="rt-np-l">Formato</label><select id="np-fmt">${opts}</select>
      <div class="rt-np-act"><button class="ghost" data-close>Cancelar</button><button class="primary" id="np-save">＋ Criar card</button></div>`);
    setTimeout(() => $('#np-title')?.focus(), 30);
    body.querySelector('[data-close]').onclick = () => $('#dialog').classList.add('hidden');
    const save = async () => {
      const title = $('#np-title').value.trim();
      if (!title) return toast('Dê um título para o card', true);
      const r = await api('/api/ideias/card', { method: 'POST', json: { title, text: $('#np-text').value.trim(), formato: $('#np-fmt').value } });
      $('#dialog').classList.add('hidden');
      await refreshBoard();
      toast(`${r.code} criado em Ideia. Para gerar: peça "gera os roteiros do ${r.code}" no chat.`, false, 7000);
    };
    body.querySelector('#np-save').onclick = save;
    body.querySelector('#np-title').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#np-text').focus(); } };
    body.querySelector('#np-text').onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); };
  };
  $('#rt-go-idea').onclick = ideaPopup;
  $('#rt-board').addEventListener('click', e => { if (e.target.closest('[data-add-idea]')) { e.stopPropagation(); ideaPopup(); } }, true);
  $('#rt-search').oninput = e => { rt.q = e.target.value; renderBoard(); };
  $('#rt-show-arch').onchange = e => { rt.arch = e.target.checked; renderBoard(); };
  // kanban: clicar abre; ARRASTAR (segurar e mover) leva o cartão para outra coluna
  const board = $('#rt-board');
  let drag = null;
  board.addEventListener('scroll', e => { if (e.target.classList?.contains('rt-body')) rtSyncX(); }, true);
  addEventListener('resize', rtSyncX);
  $('#rt-prev').onclick = () => rtScrollCols(-1);
  $('#rt-next').onclick = () => rtScrollCols(1);
  // gesto horizontal (trackpad / shift+roda) em cima dos títulos também rola as colunas
  board.addEventListener('wheel', e => {
    const b = $('#rt-board .rt-body'), dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    if (!b || !e.target.closest('.rt-heads-vp') || Math.abs(dx) <= Math.abs(e.shiftKey ? 0 : e.deltaY)) return;
    b.scrollLeft += dx; e.preventDefault();
  }, { passive: false });
  const dropCol = (x, y) => {
    const hit = document.elementsFromPoint(x, y).find(el => el.classList?.contains('rt-col') || el.classList?.contains('rt-head'));
    const col = hit ? $(`.rt-col[data-col="${hit.dataset.col}"]`) : null;
    $$('.rt-col, .rt-head').forEach(el => el.classList.toggle('over', !!col && el.dataset.col === col.dataset.col));
    drag.col = col || null;
  };
  // arrastando perto da ponta esquerda/direita do quadro: as colunas andam sozinhas (para alcançar as que estão fora da tela)
  const edgeScroll = () => {
    if (!drag?.vx) { if (drag) drag.raf = 0; return; }
    const b = $('#rt-board .rt-body');
    b.scrollLeft += drag.vx * 14;
    rtSyncX();
    dropCol(drag.lx, drag.ly);
    drag.raf = requestAnimationFrame(edgeScroll);
  };
  board.addEventListener('pointerdown', e => {
    const ch = e.target.closest('.rt-ch[data-ch]');
    if (ch && e.button === 0) { e.stopPropagation(); rtToggleCanal(ch.dataset.code, ch.dataset.ch); return; }
    const c = e.target.closest('.rt-card');
    if (!c || e.button !== 0) return;
    const toque = e.pointerType === 'touch';
    drag = { c, code: c.dataset.code, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, col: null, toque, armado: !toque };
    if (toque) {
      // toque: rolar é o padrão; segurar ~0,4 s "levanta" o cartão e aí ele arrasta
      drag.timer = setTimeout(() => {
        if (!drag || drag.moved) return;
        drag.armado = true;
        c.classList.add('armed');
        navigator.vibrate?.(12);
      }, 380);
    } else c.setPointerCapture(e.pointerId);
  });
  board.addEventListener('touchmove', e => { if (drag?.armado && drag.toque) e.preventDefault(); }, { passive: false });
  board.addEventListener('contextmenu', e => { if (drag?.toque) e.preventDefault(); });
  board.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (drag.toque && !drag.armado) {                 // o dedo andou antes de segurar: é rolagem, não arrasto
      if (Math.hypot(dx, dy) > 8) { clearTimeout(drag.timer); drag = null; }
      return;
    }
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      const r = drag.c.getBoundingClientRect();
      drag.ox = drag.x0 - r.left; drag.oy = drag.y0 - r.top;
      drag.ghost = drag.c.cloneNode(true);
      drag.ghost.classList.add('rt-ghost');
      drag.ghost.style.width = r.width + 'px';
      document.body.appendChild(drag.ghost);
      drag.c.classList.add('lifted');
      document.body.classList.add('rt-dragging');
    }
    drag.ghost.style.left = (e.clientX - drag.ox) + 'px';
    drag.ghost.style.top = (e.clientY - drag.oy) + 'px';
    dropCol(e.clientX, e.clientY);
    const br = $('#rt-board .rt-body').getBoundingClientRect();
    drag.lx = e.clientX; drag.ly = e.clientY;
    drag.vx = e.clientX < br.left + 70 ? -1 : e.clientX > br.right - 70 ? 1 : 0;
    if (drag.vx && !drag.raf) drag.raf = requestAnimationFrame(edgeScroll);
    // perto da borda da janela: rola a página sozinha
    if (e.clientY < 140) window.scrollBy(0, -14); else if (e.clientY > innerHeight - 60) window.scrollBy(0, 14);
  });
  const endDrag = async e => {
    if (!drag) return;
    const d = drag; drag = null;
    clearTimeout(d.timer);
    d.c.classList.remove('armed');
    if (d.toque && d.armado && !d.moved) return;      // segurou e soltou sem arrastar: não abre
    if (d.raf) cancelAnimationFrame(d.raf);
    document.body.classList.remove('rt-dragging');
    d.ghost?.remove();
    d.c.classList.remove('lifted');
    $$('.rt-col, .rt-head').forEach(x => x.classList.remove('over'));
    if (!d.moved) { if (e.type === 'pointerup') openRt(d.code); return; }
    const r = rt.items.find(x => x.code === d.code), to = d.col?.dataset.col;
    if (!r || !to || r.status === to) return renderBoard();
    if (to === 'aprovado' && r.status === 'rascunho') {
      Object.assign(r, await api(`/api/roteiros/${d.code}/avaliar`, { method: 'POST', json: { action: 'aprovar' } }));
      toast(`${d.code} aprovado: entrou no histórico do Padrão Roberto`);
    } else {
      r.status = to;
      await rtSave(d.code, { status: to }, true);
      toast(`${d.code} → ${RT_ST[to]}`);
    }
    renderBoard();
  };
  board.addEventListener('pointerup', endDrag);
  board.addEventListener('pointercancel', endDrag);
  $('#rt-drawer-bg').onclick = closeRt;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#rt-drawer').classList.contains('hidden')) closeRt(); });
  const ed = $('#rt-editor');
  ed.addEventListener('input', e => {
    const t = e.target.closest?.('[data-k]') || e.target, k = t.dataset.k;
    if (t.tagName === 'TEXTAREA') autosize(t);
    if (k && k !== 'project') rtSave(rt.sel, { [k]: t.classList.contains('rt-rich') ? richText(t) : t.value });
  });
  ed.addEventListener('keydown', richKeys);
  rtCommentEvents(ed);
  ed.addEventListener('paste', richPaste);
  ed.addEventListener('toggle', e => { if (e.target.matches?.('.rt-prod')) e.target.querySelectorAll('textarea').forEach(autosize); }, true);
  ed.addEventListener('change', e => { if (e.target.dataset.k === 'project') rtSave(rt.sel, { project: e.target.value || null }, true); });
  ed.addEventListener('click', async e => {
    if (e.target.closest('#rt-close')) return closeRt();
    if (e.target.closest('#rt-capa')) { const code = rt.sel; closeRt(); return agAbrirCapa(code); }
    if (e.target.closest('#rt-tovideo')) {
      const r = rt.items.find(x => x.code === rt.sel), vs = rtVideos(r);
      const go = pid => {
        closeRt();
        if (state.p?.id === pid) {        // o vídeo já está aberto por trás: só volta para ele
          show('editor'); history.replaceState(null, '', '#' + pid); setTimeout(() => { layoutFrame(); drawTimeline(); }, 30);
        } else location.hash = pid;
      };
      if (vs.length === 1) return go(vs[0].id);
      const kind = p => /ensaio/i.test(p.name) ? 'Ensaio · voz de IA' : /montador/i.test(p.name) ? 'Montador antigo' : 'Gravação';
      const dur = s => s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '';
      const when = t => t ? new Date(t * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
      const body = dialog(`<h3>Edições do ${esc(r.code)}</h3><p class="rt-vids-sub">Escolha qual vídeo abrir no editor.</p>
        <div class="rt-vids">${vs.map((p, i) => `<button class="rt-vid" data-pid="${esc(p.id)}">
          <span class="rt-vid-th" style="background-image:url('/media/${esc(p.id)}/thumb.jpg')"></span>
          <span class="rt-vid-tx"><b>${esc(p.name)}</b>
            <small><span class="rt-vid-k">${kind(p)}</span>${p.duration ? ` · ${dur(p.duration)}` : ''} · editado ${when(p.updated)}</small></span>
          <span class="rt-vid-go">Abrir →</span></button>`).join('')}</div>`);
      body.onclick = ev => { const b = ev.target.closest('[data-pid]'); if (b) { $('#dialog').classList.add('hidden'); go(b.dataset.pid); } };
      return;
    }
    const as = e.target.closest('[data-asset]');
    if (as) {
      const r = rt.items.find(x => x.code === rt.sel), a = r.ativos[+as.dataset.asset];
      a.status = a.status === 'achado' ? 'pendente' : 'achado';
      await rtSave(rt.sel, { ativos: r.ativos }, true); renderRtEditor(); return;
    }
    const st = e.target.closest('[data-st]');
    if (st) { await rtSave(rt.sel, { status: st.dataset.st }, true); renderRtEditor(); return; }
    const rv = e.target.closest('[data-review]');
    if (rv) {
      const r = rt.items.find(x => x.code === rt.sel);
      Object.assign(r, await api(`/api/roteiros/${rt.sel}/avaliar`, { method: 'POST', json: { action: rv.dataset.review, feedback: $('#rt-feedback')?.value || '' } }));
      toast({ aprovar: `${r.code} aprovado: entrou no histórico do Padrão Roberto`, descartar: `${r.code} descartado (o motivo ensina o Padrão Roberto)`, restaurar: 'Restaurado' }[rv.dataset.review]);
      if (rv.dataset.review === 'restaurar') renderRtEditor(); else closeRt();
      return;
    }
    if (e.target.closest('#rt-push')) {
      const b = e.target.closest('#rt-push'); b.disabled = true; const t0 = b.textContent; b.textContent = 'enviando…';
      clearTimeout(rtTimer);
      const r = rt.items.find(x => x.code === rt.sel);
      try {
        // garante que o que está na tela já está salvo antes de mandar
        const cur = {}; $$('#rt-editor [data-k]').forEach(el => { if (el.dataset.k !== 'project') cur[el.dataset.k] = el.value; });
        Object.assign(r, await api(`/api/roteiros/${rt.sel}`, { method: 'PATCH', json: cur }));
        Object.assign(r, await api(`/api/roteiros/${rt.sel}/enviar-docs`, { method: 'POST' }));
        toast('✓ Roteiro salvo no Google Docs'); renderRtEditor();
      } catch (err) {
        b.disabled = false; b.textContent = t0;
        if (/SETUP/.test(err.message)) openGoogleSetup(); else toast(err.message, true, 9000);
      }
      return;
    }
    const vb = e.target.closest('[data-version]');
    if (vb) {
      if (!confirm('Restaurar esta versão? (a atual também fica guardada no histórico)')) return;
      const r = rt.items.find(x => x.code === rt.sel);
      Object.assign(r, await api(`/api/roteiros/${rt.sel}/versao/${vb.dataset.version}`, { method: 'POST' }));
      renderRtEditor(); toast('Versão restaurada'); return;
    }
    if (e.target.closest('#rt-import')) {
      const r = rt.items.find(x => x.code === rt.sel);
      if (r.doc && (r.hook || r.body) && !confirm('Trazer o texto do Google Docs para cá? O que está aqui agora fica guardado em "versões anteriores".')) return;
      try {
        const nr = await api(`/api/roteiros/${rt.sel}/importar-docs`, { method: 'POST' });
        Object.assign(r, nr); renderRtEditor(); toast('Roteiro copiado do Google Docs');
      } catch (err) { toast(err.message, true, 9000); }
      return;
    }
    if (e.target.closest('#rt-copy')) {
      // roteiro pronto para o WhatsApp: o negrito do roteiro (**x**) vira o negrito do WhatsApp (*x*)
      const box = $('#rt-editor');
      const get = k => { const el = box.querySelector(`.rt-rich[data-k="${k}"]`); return (el ? richText(el) : '') || ''; };
      // o espaço que ficou DENTRO do negrito vai para fora (senão o WhatsApp gruda: "*guia*aquilo")
      const wa = t => t.replace(/\*\*(\s*)([\s\S]+?)(\s*)\*\*/g, (_, a, x, b) => `${a}*${x}*${b || ''}`)
        .replace(/\*(\S[^*\n]*?\S|\S)\*(?=[\p{L}\d])/gu, '*$1* ').replace(/\n{3,}/g, '\n\n').trim();
      const hook = wa(get('hook')), body = wa(get('body')), cta = wa(get('cta'));
      const txt = [hook && `HOOK: ${hook}`, body, cta].filter(Boolean).join('\n\n');
      try { await navigator.clipboard.writeText(txt); }
      catch (_) {                                     // sem permissão da área de transferência: o jeito antigo
        const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove();
      }
      toast('Roteiro copiado — é só colar no WhatsApp');
      return;
    }
    if (e.target.closest('#rt-folder')) {
      try { const f = await api(`/api/roteiros/${rt.sel}/pasta`, { method: 'POST' }); toast('Pasta aberta no Finder: ' + f.path.split('/').pop()); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (e.target.closest('#rt-del')) {
      const r = rt.items.find(x => x.code === rt.sel);
      if (!confirm(`Apagar o roteiro ${r.code} — "${r.title}"? (o código não é reaproveitado; prefira "Descartar" se for um rascunho)`)) return;
      await api(`/api/roteiros/${r.code}`, { method: 'DELETE' });
      rt.items = rt.items.filter(x => x.code !== r.code);
      closeRt();
    }
  });
  // base do roteirista (os dois MDs)
  const docTimers = {};
  $('#rt-docs').addEventListener('input', e => {
    const key = e.target.dataset.doc; if (!key) return;
    const tag = $(`[data-docsaved="${key}"]`); tag.textContent = 'salvando…';
    clearTimeout(docTimers[key]);
    docTimers[key] = setTimeout(async () => { await api(`/api/inteligencia/docs/${encodeURIComponent(key)}`, { method: 'PUT', json: { text: e.target.value } }); tag.textContent = '✓ salvo'; }, 700);
  });
  // inteligência
  $('#rt-teach-add').onclick = async () => {
    const text = $('#rt-teach-text').value.trim();
    if (!text) return toast('Escreva o que você quer ensinar', true);
    renderBrain(await api('/api/inteligencia', { method: 'POST', json: { op: 'teach', text } }));
    $('#rt-teach-text').value = '';
    toast('Anotado na caixa de entrada');
  };
  $('#rt-teach-text').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#rt-teach-add').click(); });
  $('#rt-inbox').onclick = async e => {
    const d = e.target.closest('[data-done]'), x = e.target.closest('[data-delin]');
    if (d) renderBrain(await api('/api/inteligencia', { method: 'POST', json: { op: 'inbox', id: d.dataset.done, done: !d.closest('.done') } }));
    if (x && confirm('Apagar este ensinamento?')) renderBrain(await api('/api/inteligencia', { method: 'POST', json: { op: 'inbox', id: x.dataset.delin, delete: true } }));
  };
  let secTimer = null;
  $('#rt-sections').addEventListener('input', e => {
    const id = e.target.dataset.sec; if (!id) return;
    clearTimeout(secTimer);
    secTimer = setTimeout(() => api('/api/inteligencia', { method: 'POST', json: { op: 'section', id, body: e.target.value } }), 600);
  });
  $('#rt-sections').addEventListener('click', async e => {
    const b = e.target.closest('[data-delsec]');
    if (b && confirm('Apagar esta seção e o que está escrito nela?'))
      renderBrain(await api('/api/inteligencia', { method: 'POST', json: { op: 'remove_section', id: b.dataset.delsec } }));
  });
  $('#rt-add-section').onclick = async () => {
    const title = prompt('Nome da nova seção (ex.: Temas que mais engajam)');
    if (title) renderBrain(await api('/api/inteligencia', { method: 'POST', json: { op: 'add_section', title } }));
  };
  // drive
  $('#rt-drive-box').addEventListener('click', async e => {
    if (!e.target.closest('#rt-drive-save')) return;
    renderDrive(await api('/api/drive', { method: 'POST', json: { url: $('#rt-drive-url').value } }));
    toast('Link da pasta salvo');
  });
}

// ------------------------------------------------------------------ referências (links salvos)
const REF_KIND = { perfil: '👤 Perfil', reel: '🎬 Reel', post: '🖼 Post', story: '⏱ Story', video: '🎬 Vídeo', link: '🔗 Link' };
const refsState = { items: [], kind: 'all', q: '' };

async function loadRefs() {
  show('refs');
  history.replaceState(null, '', '#refs');
  refsState.items = await api('/api/refs');
  renderRefs();
  refreshSync();
}

function renderRefs() {
  const all = refsState.items;
  $('#ref-count').textContent = `${all.length} ${all.length === 1 ? 'referência' : 'referências'}`;
  const counts = {};
  all.forEach(r => counts[r.kind] = (counts[r.kind] || 0) + 1);
  $('#ref-kinds').innerHTML = `<button class="rf-chip ${refsState.kind === 'all' ? 'on' : ''}" data-k="all">Tudo <b>${all.length}</b></button>` +
    Object.entries(counts).map(([k, n]) => `<button class="rf-chip ${refsState.kind === k ? 'on' : ''}" data-k="${k}">${REF_KIND[k] || k} <b>${n}</b></button>`).join('');
  const q = refsState.q.toLowerCase().replace(/^[@#]/, '');
  const list = all.filter(r => (refsState.kind === 'all' || r.kind === refsState.kind) &&
    (!q || [r.url, r.handle, r.note, r.caption, ...(r.tags || [])].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => b.added.localeCompare(a.added));
  const box = $('#ref-list');
  box.innerHTML = list.length ? '' : `<p class="rf-empty">${all.length ? 'Nada com esse filtro.' : 'Nenhuma referência ainda. Cole um link acima.'}</p>`;
  const SITE = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' };
  const profile = r => r.handle ? (r.site === 'instagram' ? `https://instagram.com/${r.handle}/` :
    r.site === 'tiktok' ? `https://www.tiktok.com/@${r.handle}` : r.site === 'youtube' ? `https://www.youtube.com/@${r.handle}` : r.url) : r.url;
  for (const r of list) {
    const el = document.createElement('article');
    el.className = 'rf-item';
    const date = `${r.added.slice(8, 10)}/${r.added.slice(5, 7)}/${r.added.slice(0, 4)}`;
    const initial = (r.handle || r.site || '?')[0].toUpperCase();
    el.innerHTML = `
      <a class="rf-thumb" href="${esc(r.url)}" target="_blank" rel="noopener">
        ${r.thumb ? `<img src="/api/refs/thumb/${esc(r.thumb.split('/').pop())}" loading="lazy" alt="">` : `<span class="rf-ph">${esc(initial)}</span>`}
        <span class="rf-kind">${REF_KIND[r.kind] || r.kind}</span>
      </a>
      <div class="rf-body">
        <div class="rf-who">
          <span class="rf-avatar">${esc(initial)}</span>
          <div class="rf-who-txt">
            ${r.handle ? `<a class="rf-handle" href="${esc(profile(r))}" target="_blank" rel="noopener">@${esc(r.handle)}</a>`
              : `<button class="rf-handle unknown set-handle">@ quem é? <small>clique para preencher</small></button>`}
            <span class="rf-meta">${esc(SITE[r.site] || r.site)} · salvo em ${date}</span>
          </div>
        </div>
        ${r.caption ? `<p class="rf-caption">${esc(r.caption)}</p>` : ''}
        ${(r.learned || []).length ? `<details class="rf-learned"><summary>✓ ${r.learned.length} ${r.learned.length === 1 ? 'aprendizado aplicado' : 'aprendizados aplicados'} no editor</summary>
          <ul>${r.learned.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}
        <label class="rf-field"><span>Nota</span><textarea class="rf-note" rows="2" placeholder="O que você gostou nessa referência?">${esc(r.note || '')}</textarea></label>
        <label class="rf-field"><span>Etiquetas</span><input class="rf-tags" placeholder="gancho, cor, legenda" value="${esc((r.tags || []).join(', '))}"></label>
        <div class="rf-actions">
          <a class="rf-link" href="${esc(r.url)}" target="_blank" rel="noopener">↗ Abrir</a>
          <button class="rf-link copy">⧉ Copiar</button>
          ${r.handle ? '<button class="rf-link set-handle">✎ @</button>' : ''}
          <div class="spacer"></div>
          <button class="rf-link danger del" title="Apagar referência">🗑</button>
        </div>
      </div>`;
    const save = changes => api(`/api/refs/${r.id}`, { method: 'PATCH', json: changes })
      .then(nr => { Object.assign(r, nr); toast('Salvo'); refreshSync(); return nr; }).catch(e => toast(e.message, true));
    $('.rf-note', el).onchange = e => save({ note: e.target.value });
    $('.rf-tags', el).onchange = e => save({ tags: e.target.value });
    $('.copy', el).onclick = () => navigator.clipboard.writeText(r.url).then(() => toast('Link copiado'));
    $$('.set-handle', el).forEach(b => b.onclick = async () => {
      const h = prompt('@ da pessoa (sem o @):', r.handle || '');
      if (h === null) return;
      await save({ handle: h });
      renderRefs();
    });
    $('.del', el).onclick = async () => {
      if (!confirm(`Apagar a referência${r.handle ? ' de @' + r.handle : ''}?`)) return;
      await api(`/api/refs/${r.id}`, { method: 'DELETE' });
      refsState.items = refsState.items.filter(x => x.id !== r.id);
      renderRefs(); refreshSync();
    };
    box.appendChild(el);
  }
}

// selo "salvo no GitHub": acompanha o envio que o servidor faz sozinho a cada alteração
async function refreshSync(tries = 12) {
  let s;
  try { s = await api('/api/refs/sync'); } catch { return; }
  const b = $('#ref-sync');
  const hhmm = s.at ? s.at.slice(11, 16) : '';
  b.className = 'rf-sync ' + s.state;
  b.textContent = s.state === 'ok' ? `☁ Salvo no GitHub${hhmm ? ' às ' + hhmm : ''}` :
    s.state === 'sending' ? '⏳ Enviando para o GitHub…' :
    s.state === 'error' ? '⚠ Não foi para o GitHub — tentar de novo' : '☁ Salvo no seu Mac e no GitHub';
  b.title = s.state === 'error' ? s.msg : 'Os links ficam em referencias/links.json e vão sozinhos para o GitHub';
  if (s.state === 'sending' && tries > 0) setTimeout(() => refreshSync(tries - 1), 1500);
}

function setupRefs() {
  $('#go-refs').onclick = loadRefs;
  $('#ref-add').onclick = async () => {
    const text = $('#ref-text').value.trim();
    if (!text) return toast('Cole pelo menos um link', true);
    try {
      $('#ref-add').disabled = true; $('#ref-add').textContent = 'Buscando @…';
      const r = await api('/api/refs', { method: 'POST', json: { text, note: $('#ref-note').value, tags: $('#ref-tags').value } })
        .finally(() => { $('#ref-add').disabled = false; $('#ref-add').textContent = 'Salvar'; });
      toast(`${r.added.length} salva(s)` + (r.updated.length ? ` · ${r.updated.length} já existia(m) (atualizada)` : ''));
      setTimeout(refreshSync, 300);
      $('#ref-text').value = ''; $('#ref-note').value = ''; $('#ref-tags').value = '';
      refsState.items = await api('/api/refs');
      renderRefs();
    } catch (e) { toast(e.message, true); }
  };
  $('#ref-text').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#ref-add').click(); });
  $('#ref-search').oninput = e => { refsState.q = e.target.value.trim(); renderRefs(); };
  $('#ref-sync').onclick = () => api('/api/refs/sync', { method: 'POST' }).then(() => setTimeout(refreshSync, 300));
  $('#ref-kinds').onclick = e => { const c = e.target.closest('[data-k]'); if (c) { refsState.kind = c.dataset.k; renderRefs(); } };
}

// ------------------------------------------------------------------ formatos (referências)
async function loadFormatos() {
  show('formatos');
  history.replaceState(null, '', '#formatos');
  state.formatos = await api('/api/formatos');
  const box = $('#fmt-list');
  box.innerHTML = state.formatos.length ? '' : '<p class="empty">Nenhum formato ainda. Crie um e mande 2 a 5 vídeos de referência.</p>';
  for (const f of state.formatos) {
    const el = document.createElement('div');
    el.className = 'fmt';
    const m = f.metrics || {};
    el.innerHTML = `<div class="row"><h3></h3><div class="spacer"></div>
        <button class="tool add-ref">＋ Adicionar referências</button><button class="x ghost del">Apagar</button></div>
      ${f.metrics ? `<div class="metrics">
        <span>ritmo <b>${m.cuts_per_min}</b> cortes/min</span><span>plano médio <b>${m.avg_shot}s</b></span>
        <span>fala <b>${m.wpm}</b> palavras/min</span><span>tela <b>${m.aspect}</b></span>
        <span>estímulo visual a cada <b>${m.visual_interval}s</b></span><span>música <b>${m.music ? 'sim' : 'não'}</b></span></div>` : ''}
      <div class="brief"></div>
      <div class="label">Observações de estilo (o que você admira nessas referências — o planejador segue isso):</div>
      <textarea class="notes" placeholder="Ex.: usa muita manchete de jornal como prova, filmes antigos como metáfora, texto grande atrás da pessoa no gancho, cortes secos, legenda amarela…"></textarea>
      <div class="refs"></div>`;
    $('h3', el).textContent = f.name;
    $('.brief', el).textContent = f.brief || 'Adicione vídeos de referência para gerar o formato.';
    const notes = $('.notes', el);
    notes.value = f.notes || '';
    notes.onchange = async () => { await api(`/api/formatos/${f.slug}`, { method: 'PATCH', json: { notes: notes.value } }); toast('Observações salvas'); loadFormatos(); };
    $('.del', el).onclick = async () => { if (confirm(`Apagar o formato "${f.name}"?`)) { await api(`/api/formatos/${f.slug}`, { method: 'DELETE' }); loadFormatos(); } };
    $('.add-ref', el).onclick = () => addReferences(f.slug);
    const refs = $('.refs', el);
    for (const r of f.refs || []) {
      const stem = r.file.replace(/\.[^.]+$/, '');
      const rd = document.createElement('div');
      rd.className = 'ref';
      rd.innerHTML = `<img src="/formatos-media/${f.slug}/${encodeURIComponent(stem)}.sheet.jpg"><button class="x" title="Remover">✕</button>
        <div class="m"><b>${esc(r.file.replace(/^[a-f0-9]{6}_/, ''))}</b><br>${r.duration}s · ${r.aspect} · ${r.cuts_per_min} cortes/min · ${r.wpm} ppm${r.music ? ' · música' : ''}<br>
        <i>${esc(plainRt(r.hook))}</i></div>`;
      $('.x', rd).onclick = async () => { await api(`/api/formatos/${f.slug}/refs/${encodeURIComponent(stem)}`, { method: 'DELETE' }); loadFormatos(); };
      refs.appendChild(rd);
    }
    box.appendChild(el);
  }
}

function addReferences(slug) {
  const inp = $('#ref-input');
  inp.value = '';
  inp.onchange = async () => {
    const files = [...inp.files];
    for (const [k, f] of files.entries()) {
      const fd = new FormData(); fd.append('file', f);
      toast(`Enviando referência ${k + 1}/${files.length}…`, false, 60000);
      try {
        const job = await api(`/api/formatos/${slug}/refs`, { method: 'POST', body: fd });
        await waitJob(job.id, j => toast(`Analisando ${f.name}: ${j.message || ''} ${Math.round(j.progress * 100)}%`, false, 60000));
      } catch (e) { toast(e.message, true, 8000); }
    }
    toast('Formato atualizado!');
    loadFormatos();
  };
  inp.click();
}

// ------------------------------------------------------------------ editor
function renderScriptLink() {
  const l = state.p?.roteiro_link, b = $('#to-script');
  if (!b) return;
  b.textContent = l ? `✍ ${l.code} · roteiro` : '✍ Ligar roteiro';
  b.title = l ? `Abrir o roteiro ${l.code}: ${l.title}` : 'Ligar este vídeo a um roteiro (para ir de um ao outro)';
}

async function openProject(pid) {
  const p = await api(`/api/projects/${pid}`);
  if (p.status === 'processing' && p.job) {
    try { await api(`/api/jobs/${p.job}`); return processing(pid, p.job); } catch {}
  }
  if (p.status !== 'ready') { toast('Esse projeto não terminou de processar.', true); return loadHome(); }
  if (!state.status) await loadStatus();
  history.replaceState(null, '', '#' + pid);
  state.p = p; state.c = p.computed; state.history = []; state.future = [];
  watchProject();
  seqKnown = new Set();
  for (const id in musicEls) { musicEls[id].pause(); delete musicEls[id]; }
  state.musicSel = null;
  state.ovEls = {}; $('#ov-layer').innerHTML = '';
  state.motionEls = {}; $('#motion-layer').innerHTML = '';
  show('editor');
  $('#pname').value = p.name;
  renderScriptLink();
  obs.sel = null; obs.shown = ''; renderObs();
  $('#proj-formato').value = p.formato || '';
  const v = $('#video');
  v.src = mediaUrl(p.preview || p.source.file) + (p.preview === 'preview_bg.mp4' ? `?s=${p.settings.bg_scene}&t=${Math.round(p.updated || 0)}` : '');
  v.currentTime = state.c.segments[0]?.start || 0;
  if (!p.preview && p.source.hdr !== null) ensureProxy(p);
  api(`/api/projects/${pid}/waveform`).then(w => { state.wave = w; drawTimeline(); });
  tl.zoom = 1; tl.v0 = 0; tl.sel = null; tl.seg = null; tl.trim = null; $('#tl-zoom').value = 1;
  state.showCuts = false;                       // sempre abre na prévia "lisa", já cortada
  obs.visible = false; $('#show-obs')?.classList.remove('on'); if ($('#show-obs')) $('#show-obs').textContent = '📝 Ver observações';
  $('#show-cuts').classList.remove('on'); $('#show-cuts').textContent = '👁 Ver cortes';
  state.gradeCss = '';
  renderAll();
  updateGradePreview();
  loadMyFiles(true);
  showBusy(false);
  const scene = p.settings.bg_scene || 'none';
  if (p.bg_job) followBgJob(p.bg_job, scene);
  else if (p.cutout_job) followJob(p.cutout_job, 'Recortando você do fundo…');
  else if (!p.cutout && p.overlays.some(o => o.type === 'greenscreen' || o.type === 'calor' || (o.type === 'behind' && o.big) || (o.type === 'media' && o.layout === 'topo'))) ensureCutout();
  else if (scene !== 'none' && p.preview !== 'preview_bg.mp4') setScene(scene);
}

// ------------------------------------------------------------------ seus arquivos (prints e vídeos de apoio)
async function loadMyFiles(hint) {
  const box = $('#my-files');
  let files = [];
  try { files = await api(`/api/projects/${state.p.id}/assets`); } catch {}
  files = files.filter(a => !a.credit && (a.kind === 'image' || a.kind === 'video'))
    .sort((a, b) => natKey(a.file.replace(/^[a-f0-9]{6}_/, '')) < natKey(b.file.replace(/^[a-f0-9]{6}_/, '')) ? -1 : 1);
  box.innerHTML = files.length ? files.map(a => {
    const url = assetUrl(a.file), name = a.file.replace(/^[a-f0-9]{6}_/, '');
    const used = state.p.overlays.some(o => o.file === a.file);
    return `<button class="my-file${used ? ' used' : ''}" data-file="${esc(a.file)}" title="Inserir “${esc(name)}” onde a agulha está">
      ${a.kind === 'video' ? `<video src="${url}#t=0.5" muted preload="metadata"></video>` : `<img src="${url}" loading="lazy">`}
      <span>${esc(name)}</span></button>`;
  }).join('') : '<p class="hint">Nenhum arquivo. Use “＋ adicionar” para mandar prints, fotos ou vídeos.</p>';
  if (hint && files.length && !state.p.overlays.some(o => o.type === 'media' && o.file))
    toast(`📎 ${files.length} arquivo(s) de apoio na aba Edição: posicione a agulha e clique para inserir.`, false, 7000);
}

// cria "você no canto" na agulha (~6 s): com 1 print usa ele; com vários, pergunta qual
async function addCornerAtHead() {
  const W = state.p.words, w0 = wordAtHead();
  let w1 = w0;
  while (w1 + 1 < W.length && W[w1 + 1].end - W[w0].start <= 6) w1++;
  let files = [];
  try { files = (await api(`/api/projects/${state.p.id}/assets`)).filter(a => a.kind === 'image' && !a.credit); } catch {}
  if (files.length === 1) return addGreenscreen(files[0].file, [w0, w1]);
  return pickGreenscreenFile([w0, w1]);
}

// troca o print de um trecho de tela verde (entre os seus arquivos)
async function chooseGsImage(o) {
  let files = [];
  try { files = (await api(`/api/projects/${state.p.id}/assets`)).filter(a => a.kind === 'image' && !a.credit); } catch {}
  const body = dialog(`<h3>🟩 Qual print fica de fundo neste trecho?</h3>
    <div class="my-files-grid">${files.map(a => `<button class="my-file${a.file === o.file ? ' on' : ''}" data-f="${esc(a.file)}"><img src="${assetUrl(a.file)}"><span>${esc(a.file.replace(/^[a-f0-9]{6}_/, ''))}</span></button>`).join('')}
    <button class="my-file" data-up="1"><span class="bg-ph">＋</span><span>Enviar outro</span></button></div>`);
  body.onclick = e => {
    const b = e.target.closest('[data-f]');
    if (b) { $('#dialog').classList.add('hidden'); editOverlay(o.id, { file: b.dataset.f }); toast('Print do trecho trocado'); return; }
    if (e.target.closest('[data-up]')) pickAsset(file => { $('#dialog').classList.add('hidden'); loadMyFiles(); editOverlay(o.id, { file }); }, 'image/*');
  };
}

async function pickGreenscreenFile(range) {
  let files = [];
  try { files = (await api(`/api/projects/${state.p.id}/assets`)).filter(a => a.kind === 'image' && !a.credit); } catch {}
  const body = dialog(`<h3>🟩 Tela verde neste trecho</h3><p class="hint">Escolha o print que fica de fundo (você vai para o canto).</p>
    <div class="my-files-grid">${files.map(a => `<button class="my-file" data-f="${esc(a.file)}"><img src="${assetUrl(a.file)}"><span>${esc(a.file.replace(/^[a-f0-9]{6}_/, ''))}</span></button>`).join('')}
    <button class="my-file" data-up="1"><span class="bg-ph">＋</span><span>Enviar print</span></button></div>`);
  body.onclick = e => {
    const b = e.target.closest('[data-f]');
    if (b) { $('#dialog').classList.add('hidden'); return addGreenscreen(b.dataset.f, range); }
    if (e.target.closest('[data-up]')) pickAsset(file => { $('#dialog').classList.add('hidden'); loadMyFiles(); addGreenscreen(file, range); }, 'image/*');
  };
}

async function addGreenscreen(file, range) {
  const body = { file };
  const r = range || state.sel;
  if (r) { body.w0 = r[0]; body.w1 = r[1]; }
  toast(r ? 'Aplicando a tela verde no trecho selecionado…' : 'Procurando o trecho em que você lê esse print…');
  try {
    let res = await api(`/api/projects/${state.p.id}/greenscreen`, { method: 'POST', json: body });
    if (!res.found && !r && !res.overlay) {
      // não achou a leitura: usa a agulha e ~8 s (dá para esticar no cartão)
      const W = state.p.words, w0 = wordAtHead();
      let w1 = w0;
      while (w1 + 1 < W.length && W[w1 + 1].end - W[w0].start <= 8) w1++;
      res = await api(`/api/projects/${state.p.id}/greenscreen`, { method: 'POST', json: { file, w0, w1 } });
      toast('Não achei você lendo esse print — coloquei a tela verde na agulha (~8 s). Ajuste a duração no cartão.', false, 7000);
    } else if (res.found) {
      toast('🟩 Achei você lendo o print — tela verde aplicada nesse trecho', false, 6000);
    }
    state.history.push(snapshot());
    applyServer(res.project);
    document.querySelector('.tabs [data-tab="edicao"]').click();
    state.focus = res.overlay?.id;
    ensureCutout();
  } catch (e) { toast(e.message, true); }
}

function wordAtHead() {
  const t = $('#video').currentTime, W = state.p.words, del = new Set(state.p.deleted);
  const w0 = W.findIndex(w => w.end > t && !del.has(w.i));
  return w0 < 0 ? W.length - 1 : w0;
}

function insertFileAtHead(file) {
  const W = state.p.words, w0 = wordAtHead();
  // dura ~3 s de fala (dá para esticar/encolher no cartão)
  let w1 = w0;
  while (w1 + 1 < W.length && W[w1 + 1].end - W[w0].start <= 3) w1++;
  // imagem brotando na tela leva um clique (a única hora em que esse tipo de som entra)
  const n = state.p.overlays.filter(o => o.type === 'sfx' && /^click/.test(o.sfx)).length;
  const media = { id: uid(), type: 'media', file, layout: isVideo(file) ? 'full' : 'card', w0, w1 };
  const click = { id: uid(), type: 'sfx', sfx: ['click_classico', 'click_mouse'][n % 2], w0, w1: w0, reason: 'imagem entrando' };
  patch({ overlays: [...state.p.overlays, media, click] });
  document.querySelector('.tabs [data-tab="edicao"]').click();
  state.focus = media.id;
  toast('Arquivo inserido (com clique)');
  setTimeout(() => loadMyFiles(), 300);
}

async function ensureProxy(p) {
  // vídeos HDR do iPhone: a prévia usa uma cópia com cor normal (senão o navegador mostra "estourado")
  try {
    const job = await api(`/api/projects/${p.id}/proxy`, { method: 'POST' });
    const j = await waitJob(job.id);
    if (j.result.preview && state.p?.id === p.id) {
      const v = $('#video'), t = v.currentTime;
      v.src = mediaUrl('preview.mp4'); v.currentTime = t;
      state.p.preview = 'preview.mp4';
      toast('Prévia com cor corrigida pronta');
    }
  } catch {}
}

// O editor aberto acompanha o DISCO: quando o Claude muda o projeto ou os desenhos dos motions pela linha de comando,
// a tela recarrega sozinha (antes, parte da prévia ficava na versão velha e a maximizada já mostrava a nova)
async function watchProject() {
  clearInterval(state.revTimer);
  const pid = state.p?.id;
  try { const r = await api(`/api/projects/${pid}/rev`); state.rev = r.rev; state.motionV = r.motion; state.ui = state.ui || r.ui; } catch {}
  state.revTimer = setInterval(async () => {
    if (!state.p || state.p.id !== pid || document.hidden || tl.drag || tl.fsDrag || state.saving) return;
    let r; try { r = await api(`/api/projects/${pid}/rev`); } catch { return; }
    // o CÓDIGO do editor também acompanha o disco (a aba fica aberta horas: a correção da legenda "tachada" não chegava
    // até ele recarregar): CSS novo troca na hora; JS/HTML novo recarrega a página quando ele não está mexendo em nada
    if (r.ui && state.ui) {
      if (r.ui['style.css'] !== state.ui['style.css']) {
        for (const l of document.querySelectorAll('link[rel=stylesheet]')) if (/style\.css/.test(l.href)) l.href = 'style.css?v=' + r.ui['style.css'];
        state.ui['style.css'] = r.ui['style.css'];
      }
      if ((r.ui['app.js'] !== state.ui['app.js'] || r.ui['index.html'] !== state.ui['index.html']) && $('#video')?.paused
          && !document.querySelector('.modal:not(.hidden), .obs-compose, .obs-draft, .frame.obs-mode, input:focus, textarea:focus')) { location.reload(); return; }
    }
    const motionNew = r.motion !== state.motionV;
    if (r.rev === state.rev && !motionNew) return;
    state.rev = r.rev; state.motionV = r.motion;
    if (motionNew) { state.motionEls = {}; $('#motion-layer').innerHTML = ''; }
    try { const p = await api(`/api/projects/${pid}`); if (state.p?.id === pid) { applyServer(p); tick(true); } } catch {}
  }, 3000);
}

function applyServer(p) {
  const before = state.c?.cuts || [];
  state.p = p; state.c = p.computed;
  pulseChanges(before, state.c.cuts);
  renderAll();
}

// intervalos que estavam em A e não estão em B
function minusIntervals(A, B) {
  const out = [];
  for (const a of A) {
    let parts = [[a.start, a.end]];
    for (const b of B) parts = parts.flatMap(([x, y]) => (b.end <= x || b.start >= y) ? [[x, y]] :
      [[x, Math.min(y, b.start)], [Math.max(x, b.end), y]].filter(([p, q]) => q - p > 0.02));
    out.push(...parts);
  }
  return out;
}
// ao cortar (ou restaurar), o trecho pisca na timeline: dá para ver o que mudou
function pulseChanges(before, after) {
  if (!before.length) return;
  const cut = minusIntervals(before, after), kept = minusIntervals(after, before);
  if (!cut.length && !kept.length) return;
  tl.pulse = { cut, kept, t0: performance.now() };
  const step = () => { drawTimeline(); if (tl.pulse && performance.now() - tl.pulse.t0 < 700) requestAnimationFrame(step); else { tl.pulse = null; drawTimeline(); } };
  requestAnimationFrame(step);
}

function snapshot() { return { deleted: state.p.deleted, overlays: state.p.overlays, settings: state.p.settings, manual: state.p.manual || [], order: state.p.order || [], splits: state.p.splits || [], music: state.p.music || [] }; }
async function patch(body, record = true) {
  const regrade = body.settings && ('grade' in body.settings || 'grade_strength' in body.settings);
  if (record) {
    state.history.push(snapshot());
    if (state.history.length > 200) state.history.shift();
    state.future = [];
  }
  try { applyServer(await api(`/api/projects/${state.p.id}`, { method: 'PATCH', json: body })); if (regrade) updateGradePreview(); }
  catch (e) { toast(e.message, true); }
}
function undo() { const h = state.history.pop(); if (!h) return; state.future.push(snapshot()); patch(h, false); }
function redo() { const h = state.future.pop(); if (!h) return; state.history.push(snapshot()); patch(h, false); }

function renderAll() {
  renderStats();
  renderTranscript();
  renderAnalysis();
  renderOverlays();
  renderStyle();
  renderScenes();
  renderLibrary();
  renderSeqbar();
  layoutFrame();
  drawTimeline();
  tick(true);
}

function renderStats() {
  const c = state.c, p = state.p;
  const pend = p.overlays.filter(o => o.type === 'media' && !o.file).length;
  $('#stats').innerHTML = `${fmt(p.source.duration)} → <b>${fmt(c.duration)}</b> · ${c.cuts.length} cortes · ${c.overlays.length} inserções${pend ? ` · <span style="color:var(--ov)">${pend} B-roll pendentes</span>` : ''}`;
  $('#t-tot').textContent = fmt(c.duration);
  $('#ov-count').textContent = c.overlays.length || '';
}

// ------------------------------------------------------------------ transcrição
function renderTranscript() {
  const box = $('#transcript');
  const scroll = box.scrollTop;
  const { words } = state.p;
  const del = new Set(state.p.deleted);
  const aiDel = new Set();
  const reasons = {};
  for (const c of state.p.ai_cuts || []) for (let i = c.start; i <= c.end; i++) { aiDel.add(i); reasons[i] = c.reason; }
  const ovWords = new Set();
  for (const o of state.p.overlays) if (VISUAL.has(o.type)) for (let i = o.w0; i <= (o.w1 ?? o.w0); i++) ovWords.add(i);
  const maxPause = state.c.settings.max_pause;

  if (!words.length) { box.innerHTML = '<p class="hint">Nenhuma fala detectada neste vídeo.</p>'; return; }
  let html = '<p>';
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    if (k > 0) {
      const gap = w.start - words[k - 1].end;
      const sentenceEnd = /[.?!]$/.test(words[k - 1].w);
      if (gap > 1.6 || (sentenceEnd && gap > 0.9)) html += '</p><p>';
      if (gap >= 0.5) html += `<span class="pause${gap > maxPause ? ' cut' : ''}">${gap.toFixed(1)}s</span> `;
    }
    if (!w.w) { html += `<span class="w" data-i="${k}" hidden></span>`; continue; }
    let cls = 'w';
    if (del.has(k)) cls += ' del' + (aiDel.has(k) ? ' ai' : '');
    if (ovWords.has(k)) cls += ' ovw';
    if ((w.p ?? 1) < 0.5 && !w.edited) cls += ' dub';
    if (w.edited || w.fixed) cls += ' edited';
    const tip = reasons[k] ? `Cortado: ${reasons[k]}` : w.fixed && w.fixed !== true ? `Corrigido: ${w.fixed}` : '';
    const title = tip ? ` title="${esc(tip)}"` : '';
    html += `<span class="${cls}" data-i="${k}"${title}>${esc(w.w)}</span> `;
  }
  box.innerHTML = html + '</p>';
  box.scrollTop = scroll;
  state.curWord = -1;
}

function selectionRange() {
  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const box = $('#transcript');
  if (!box.contains(s.anchorNode) || !box.contains(s.focusNode)) return null;
  const r = s.getRangeAt(0);
  const spans = $$('[data-i]', box).filter(el => r.intersectsNode(el));
  if (!spans.length) return null;
  return [+spans[0].dataset.i, +spans.at(-1).dataset.i];
}

function updateSelbar() {
  const r = selectionRange();
  const bar = $('#selbar');
  state.sel = r;
  if (!r) { bar.classList.add('hidden'); return; }
  const rect = window.getSelection().getRangeAt(0).getBoundingClientRect();
  bar.classList.remove('hidden');
  const bw = bar.offsetWidth;
  bar.style.left = Math.max(8, Math.min(window.innerWidth - bw - 8, rect.left + rect.width / 2 - bw / 2)) + 'px';
  bar.style.top = Math.max(8, rect.top - 46) + 'px';
}
function clearSel() { window.getSelection().removeAllRanges(); $('#selbar').classList.add('hidden'); }

function setDeleted(range, cut) {
  const d = new Set(state.p.deleted);
  for (let i = range[0]; i <= range[1]; i++) cut ? d.add(i) : d.delete(i);
  clearSel();
  patch({ deleted: [...d] });
}

// ------------------------------------------------------------------ edição do texto (legenda)
async function saveWords(i0, i1, text) {
  const old = state.p.words.slice(i0, i1 + 1).map(w => w.w).filter(Boolean).join(' ');
  if (text.trim() === old.trim()) return;
  state.history.push(snapshot());
  try {
    const r = await api(`/api/projects/${state.p.id}/words`, { method: 'POST', json: { i0, i1, text } });
    applyServer(r);
    toast(r.learned?.length ? `Texto corrigido · "${r.learned.join(', ')}" entrou no vocabulário` : 'Texto corrigido');
  } catch (e) { toast(e.message, true); }
}

function editWordsInline([i0, i1]) {
  const box = $('#transcript');
  const spans = $$('[data-i]', box).filter(el => +el.dataset.i >= i0 && +el.dataset.i <= i1);
  if (!spans.length) return;
  const text = state.p.words.slice(i0, i1 + 1).map(w => w.w).filter(Boolean).join(' ');
  const inp = document.createElement('input');
  inp.className = 'w-edit';
  inp.value = text;
  inp.style.width = Math.max(80, text.length * 9 + 30) + 'px';
  spans[0].before(inp);
  spans.forEach(sp => sp.hidden = true);
  inp.focus(); inp.select();
  let done = false;
  const outside = e => { if (e.target !== inp) finish(true); };
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  const finish = save => {
    if (done) return; done = true;
    document.removeEventListener('mousedown', outside, true);
    const value = inp.value;
    // o campo SEMPRE fecha (mesmo sem mudança ou se der erro); a transcrição volta ao normal na hora
    inp.remove(); spans.forEach(sp => sp.hidden = !sp.textContent);
    if (save) saveWords(i0, i1, value);
  };
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  inp.addEventListener('blur', () => finish(true));
}

function setupCaptionEditing() {
  // Vídeo pausado: clique numa PALAVRA da legenda/destaque e corrija ali mesmo. Só aquela palavra
  // vira editável — fonte, tamanho, cor e linhas ficam exatamente como estão; nada dá play.
  const layer = $('#cap-layer');
  const stop = e => { if (e.target.closest('[data-i]') && $('#video').paused) e.stopPropagation(); };
  layer.addEventListener('mousedown', stop);
  layer.addEventListener('dblclick', stop);
  layer.addEventListener('click', e => {
    const el = e.target.closest('[data-i]');
    if (!el || !$('#video').paused) return;
    e.stopPropagation(); e.preventDefault();
    if (el.isContentEditable) return;
    const i = +el.dataset.i;
    const original = state.p.words[i].w;
    state.editingCap = true;
    el.textContent = original;
    el.contentEditable = 'true';
    el.spellcheck = false;
    el.focus();
    const sel = window.getSelection(); sel.selectAllChildren(el);
    let done = false;
    const finish = save => {
      if (done) return; done = true;
      el.contentEditable = 'false';
      state.editingCap = false;
      layer._h = null;
      const txt = el.textContent.replace(/\s+/g, ' ').trim();
      if (save && txt && txt !== original) saveWords(i, i, txt);
      else { el.textContent = original; tick(true); }
    };
    el.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); el.blur(); }
      if (ev.key === 'Escape') { ev.preventDefault(); finish(false); el.blur(); }
    });
    el.addEventListener('blur', () => finish(true), { once: true });
  });
}

function setupTranscript() {
  const box = $('#transcript');
  box.addEventListener('click', e => {
    const w = e.target.closest('[data-i]');
    if (!w || !window.getSelection().isCollapsed) return;
    if (state.editMode) { editWordsInline([+w.dataset.i, +w.dataset.i]); return; }
    $('#video').currentTime = state.p.words[+w.dataset.i].start;
    tick(true);
  });
  box.addEventListener('dblclick', e => {
    const w = e.target.closest('[data-i]');
    if (!w) return;
    window.getSelection().removeAllRanges();
    const i = +w.dataset.i;
    editWordsInline([i, i]);
  });
  document.addEventListener('selectionchange', () => requestAnimationFrame(updateSelbar));
  $('#selbar').addEventListener('mousedown', e => e.preventDefault());
  $('#selbar').addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const r = state.sel;
    if (!act || !r) return;
    const words = state.p.words.slice(r[0], r[1] + 1).map(w => w.w).join(' ');
    const base = { w0: r[0], w1: r[1] };
    if (act === 'cut') return setDeleted(r, true);
    if (act === 'restore') return setDeleted(r, false);
    clearSel();
    if (act === 'edit') return editWordsInline(r);
    if (act === 'emphasis') return addOverlay({ type: 'emphasis', key: '', ...base });
    if (act === 'greenscreen') return pickGreenscreenFile(r);
    if (act === 'search') return openSearch({ ...base, query: words, source: 'wikipedia' });
    if (act === 'media') return pickAsset(file => addOverlay({ type: 'media', file, layout: 'full', ...base }));
    if (act === 'text') return addOverlay({ type: 'text', style: 'keyword', text: words.slice(0, 40), ...base });
    if (act === 'motion') return addOverlay({ type: 'motion', template: 'lettering', params: { text: words.slice(0, 60) }, ...base });
    if (act === 'sfx') return addOverlay({ type: 'sfx', sfx: 'pop', w0: r[0], w1: r[0] });
    if (act === 'zoom') return addOverlay({ type: 'zoom', ...base });
    if (act === 'behind') return addOverlay({ type: 'behind', text: words.split(' ').slice(0, 2).join(' '), ...base });
    if (act === 'perspective') return addOverlay({ type: 'perspective', ...base });
  });
}

// ------------------------------------------------------------------ plano / análise
function renderAnalysis() {
  const box = $('#analysis');
  const pl = state.p.plan;
  if (!pl || !pl.analysis) { box.innerHTML = ''; return; }
  const a = pl.analysis;
  const label = { regras: 'regras locais', ollama: 'IA local', claude_api: 'Claude', claude_code: 'Claude Code' }[pl.engine] || pl.engine;
  box.innerHTML = `<div class="hint">Plano gerado por <b>${esc(label)}</b>.</div>
    ${a.hook ? `<div class="hook"><b>Gancho:</b> ${esc(a.hook)}</div>` : ''}
    ${a.summary && pl.engine !== 'regras' ? `<p class="muted">${esc(a.summary)}</p>` : ''}
    <div class="chips">${(a.sections || []).map(s => `<span class="chip" data-w="${s.start}">${esc(s.title)}</span>`).join('')}</div>`;
  $$('.chip', box).forEach(c => c.onclick = () => { $('#video').currentTime = state.p.words[+c.dataset.w].start; tick(true); });
}

async function runJob(btn, path, body, okMsg) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = '⏳ trabalhando…';
  try {
    const job = await api(`/api/projects/${state.p.id}/${path}`, { method: 'POST', json: body || {} });
    state.history.push(snapshot());
    const j = await waitJob(job.id, j => { if (j.message) btn.textContent = '⏳ ' + j.message.slice(0, 40); });
    applyServer(await api(`/api/projects/${state.p.id}`));
    toast(okMsg(j.result), false, 6000);
    return j.result;
  } catch (e) { toast(e.message, true, 9000); }
  finally { btn.disabled = false; btn.textContent = label; }
}

// ------------------------------------------------------------------ inserções
function addOverlay(o) {
  o.id = uid();
  patch({ overlays: [...state.p.overlays, o] });
  document.querySelector('.tabs [data-tab="edicao"]').click();
  state.focus = o.id;
  toast(`${TYPE_INFO[o.type][1]} adicionado`);
}
function editOverlay(id, changes) {
  patch({ overlays: state.p.overlays.map(o => o.id === id ? { ...o, ...changes, auto: false } : o) });
}
function removeOverlay(id) { patch({ overlays: state.p.overlays.filter(o => o.id !== id) }); }

function pickAsset(cb, accept = 'image/*,video/*') {
  const inp = $('#asset-input');
  inp.accept = accept;
  inp.value = '';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    const fd = new FormData(); fd.append('file', f);
    toast('Enviando arquivo…');
    try { const r = await api(`/api/projects/${state.p.id}/assets`, { method: 'POST', body: fd }); cb(r.file, r.kind); }
    catch (e) { toast(e.message, true); }
  };
  inp.click();
}

function wordsText(w0, w1) {
  const t = state.p.words.slice(w0, (w1 ?? w0) + 1).map(w => w.w).join(' ');
  return t.length > 80 ? t.slice(0, 80) + '…' : t;
}

const MOTION_FIELDS = {
  lettering: [['text', 'Frase'], ['highlight', 'Palavras em destaque']],
  icone: [['icon', 'Emoji/ícone'], ['label', 'Rótulo']],
  lista: [['title', 'Título'], ['items', 'Itens (um por linha)', 'lines']],
  contador: [['value', 'Número'], ['prefix', 'Antes (ex.: R$ )'], ['suffix', 'Depois (ex.: mil)'], ['label', 'Legenda']],
  comparacao: [['left_label', 'Rótulo esquerda'], ['left', 'Esquerda'], ['right_label', 'Rótulo direita'], ['right', 'Direita']],
  card3d: [],
  carrossel3d: [],
};

function renderOverlays() {
  const filters = $('#ov-filters');
  const counts = {};
  for (const o of state.c.overlays) counts[o.type] = (counts[o.type] || 0) + 1;
  filters.innerHTML = `<span class="chip ${state.filter === 'all' ? 'on' : ''}" data-f="all">Tudo ${state.c.overlays.length}</span>` +
    Object.entries(counts).map(([t, n]) => `<span class="chip ${state.filter === t ? 'on' : ''}" data-f="${t}">${TYPE_INFO[t]?.[1] || t} ${n}</span>`).join('');
  $$('.chip', filters).forEach(c => c.onclick = () => { state.filter = c.dataset.f; renderOverlays(); });

  const list = $('#ov-list');
  list.innerHTML = '';
  const ovs = state.c.overlays.filter(o => state.filter === 'all' || o.type === state.filter).sort((a, b) => a.a - b.a);
  if (!ovs.length) list.innerHTML = '<p class="hint">Nenhuma inserção. Gere um plano ou selecione palavras na aba Fala.</p>';
  for (const o of ovs) {
    const el = document.createElement('div');
    // cartão recolhido: uma linha (ícone, nome, tempo, trecho); abre ao clicar
    const open = state.focus === o.id || state.openCards?.has(o.id);
    el.className = 'card compact' + (open ? ' open focus' : '');
    const [ic, name] = TYPE_INFO[o.type] || ['?', o.type];
    el.innerHTML = `<div class="row card-head"><span class="icon">${ic}</span><b>${name}</b><span class="muted">${fmt(o.a)}</span>
      <span class="card-sub">${esc(wordsText(o.w0, o.w1))}</span><div class="spacer"></div>
      <button class="act go" title="Ir para esse ponto">▶</button><button class="x" title="Remover">✕</button></div>
      <div class="fields"></div>
      <div class="quote">“${esc(wordsText(o.w0, o.w1))}”${o.reason ? ` · <i>${esc(o.reason)}</i>` : ''}</div>`;
    $('.card-head', el).addEventListener('click', ev => {
      selectItem('overlay', o.id);
      if (ev.target.closest('button')) return;
      state.openCards = state.openCards || new Set();
      if (el.classList.toggle('open')) state.openCards.add(o.id); else { state.openCards.delete(o.id); if (state.focus === o.id) state.focus = null; }
    });
    const fields = $('.fields', el);
    $('.x', el).onclick = () => removeOverlay(o.id);
    $('.go', el).onclick = () => { $('#video').currentTime = Math.max(0, state.p.words[o.w0].start - 0.3); tick(true); };

    if (o.type === 'text') {
      fields.innerHTML = `<input type="text" class="txt"><select class="sty"><option value="title">Título no topo</option><option value="keyword">Palavra grande no centro</option><option value="lower">Faixa inferior (nome)</option></select>`;
      const t = $('.txt', fields); t.value = o.text || ''; t.onchange = () => editOverlay(o.id, { text: t.value });
      const s = $('.sty', fields); s.value = o.style || 'title'; s.onchange = () => editOverlay(o.id, { style: s.value });
    } else if (o.type === 'emphasis') {
      const words = (o.layout?.lines || []).flatMap(l => l.words.map(t => t.w));
      fields.innerHTML = `<label>Palavra em dourado <select class="key">${words.map(w => `<option>${esc(w)}</option>`).join('')}</select></label>
        <label>Modelo <select class="var"><option value="">Automático</option><option value="bigend">Justificado (palavra-chave enorme)</option><option value="stack">Bloco à direita</option><option value="atras">✦ Especial: palavra gigante atrás da cabeça</option></select></label>`;
      const k = $('.key', fields); k.value = (o.layout?.lines || []).find(l => l.gold)?.words[0]?.w || '';
      k.onchange = () => editOverlay(o.id, { key: k.value });
      const v = $('.var', fields); v.value = o.variant || ''; v.onchange = () => editOverlay(o.id, { variant: v.value || null });
    } else if (o.type === 'behind') {
      fields.innerHTML = `<input type="text" class="txt" placeholder="1–2 palavras">`;
      const t = $('.txt', fields); t.value = o.text || ''; t.onchange = () => editOverlay(o.id, { text: t.value });
    } else if (o.type === 'sfx') {
      fields.innerHTML = `<div class="row"><select class="sx">${state.status.sfx.filter(s => !s.hidden).map(s => `<option value="${s.name}">${esc(s.cat)} · ${esc(s.desc)}</option>`).join('')}</select><button class="act play-sfx">▶</button></div>`;
      const s = $('.sx', fields); s.value = o.sfx; s.onchange = () => editOverlay(o.id, { sfx: s.value });
      $('.play-sfx', fields).onclick = () => playSfx(s.value);
      const more = document.createElement('button'); more.className = 'act'; more.textContent = 'escolher outro…';
      more.onclick = () => openSfxPicker(o); $('.row', fields).appendChild(more);
    } else if (o.type === 'media') {
      if (o.file) {
        fields.innerHTML = `<div class="row">${isVideo(o.file) ? `<video class="thumb" src="${assetUrl(o.file)}" muted></video>` : `<img class="thumb" src="${assetUrl(o.file)}">`}
          <select class="lay"><option value="viral">Modelo viral (quadro no fundo escuro)</option><option value="topo">Tela dividida 1 (sua cabeça sobre o ativo)</option><option value="meio">Tela dividida 2 (50/50)</option><option value="full">Tela cheia</option><option value="card">Card (fundo desfocado)</option><option value="card3d">Card 3D</option><option value="pip">Janela</option></select>
          <button class="act swap">trocar</button></div>
          <div class="row"><span class="muted">Duração</span><button class="act shorter" title="Termina uma palavra antes">−</button>
          <span class="dur">${(state.p.words[o.w1].end - state.p.words[o.w0].start).toFixed(1)} s</span>
          <button class="act longer" title="Termina uma palavra depois">＋</button></div>`;
        const s = $('.lay', fields); s.value = o.layout || 'full'; s.onchange = () => editOverlay(o.id, { layout: s.value });
        $('.shorter', fields).onclick = () => o.w1 > o.w0 && editOverlay(o.id, { w1: o.w1 - 1 });
        $('.longer', fields).onclick = () => o.w1 + 1 < state.p.words.length && editOverlay(o.id, { w1: o.w1 + 1 });
      } else {
        fields.innerHTML = `<div class="pending">⏳ Pendente: ${esc(o.desc || o.query || '')}</div>
          <div class="row"><button class="act swap">🔎 buscar (${esc(o.source || 'commons')})</button><button class="act up">＋ meu arquivo</button></div>`;
        $('.up', fields).onclick = () => pickAsset(file => editOverlay(o.id, { file }));
      }
      $('.swap', fields).onclick = () => openSearch({ overlay: o.id, query: o.query || wordsText(o.w0, o.w1), source: o.source || 'commons' });
    } else if (o.type === 'greenscreen') {
      fields.innerHTML = `<div class="row"><img class="thumb" src="${assetUrl(o.file)}">
          <select class="corner"><option value="bl">Eu no canto esquerdo</option><option value="br">Eu no canto direito</option></select>
          <select class="size"><option value="0.42">Pequeno</option><option value="0.52">Médio</option><option value="0.62">Grande</option></select></div>
        <div class="row"><span class="muted">Duração</span><button class="act shorter">−</button>
          <span class="dur">${(state.p.words[o.w1].end - state.p.words[o.w0].start).toFixed(1)} s</span><button class="act longer">＋</button>
          <span class="muted">· na exportação você sai recortado</span></div>`;
      const c = $('.corner', fields); c.value = o.corner || 'bl'; c.onchange = () => editOverlay(o.id, { corner: c.value });
      const th = $('.thumb', fields); th.title = 'Clique para trocar o print deste trecho'; th.style.cursor = 'pointer';
      th.onclick = () => chooseGsImage(o);
      const z = $('.size', fields); z.value = String(o.size || 0.52); z.onchange = () => editOverlay(o.id, { size: +z.value });
      $('.shorter', fields).onclick = () => o.w1 > o.w0 && editOverlay(o.id, { w1: o.w1 - 1 });
      $('.longer', fields).onclick = () => o.w1 + 1 < state.p.words.length && editOverlay(o.id, { w1: o.w1 + 1 });
    } else if (o.type === 'motion') {
      fields.innerHTML = `<select class="tpl">${Object.keys(state.status.templates).map(t => `<option value="${t}">${t}</option>`).join('')}</select>`;
      const s = $('.tpl', fields); s.value = o.template; s.onchange = () => editOverlay(o.id, { template: s.value });
      for (const [key, label, kind] of MOTION_FIELDS[o.template] || []) {
        const lab = document.createElement('label');
        lab.textContent = label;
        const inp = document.createElement(kind === 'lines' ? 'textarea' : 'input');
        const val = (o.params || {})[key];
        inp.value = kind === 'lines' ? (val || []).join('\n') : (val ?? '');
        inp.onchange = () => editOverlay(o.id, { params: { ...(o.params || {}), [key]: kind === 'lines' ? inp.value.split('\n').filter(Boolean) : inp.value } });
        lab.appendChild(inp);
        fields.appendChild(lab);
      }
      if (o.template === 'card3d') {
        const b = document.createElement('button'); b.className = 'act'; b.textContent = o.file ? 'trocar imagem' : '＋ escolher imagem';
        b.onclick = () => pickAsset(file => editOverlay(o.id, { file }), 'image/*'); fields.appendChild(b);
      }
      if (o.template === 'carrossel3d') {
        const b = document.createElement('button'); b.className = 'act'; b.textContent = `＋ imagens (${(o.params?.files || []).length})`;
        b.onclick = () => pickAsset(file => editOverlay(o.id, { params: { ...(o.params || {}), files: [...(o.params?.files || []), file] } }), 'image/*');
        fields.appendChild(b);
      }
    }
    list.appendChild(el);
  }
  state.focus = null;
}

const sfxCache = {};
function playSfx(name, vol = 1, rate = 1) {
  const s = state.status.sfx.find(x => x.name === name); if (!s) return;
  const a = sfxCache[name] || (sfxCache[name] = new Audio('/sfx/' + encodeURIComponent(s.file)));
  // na MESMA velocidade do vídeo (o MP4 acelera os efeitos junto com a voz): a 1x as teclas da máquina de escrever
  // atrasavam e embolavam com as letras na prévia ("som truncado, estranho")
  a.preservesPitch = true; a.playbackRate = rate;
  a.volume = Math.min(1, vol); a.currentTime = 0; a.play().catch(() => {});
}

// ------------------------------------------------------------------ busca de materiais
const search = { ctx: null, source: 'wikipedia', results: [] };
function openSearch(ctx) {
  search.ctx = ctx;
  search.source = ctx.source && ctx.source !== 'proprio' ? ctx.source : 'wikipedia';
  const tabs = $('#src-tabs');
  const srcs = { ...state.status.sources, meus: 'Meus arquivos' };
  tabs.innerHTML = Object.entries(srcs).map(([k, v]) => `<button data-v="${k}">${esc(v.replace(/ \(.*/, ''))}</button>`).join('');
  $$('button', tabs).forEach(b => b.onclick = () => { search.source = b.dataset.v; syncTabs(); doSearch(); });
  $('#src-q').value = ctx.query || '';
  $('#src-detail').classList.add('hidden');
  syncTabs();
  $('#search').classList.remove('hidden');
  doSearch();
}
function syncTabs() {
  $$('#src-tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === search.source));
  $('#src-hint').textContent = SOURCE_HINT[search.source] || '';
}
async function doSearch() {
  const q = $('#src-q').value.trim();
  const box = $('#src-results');
  $('#src-detail').classList.add('hidden');
  if (search.source === 'meus') {
    const assets = await api(`/api/projects/${state.p.id}/assets`);
    search.results = assets.map(a => ({ mine: true, kind: a.kind, file: a.file, title: a.file.replace(/^[a-f0-9]{6}_/, ''), thumb: a.kind === 'image' ? assetUrl(a.file) : null }));
  } else {
    if (!q) { box.innerHTML = ''; return; }
    box.innerHTML = '<p class="hint">Buscando…</p>';
    try { search.results = await api(`/api/sources/search?source=${search.source}&q=${encodeURIComponent(q)}&lang=${state.p.language || 'pt'}`); }
    catch (e) { box.innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
  }
  box.innerHTML = search.results.length ? '' : '<p class="hint">Nada encontrado. Tente outras palavras (em inglês costuma render mais no Commons/Arquivo/NASA).</p>';
  search.results.forEach((r, k) => {
    const el = document.createElement('div');
    el.className = 'res';
    const icon = r.kind === 'video' ? '▶' : r.kind === 'page' ? '📰' : '';
    el.innerHTML = `<div class="th" style="${r.thumb ? `background-image:url('${esc(r.thumb)}')` : ''}">${r.thumb ? '' : icon}</div>
      <div class="tt"></div><div class="kd">${r.kind === 'page' ? 'manchete / print' : r.kind === 'video' ? 'vídeo' : 'imagem'}</div>`;
    $('.tt', el).textContent = r.title;
    el.onclick = () => detail(r);
    box.appendChild(el);
  });
}

async function detail(r) {
  const d = $('#src-detail');
  d.classList.remove('hidden');
  if (r.mine) return useMaterial(r);
  let media = '';
  if (r.kind === 'image') media = `<img src="${esc(r.url || r.thumb)}">`;
  if (r.kind === 'video') media = '<p class="hint">Carregando prévia…</p>';
  if (r.kind === 'page') media = `<p>${esc(r.desc || '')}</p>`;
  d.innerHTML = `<b></b><div class="credit"></div>${media}
    <div class="row" style="margin-top:10px">
      ${r.kind === 'video' ? `<label class="muted">Início <input type="number" id="cl-start" value="0" min="0" step="0.5" style="width:80px"> s</label>
         <label class="muted">Duração <input type="number" id="cl-len" value="8" min="1" max="30" step="0.5" style="width:70px"> s</label>
         <button class="act" id="cl-here">usar o ponto atual da prévia</button>` : ''}
      ${r.kind === 'page' ? `<select id="pg-mode"><option value="card">Card de manchete limpo</option><option value="print">Print da página</option></select>` : ''}
      <div class="spacer"></div><a class="act" href="${esc(r.page_url || '#')}" target="_blank" rel="noopener">abrir fonte ↗</a>
      <button class="primary" id="use">Usar no vídeo</button></div>`;
  $('b', d).textContent = r.title;
  $('.credit', d).textContent = `${r.credit || ''} · licença: ${r.license || '?'}`;
  if (r.kind === 'video') {
    try {
      const { url } = await api('/api/sources/resolve', { method: 'POST', json: r });
      d.querySelector('.hint').outerHTML = `<video id="cl-vid" src="${esc(url)}" controls muted preload="metadata"></video>`;
      $('#cl-here').onclick = () => { $('#cl-start').value = $('#cl-vid').currentTime.toFixed(1); };
    } catch (e) { d.querySelector('.hint').textContent = 'Sem prévia: ' + e.message; }
  }
  $('#use').onclick = () => useMaterial(r);
  d.scrollIntoView({ behavior: 'smooth' });
}

async function useMaterial(r) {
  const ctx = search.ctx;
  $('#search').classList.add('hidden');
  if (r.mine) {
    if (ctx.overlay) return editOverlay(ctx.overlay, { file: r.file });
    return addOverlay({ type: 'media', file: r.file, layout: 'full', w0: ctx.w0, w1: ctx.w1 });
  }
  let oid = ctx.overlay;
  if (!oid) {   // cria a inserção já no lugar certo, depois preenche com o arquivo
    oid = uid();
    await patch({ overlays: [...state.p.overlays, { id: oid, type: 'media', file: null, layout: r.kind === 'page' ? 'card' : 'full', w0: ctx.w0, w1: ctx.w1, query: $('#src-q').value, source: search.source }] });
  }
  toast('Baixando material…', false, 30000);
  try {
    const job = await api(`/api/projects/${state.p.id}/fetch`, { method: 'POST', json: {
      result: r, overlay_id: oid,
      start: +($('#cl-start')?.value || 0), length: +($('#cl-len')?.value || 8), mode: $('#pg-mode')?.value || 'card' } });
    await waitJob(job.id);
    applyServer(await api(`/api/projects/${state.p.id}`));
    toast('Material adicionado ✓');
  } catch (e) { toast(e.message, true, 8000); }
}

// ------------------------------------------------------------------ estilo
function renderStyle() {
  const s = state.c.settings;
  $$('.seg[data-setting]').forEach(seg => {
    $$('button', seg).forEach(b => b.classList.toggle('on', seg.dataset.setting === 'speed'
      ? Math.abs((+s.speed || 1) - +b.dataset.v) < 0.001 : String(s[seg.dataset.setting]) === b.dataset.v));
  });
  $('#set-upper').checked = !!s.uppercase;
  $('#set-accent').value = s.accent || '#C29A5B';
  const styles = state.status.styles || {};
  $('#set-style').innerHTML = Object.entries(styles).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('');
  $('#set-style').value = s.style || 'padrao';
  $('#style-default').checked = (state.status.default_style || 'padrao') === (s.style || 'padrao');
  const cur = styles[s.style || 'padrao'] || {};
  $('#style-desc').textContent = cur.description || '';
  $('#style-palette').innerHTML = Object.entries(cur.palette || {}).map(([n, h]) => `<span title="${h}"><i style="background:${h}"></i>${esc(n)}</span>`).join('');
  $('#set-capbox').checked = !!s.caption_box;
  $('#set-progress').checked = !!s.progress_bar;
  $('#set-voice').checked = !!s.voice;
  $('#set-inserts').checked = !!s.inserts;
  const sliders = [['#set-pause', 'max_pause', '#v-pause', v => v.toFixed(2) + 's'], ['#set-pad', 'pad', '#v-pad', v => v.toFixed(2) + 's'],
    ['#set-vol', 'music_volume', '#v-vol', volDb], ['#set-sfx', 'sfx_volume', '#v-sfx', v => Math.round(v * 100) + '%'],
    ['#set-zoom', 'zoom_strength', '#v-zoom', v => '+' + Math.round((v - 1) * 100) + '%'],
    ['#set-grade', 'grade_strength', '#v-grade', v => Math.round(v * 100) + '%']];
  for (const [id, key, lab, f] of sliders) { $(id).value = id === '#set-vol' ? volToDb(s[key]) : s[key]; $(lab).textContent = f(+s[key]); }
  const mb = $('#music-box');
  mb.innerHTML = '';
  if (s.music) {
    mb.innerHTML = `<div class="card"><div class="row"><span>🎵</span><span class="name"></span><div class="spacer"></div><button class="x">✕</button></div></div>`;
    $('.name', mb).textContent = s.music.replace(/^[a-f0-9]{6}_/, '');
    $('.x', mb).onclick = () => patch({ settings: { music: null } });
  } else {
    const b = document.createElement('button');
    b.className = 'tool'; b.textContent = '＋ Adicionar música';
    b.onclick = () => pickAsset(file => patch({ settings: { music: file } }), 'audio/*');
    mb.appendChild(b);
  }
}

function setupStyle() {
  $$('.seg[data-setting]').forEach(seg => seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const key = seg.dataset.setting, val = key === 'speed' ? +b.dataset.v : b.dataset.v;
    patch({ settings: { [key]: val } });
  }));
  $('#set-upper').onchange = e => patch({ settings: { uppercase: e.target.checked } });
  $('#set-accent').onchange = e => patch({ settings: { accent: e.target.value } });
  $('#set-capbox').onchange = e => patch({ settings: { caption_box: e.target.checked } });
  $('#set-progress').onchange = e => patch({ settings: { progress_bar: e.target.checked } });
  const applyStyle = async () => {
    state.history.push(snapshot());
    applyServer(await api(`/api/projects/${state.p.id}/style`, { method: 'POST', json: { slug: $('#set-style').value, default: $('#style-default').checked } }));
    state.status = await api('/api/status');
    renderStyle(); updateGradePreview();
    toast('Identidade visual aplicada');
  };
  $('#set-style').onchange = applyStyle;
  $('#style-default').onchange = applyStyle;
  $('#set-voice').onchange = e => patch({ settings: { voice: e.target.checked } });
  $('#set-inserts').onchange = e => patch({ settings: { inserts: e.target.checked } });
  const live = (id, key, label, f) => {
    const el = $(id), conv = id === '#set-vol' ? dbToVol : x => x;       // o da música anda em dB
    el.oninput = () => { $(label).textContent = f(conv(+el.value)); };
    el.onchange = () => patch({ settings: { [key]: conv(+el.value) } });
  };
  live('#set-pause', 'max_pause', '#v-pause', v => v.toFixed(2) + 's');
  live('#set-pad', 'pad', '#v-pad', v => v.toFixed(2) + 's');
  live('#set-vol', 'music_volume', '#v-vol', volDb);
  live('#set-sfx', 'sfx_volume', '#v-sfx', v => Math.round(v * 100) + '%');
  live('#set-zoom', 'zoom_strength', '#v-zoom', v => '+' + Math.round((v - 1) * 100) + '%');
  live('#set-grade', 'grade_strength', '#v-grade', v => Math.round(v * 100) + '%');
}

// ------------------------------------------------------------------ player / prévia
const LOOK_CSS = {
  none: '', cinema: 'contrast(1.08) saturate(1.05) sepia(.12) hue-rotate(-6deg)', quente: 'sepia(.22) saturate(1.12)',
  frio: 'hue-rotate(12deg) saturate(.92) contrast(1.05)', pb: 'grayscale(1) contrast(1.18)', vintage: 'sepia(.45) contrast(.92) saturate(.85)',
  vivido: 'saturate(1.3) contrast(1.06)', kronos: 'sepia(.14) saturate(.86) contrast(.93) brightness(1.03)',
};
function aspect() {
  const f = state.c.settings.format, s = state.p.source;
  return { '9:16': 9 / 16, '1:1': 1, '16:9': 16 / 9 }[f] || (s.width / s.height) || 16 / 9;
}
function layoutFrame() {
  if (!state.c) return;
  const stage = $('.stage'), fr = $('#frame');
  // zera antes de medir: senão o próprio vídeo (grande, ex.: saindo da tela cheia) infla a área
  fr.style.width = '0px'; fr.style.height = '0px';
  const W = stage.clientWidth, H = stage.clientHeight, a = aspect();
  let w = W, h = W / a;
  if (h > H) { h = H; w = H * a; }
  fr.style.width = w + 'px'; fr.style.height = h + 'px';
  fr.classList.toggle('vertical', a < 1);
  fr.classList.toggle('contain', state.c.settings.format === 'original');
  $('#video').style.filter = [state.gradeCss, LOOK_CSS[state.c.settings.look]].filter(Boolean).join(' ');
  const st = state.c.settings;
  const hexA = (h, a) => { const n = parseInt((h || '#000000').slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  fr.style.setProperty('--cap-color', st.caption_color || '#fff');
  fr.style.setProperty('--cap-shade', hexA(st.caption_outline, .7));
  fr.style.setProperty('--cap-box', hexA(st.caption_box_color, st.caption_box_opacity ?? .78));
  fr.style.setProperty('--progress', st.progress_color || st.accent);
  $('#progress-layer').style.display = st.progress_bar ? 'block' : 'none';
  document.body.classList.toggle('no-inserts', !state.c.settings.inserts);
}

function segIndexAt(t) {
  const segs = state.c.segments;
  for (let k = 0; k < segs.length; k++) if (t >= segs[k].start - 0.001 && t < segs[k].end) return k;
  return -1;
}
function toOutput(t) {
  const segs = state.c.segments;
  for (const s of segs) if (t >= s.start && t <= s.end) return s.out + (t - s.start);
  let nxt = null;
  for (const s of segs) if (s.start > t && (!nxt || s.start < nxt.start)) nxt = s;
  if (nxt) return nxt.out;
  const l = segs.reduce((a, b) => (!a || b.end > a.end ? b : a), null);
  return l ? l.out + l.end - l.start : 0;
}

function loop() {
  requestAnimationFrame(loop);
  try { tick(); } catch (e) { console.error(e); }
}

const vframe = { on: false };
function zoomAt(t) {
  const segs = state.c.segments, k = segIndexAt(t);
  if (k < 0) return 1;
  const p = segs[k], pr = Math.max(0, Math.min(1, (t - p.start) / Math.max(0.01, p.end - p.start)));
  return (p.zoom || 1) * ((p.kb0 ?? 1) + ((p.kb1 ?? 1) - (p.kb0 ?? 1)) * pr);
}
function applyZoom(v, t) {
  const zs = zoomAt(t);
  v.style.transform = zs > 1.0005 ? `scale(${zs.toFixed(5)})` : '';
  const hc = document.getElementById('heat-cut');
  if (hc && !hc.classList.contains('hidden')) hc.style.transform = v.style.transform;   // o recorte acompanha o zoom
}

// vídeo transparente (recorte dele) andando junto com o principal: parado → mesmo quadro; tocando → dá a partida
// uma vez e corrige a velocidade aos pouquinhos (reposicionar a cada quadro travava)
function syncAlpha(el, v, t) {
  if (v.paused) {
    if (!el.paused) el.pause();
    if (!el._starting && Math.abs(el.currentTime - t) > 0.04) el.currentTime = t;
  } else if (el.paused) {
    if (!el._starting) {
      el._starting = true;
      el.playbackRate = v.playbackRate;
      el.currentTime = t + 0.05;
      el.play().catch(() => {}).finally(() => { el._starting = false; });
      setTimeout(() => { el._starting = false; }, 800);
    }
  } else {
    const diff = el.currentTime - t;
    if (Math.abs(diff) > 0.15) { el.currentTime = t + 0.02; el.playbackRate = v.playbackRate; }
    else el.playbackRate = v.playbackRate * (1 - Math.max(-0.12, Math.min(0.12, diff * 2.5)));
  }
}

// CALOR: camada vermelha atrás dele, subindo devagar (rampa = 75% do trecho), e o recorte por cima — igual ao render
function heatTick(out, t, v) {
  const tint = $('#heat-tint'), hc = $('#heat-cut');
  if (!tint || !hc) return;
  const ov = state.c.overlays.find(o => o.type === 'calor' && out >= o.a - 1.5 && (out < o.b || o.hold || o.b >= state.c.duration - 0.1));
  const url = state.p.cutout ? mediaUrl(state.p.cutout) : null;
  if (!ov || !url) {
    if (!tint.classList.contains('hidden')) { tint.classList.add('hidden'); hc.classList.add('hidden'); $('#heat-tint2')?.classList.add('hidden'); if (!hc.paused) hc.pause(); }
    return;
  }
  if (hc.dataset.src !== url) { hc.src = url; hc.dataset.src = url; }
  syncAlpha(hc, v, t);
  const vidBg = !!ov.image && /\.(mp4|mov|webm)$/i.test(ov.image);     // cenário em vídeo: entra seco (render igual)
  const b = Math.max(ov.a + 0.6, ov.b), ramp = vidBg ? 0.04 : Math.max(0.6, (b - ov.a) * (ov.ramp ?? 0.75));
  const hold = ov.hold || b >= state.c.duration - 0.1;           // o vermelho não se desfaz no fim (igual ao render)
  const k = out < ov.a ? 0 : Math.min(1, (out - ov.a) / ramp) * (hold ? 1 : Math.min(1, Math.max(0, (b - out) / 0.25)));
  const on = out >= ov.a;
  const t2 = $('#heat-tint2');
  tint.classList.toggle('hidden', !on); hc.classList.toggle('hidden', !on); t2?.classList.toggle('hidden', !on);
  // cenário em vez do vermelho (ov.image, V018): a imagem cobrindo a tela atrás dele (render: o mesmo "cover")
  const isVid = !!ov.image && /\.(mp4|mov|webm)$/i.test(ov.image);
  const bgImg = ov.image && !isVid ? `center / cover no-repeat url("${assetUrl(ov.image)}")` : '';
  if (tint.dataset.bg !== bgImg) { tint.style.background = isVid ? 'transparent' : bgImg; tint.dataset.bg = bgImg; }
  // cenário em VÍDEO (V018: o Goya se construindo atrás dele): começa em ov.a e fica no último quadro (render: tpad)
  let hv = tint.querySelector('video');
  if (isVid) {
    const src = assetUrl(ov.image);
    if (!hv) { hv = document.createElement('video'); hv.muted = true; hv.playsInline = true; hv.preload = 'auto'; tint.appendChild(hv); }
    if (hv.dataset.src !== src) { hv.src = src; hv.dataset.src = src; }
    const d = hv.duration || 1e9, tt = Math.max(0, out - ov.a);
    if (tt >= d - 0.06) { if (!hv.paused) hv.pause(); if (Math.abs(hv.currentTime - (d - 0.04)) > 0.03) hv.currentTime = d - 0.04; }
    else syncAlpha(hv, v, tt);
  } else if (hv) hv.remove();
  tint.style.opacity = (k * (ov.strength ?? 0.5)).toFixed(3);
  if (t2) t2.style.opacity = (k * Math.min(1, (ov.person ?? (ov.image ? 0 : 0.25)) * 1.6)).toFixed(3);   // rubor (render: colorchannelmixer)
  hc.style.transform = v.style.transform;
}
// NÚMERO GIGANTE ATRÁS DELE (app/bignum.py, referência que ele mandou): a imagem do número entre o vídeo e o recorte
// dele, entrando da esquerda desacelerando e saindo pela direita acelerando, com desfoque de movimento HORIZONTAL em
// 3 fases (filtro SVG) — a MESMA conta do render (bignum.py: SLIDE_*, OUT_*, BLUR_*)
const BN = { D: 0.38, DX: 0.55, IN: 0.12, OUT: 0.30, DXO: 0.60, DY: 0.34, DYO: 0.38, BIN: [17, 10, 3.5], BOUT: [5, 14, 24] };
function bnPhases(o, end) {
  const ph = [0, 1, 2].map(k => [o.a + BN.D * k / 3, o.a + BN.D * (k + 1) / 3, BN.BIN[k]]);
  if (!o.cut_end) { const e = end - BN.OUT; [0, 1, 2].forEach(k => ph.push([e + BN.OUT * k / 3, e + BN.OUT * (k + 1) / 3, BN.BOUT[k]])); }
  return ph;
}
function bnBlurDefs() {
  let svg = document.getElementById('bn-blur-defs');
  if (svg) return svg;
  svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'bn-blur-defs'; svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.innerHTML = [0, 1, 2].map(k => `<filter id="bnhb${k}" x="-25%" width="150%" y="-25%" height="150%"><feGaussianBlur stdDeviation="0 0"/></filter>`).join('');
  document.body.appendChild(svg);
  return svg;
}
function bignumTick(out, t, v) {
  const layer = $('#bignum-layer'), cut = $('#bignum-cut');
  if (!layer || !cut) return;
  const end = o => o.cut_end ? o.b : Math.max(o.a + BN.D + BN.OUT, o.b);
  const act = state.c.overlays.filter(o => o.type === 'behind' && o.big && o.file && out >= o.a && out < end(o));
  const html = act.map(o => `<img data-id="${esc(o.id)}" src="${assetUrl(o.file)}" alt="">`).join('');
  if (layer._h !== html) { layer.innerHTML = html; layer._h = html; }
  const defs = bnBlurDefs(), k1080 = layer.clientWidth / 1080;
  act.forEach((o, k) => {
    const el = layer.querySelector(`img[data-id="${o.id}"]`);
    if (!el) return;
    const b = end(o), e = b - BN.OUT;
    const p = Math.min(1, Math.max(0, (out - o.a) / BN.D));
    const q = o.cut_end ? 0 : Math.min(1, Math.max(0, (out - e) / BN.OUT));
    const up = o.enter === 'up';                 // de baixo para cima (V015 02/11), igual ao render
    const x = up ? (p < 1 ? BN.DY * Math.pow(1 - p, 2) : -BN.DYO * q * q) : (p < 1 ? -BN.DX * Math.pow(1 - p, 2) : BN.DXO * q * q);
    el.style.transform = up ? `translateY(${(x * 100).toFixed(2)}%)` : `translateX(${(x * 100).toFixed(2)}%)`;
    el.style.opacity = Math.max(0, Math.min(1, (out - o.a) / BN.IN) * (1 - q)).toFixed(3);
    const ph = bnPhases(o, b).find(([t0, t1]) => out >= t0 && out <= t1);
    const fe = defs.querySelector(`#bnhb${k % 3} feGaussianBlur`);
    if (ph && fe) {
      fe.setAttribute('stdDeviation', o.enter === 'up' ? `0 ${(ph[2] * k1080).toFixed(2)}` : `${(ph[2] * k1080).toFixed(2)} 0`);
      el.style.filter = `url(#bnhb${k % 3})`;
    } else el.style.filter = '';
  });
  // o recorte dele por cima do número (o mesmo da exportação), tocando junto e com o mesmo zoom do vídeo
  const url = state.p.cutout ? mediaUrl(state.p.cutout) : null;
  const soon = url && state.c.overlays.some(o => o.type === 'behind' && o.big && out >= o.a - 1.5 && out < end(o));
  if (soon) {
    if (cut.dataset.src !== url) { cut.src = url; cut.dataset.src = url; }
    syncAlpha(cut, v, t);
    cut.style.transform = v.style.transform;
  } else if (!cut.paused) cut.pause();
  cut.classList.toggle('hidden', !(act.length && url));
}
function watchFrames(v) {
  if (!v.requestVideoFrameCallback || v._rvfc) return;
  v._rvfc = true;
  vframe.on = true;
  const cb = (now, meta) => {
    if (state.c && !v.paused) applyZoom(v, meta.mediaTime);
    v.requestVideoFrameCallback(cb);
  };
  v.requestVideoFrameCallback(cb);
}

function tick(force = false) {
  if (!state.c || $('#editor').classList.contains('hidden')) return;
  const v = $('#video');
  const segs = state.c.segments;
  let t = v.currentTime;
  let k = segIndexAt(t);
  const seeAll = state.showCuts;
  if (seeAll) {
    if (!v.paused && t >= state.p.source.duration - 0.05) v.pause();
  } else if (!v.paused && k < 0) {
    const next = segs.find(s => s.start > t);
    if (next) { v.currentTime = next.start; t = next.start; k = segs.indexOf(next); } else v.pause();
  } else if (!v.paused && k >= 0 && segs[k].end - t < 0.004) {
    const n = segs[k + 1];
    if (!n) v.pause();
    else if (Math.abs(n.start - segs[k].end) > 0.01) { v.currentTime = n.start; t = n.start; k++; }
  } else if (!v.paused && k >= 0 && segs[k].end - t < 0.08 && !state.cutTimer) {
    // pulo do corte NA HORA CERTA (11/11: "cortes sutis no final da minha fala" — o laço do navegador pulava 10–30 ms
    // antes do fim do trecho e raspava a última sílaba quando o corte cai colado na palavra seguinte)
    const seg = segs[k], rem = seg.end - t;
    state.cutTimer = setTimeout(() => {
      state.cutTimer = null;
      const vv = $('#video'), ss = state.c?.segments || [];
      const kk = ss.indexOf(seg), n = ss[kk + 1];
      if (vv.paused || kk < 0 || Math.abs(vv.currentTime - seg.end) > 0.1) return;   // ele mexeu (pausa, busca)
      if (!n) { vv.pause(); return; }
      if (Math.abs(n.start - seg.end) > 0.01) { vv.currentTime = n.start; tick(true); }
    }, Math.max(0, (rem - 0.004) / (v.playbackRate || 1) * 1000));
  }
  const out = toOutput(t);
  const sp = +state.c.settings.speed || 1;
  syncMusic(out, !v.paused && !seeAll);
  if (Math.abs(v.playbackRate - sp) > 0.001) { v.playbackRate = sp; v.preservesPitch = true; }
  const inCut = seeAll && k < 0;
  $('#frame').classList.toggle('in-cut', inCut);
  $('#t-cur').textContent = seeAll ? `${fmt(t)} no original` : fmt(out / sp);
  $('#t-tot').textContent = fmt(state.c.duration / sp);
  $('#play').textContent = v.paused ? '▶' : '❚❚';
  if (document.fullscreenElement) {
    const fs = $('#fs-seek');
    fs.max = seeAll ? state.p.source.duration : state.c.duration;
    if (!tl.fsDrag) fs.value = seeAll ? t : out;
    $('#fs-play').textContent = v.paused ? '▶' : '❚❚';
    $('#fs-time').textContent = `${$('#t-cur').textContent} / ${$('#t-tot').textContent}`;
  }
  $('#frame').classList.toggle('paused', v.paused);
  // enquadramento do trecho × zoom suave contínuo (mesma conta do render). Tocando, quem aplica o zoom é o
  // aviso de quadro do navegador (cada quadro exibido recebe o zoom do SEU instante); o relógio do vídeo avança
  // aos pulinhos e fazia o zoom "tremer", parecendo câmera na mão.
  if (v.paused || !vframe.on) applyZoom(v, t);
  const gs = state.c.overlays.find(o => o.type === 'greenscreen' && out >= o.a && out < o.b);
  const gl = $('#gs-layer'), wrap = $('#vid-wrap'), cut = $('#cut-video');
  // o recorte começa a tocar ESCONDIDO 1,5 s antes do trecho: quando aparece, já está rodando (sem travar)
  const soon = state.p.cutout && state.c.overlays.find(o => (o.type === 'greenscreen' || (o.type === 'media' && o.layout === 'topo')) && out >= o.a - 1.5 && out < o.b);
  if (soon) {
    const url = mediaUrl(state.p.cutout);
    if (cut.dataset.src !== url) { cut.src = url; cut.dataset.src = url; cut.preload = 'auto'; }
    if (v.paused) {
      if (!cut.paused) cut.pause();
      if (!cut._starting && Math.abs(cut.currentTime - t) > 0.04) cut.currentTime = t;
    } else if (cut.paused) {
      // dá a partida UMA vez e deixa arrancar (reposicionar a cada quadro era o "primeiro segundo travado")
      if (!cut._starting) {
        cut._starting = true;
        cut.playbackRate = v.playbackRate;
        cut.currentTime = t + 0.05;
        cut.play().catch(() => {}).finally(() => { cut._starting = false; });
        setTimeout(() => { cut._starting = false; }, 800);     // não arrancou? tenta de novo
      }
    } else {
      const diff = cut.currentTime - t;                       // + = recorte adiantado
      if (Math.abs(diff) > 0.15) { cut.currentTime = t + 0.02; cut.playbackRate = v.playbackRate; }
      else cut.playbackRate = v.playbackRate * (1 - Math.max(-0.12, Math.min(0.12, diff * 2.5)));
    }
  } else if (!cut.paused) cut.pause();
  heatTick(out, t, v);
  bignumTick(out, t, v);
  if (gs) {
    const img = $('#gs-img'), url = assetUrl(gs.file);
    if (img.dataset.src !== url) { img.src = url; img.dataset.src = url; }
    gl.classList.remove('hidden');
    // print comprido rola devagar durante a leitura (como no render)
    const fr = $('#frame'), fh = img.naturalHeight * fr.clientWidth / Math.max(1, img.naturalWidth);
    const room = fr.clientHeight;
    const pr = Math.max(0, Math.min(1, (out - gs.a - 0.6) / Math.max(0.1, gs.b - gs.a - 1.2)));
    img.style.transform = fh > room ? `translateY(${-(fh - room) * pr}px)` : '';
    const S = gs.size || 0.52, right = gs.corner === 'br';
    if (state.p.cutout) {                       // recorte pronto: você recortado, igual à exportação
      cut.classList.remove('hidden');
      cut.style.height = (S * 100) + '%';
      cut.style.left = right ? 'auto' : '-4%'; cut.style.right = right ? '-4%' : 'auto';
      cut.style.bottom = '-2.5%';
      wrap.style.opacity = 0; wrap.style.transform = ''; wrap.classList.remove('gs-on');
    } else {                                    // ainda sem recorte: quadradinho no canto
      cut.classList.add('hidden');
      wrap.style.opacity = '';
      wrap.style.transformOrigin = right ? '100% 100%' : '0% 100%';
      wrap.style.transform = `translateX(${right ? -3 : 3}%) scale(${S})`;
      wrap.classList.add('gs-on');
    }
  } else if (!gl.classList.contains('hidden')) {
    gl.classList.add('hidden'); cut.classList.add('hidden');
    wrap.style.transform = ''; wrap.style.opacity = ''; wrap.classList.remove('gs-on');
  }

  // TELA DIVIDIDA (topo): você desce 20% e o seu recorte passa por cima da borda de baixo do ativo (igual ao render)
  const tp = !gs && state.c.overlays.find(o => o.type === 'media' && (o.layout === 'topo' || o.layout === 'meio' || (o.layout === 'tv' && o.room_t != null)) && out >= o.a && out < o.b);
  if (tp) {
    wrap.dataset.topo = '1';
    if (tp.layout === 'meio' || tp.layout === 'tv') {   // 50/50 (e a TV na sala): você na parte de baixo
      wrap.style.transformOrigin = '50% 0';
      const mh = tp.ht ?? (tp.layout === 'tv' ? 0.5 : 0.42);   // faixa de cima (o ativo preenche; desfoque só na divisa)
      if (tp.layout === 'tv') tvSalaTick(tp, out);
      // SAI POR CIMA (render: exit_up): nos últimos 0,35 s ele já está inteiro e a faixa sobe até sumir
      const EX = 0.35, ex = tp.exit === 'up' && tp.b - tp.a > EX + 0.3 ? Math.max(0, Math.min(1, (out - (tp.b - EX)) / EX)) : 0;
      wrap.style.transform = ex > 0 ? '' : `translateY(${(tp.yo ?? (mh + 0.015 - HEAD_TOP * MEIO_S)) * 100}%) scale(${MEIO_S})`;
      const mbox = state.ovEls[tp.id]?.querySelector('.topo-box'), mseam = state.ovEls[tp.id]?.querySelector('.topo-seam');
      if (mbox) { mbox.style.height = (mh * 100) + '%'; mbox.style.transform = ex > 0 ? `translateY(${-ex * 100}%)` : ''; }
      if (mseam) { mseam.style.top = ((mh - 0.03) * 100) + '%'; mseam.style.opacity = ex > 0 ? '0' : ''; }
      if (cut.parentElement !== gl) gl.appendChild(cut);
      cut.classList.remove('topo-cut'); cut.classList.add('hidden');
    } else {
      wrap.style.transformOrigin = '';
      const ht = tp.ht ?? TOPO_H, dy = tp.dy ?? TOPO_DY;
      wrap.style.transform = `translateY(${dy * 100}%)`;
      cut.style.top = (dy * 100) + '%';
      cut.style.clipPath = `inset(0 0 ${Math.max(0, 1 - (ht - dy)) * 100}% 0)`;
      const box = state.ovEls[tp.id]?.querySelector('.topo-box'), seam = state.ovEls[tp.id]?.querySelector('.topo-seam');
      if (box) box.style.height = (ht * 100) + '%';
      if (seam) seam.style.top = ((ht - 0.03) * 100) + '%';
      const host = state.ovEls[tp.id];
      if (state.p.cutout && host && cut.parentElement !== host) host.appendChild(cut);
      if (state.p.cutout) { cut.classList.add('topo-cut'); cut.classList.remove('hidden'); }
    }
  } else if (wrap.dataset.topo) {
    delete wrap.dataset.topo;
    if (!gs) { wrap.style.transform = ''; wrap.style.transformOrigin = ''; }
    if (cut.parentElement !== gl) gl.appendChild(cut);
    cut.classList.remove('topo-cut'); cut.style.top = ''; cut.style.clipPath = '';
    if (!gs) cut.classList.add('hidden');
  }
  obsTick(out);
  const active = state.c.overlays.filter(o => out >= o.a && out < o.b);
  $('#frame').classList.toggle('persp', active.some(o => o.type === 'perspective'));
  // transições pontuais — mesmos passos (1 por quadro) do render
  const trs = state.c.overlays.filter(o => (o.type === 'transition' || o.type === 'flash') && out >= o.a - 4 / 30 && out < o.a + 5 / 30);
  const lk = trs.find(o => o.type === 'transition' && (o.style || 'leak') === 'leak');
  const LEAK = [[0.18, 0], [0.45, 0], [0.75, 0.2], [0.95, 0.6], [1, 1], [1, 1], [0.7, 0.55], [0.4, 0.22], [0.15, 0.05]];
  const st = lk ? LEAK[Math.min(8, Math.floor((out - lk.a + 4 / 30) * 30))] : [0, 0];
  $('#leak-layer').style.opacity = st[0];
  $('#leak-layer').style.setProperty('--wh', st[1]);
  const DIP = [0.25, 0.55, 0.85, 1, 0.8, 0.45, 0.15], BLUR = [4, 10, 18, 22, 16, 8, 3];
  const step = o => { const k = Math.floor((out - o.a + 3 / 30) * 30); return k >= 0 && k < 7 ? k : -1; };
  const dip = trs.find(o => (o.type === 'flash' || ['branco', 'escuro'].includes(o.style)) && step(o) >= 0);
  const fl = $('#flash-layer');
  fl.style.background = dip && dip.style === 'escuro' ? '#150C06' : '#F5EFE6';
  fl.style.opacity = dip ? DIP[step(dip)] : 0;
  const bl = trs.find(o => o.style === 'desfoque' && step(o) >= 0);
  fl.style.backdropFilter = bl ? `blur(${BLUR[step(bl)] / 2}px)` : '';
  if (bl && !dip) { fl.style.background = 'transparent'; fl.style.opacity = 1; }
  if (!v.paused && out > state.lastOut && out - state.lastOut < 0.5) {
    for (const o of state.c.overlays) {
      if (o.type !== 'sfx') continue;
      const m = state.status.sfx.find(x => x.name === o.sfx) || {};
      const at = o.a - (m.lead || 0);   // adiantado: o pico cai no momento marcado
      if (at > state.lastOut && at <= out) playSfx(o.sfx, (state.c.settings.sfx_volume ?? 0.9) * (o.volume ?? 1) * Math.pow(10, (m.gain ?? -6) / 20) * 1.6, v.playbackRate || 1);
    }
  }
  state.lastOut = out;

  const pb = $('#progress-layer div'); if (pb) pb.style.width = (100 * out / (state.c.duration || 1)).toFixed(2) + '%';
  if (inCut) { renderCutCaption(t); highlightWord(t); drawPlayhead(t, force); return; }
  renderCaption(out, active);
  renderOverlayPreview(out, v.paused, active);
  renderMotionPreview(out, active);
  highlightWord(t);
  drawPlayhead(t, force);
}

// palavra da legenda: nome próprio/corrigido com maiúscula mantém a caixa; destaque = CAIXA ALTA na cor de destaque
function capWord(w, mode) {
  if (w.hl) return `<b class="hl">${esc(w.w.toUpperCase())}</b>`;
  return esc(w.kc ? w.w : applyCase(w.w, mode));
}
function applyCase(text, mode) {
  if (mode === 'upper') return text.toUpperCase();
  if (mode === 'lower') return text.split(' ').map(w => (w.length >= 2 && w === w.toUpperCase() && /[A-ZÀ-Ý]{2}/.test(w)) ? w : w.toLowerCase()).join(' ');
  return text;
}

function renderCaption(out, active) {
  const s = state.c.settings, layer = $('#cap-layer');
  if (state.editingCap) return;   // não redesenha enquanto você digita
  const kase = s.caption_case || 'lower';
  const [FW] = state.c.frame || [1080, 1920];
  const k = $('#frame').clientWidth / FW;    // escala: pixels do vídeo final -> prévia
  let html = '';
  const em = active.find(o => o.type === 'emphasis' && o.layout);
  if (em) {
    const L = em.layout;
    const toks = L.lines.flatMap(l => l.words);
    const total = L.lines.reduce((h, l) => h + l.size * 0.98, 0);
    const right = L.align === 'right';
    const pos = right ? `right:${(FW - L.x) * k}px;text-align:right` : L.align === 'left' ? `left:${L.x * k}px;text-align:left`
      : `left:${L.x * k}px;transform:translateX(-50%);text-align:center`;
    // entrada da linha (desfoque → nítido; na frase especial também de cima/de lado): o atraso negativo
    // mantém a animação contínua mesmo quando o HTML é refeito a cada palavra revelada
    const enterCss = l => {
      const t0 = Math.max(em.a, l.words[0].a), dt = out - t0;
      if (dt < 0 || dt > 0.3) return '';
      return `animation:em-${l.enter || 'blur'} .24s ease-out both;animation-delay:${(-dt).toFixed(3)}s;`;
    };
    const lines = L.lines.map(l => {
      const words = l.words.map(t => `<span class="t${out + 0.001 < Math.max(em.a, t.a) ? ' hide' : ''}" data-i="${t.i}">${capWord(t, kase)}</span>`).join(' ');
      let st = `font-size:${l.size * k}px;letter-spacing:${-l.size * 0.045 * k}px;${enterCss(l)}`;
      if (L.per_line) {
        const x = l.align === 'left' ? `left:${l.x * k}px` : l.align === 'right' ? `right:${(FW - l.x) * k}px` : `left:${l.x * k}px;translate:-50% 0`;
        st += `position:absolute;top:${l.top * k}px;${x};white-space:nowrap;`;
      }
      return `<span class="ln${l.gold ? ' gold' : ''}" style="${st}">${words}</span>`;
    }).join('');
    const i0 = toks[0].i, i1 = toks.at(-1).i;
    const pn = L.panel ? `<div class="emph-panel" style="left:${L.panel[0] * k}px;top:${L.panel[1] * k}px;width:${(L.panel[2] - L.panel[0]) * k}px;height:${(L.panel[3] - L.panel[1]) * k}px"></div>` : '';
    html = pn + (L.per_line
      ? `<div class="emph special" data-i0="${i0}" data-i1="${i1}" title="Frase especial — na exportação a palavra grande fica ATRÁS da cabeça" style="inset:0;--gold:${s.accent || '#C29A5B'}">${lines}</div>`
      : `<div class="emph" data-i0="${i0}" data-i1="${i1}" title="Clique para corrigir o texto" style="top:${(L.y - total / 2) * k}px;${pos};--gold:${s.accent || '#C29A5B'}">${lines}</div>`);
  } else if (s.captions !== 'none') {
    const c = state.c.captions.find(c => out >= c.a && out < c.b);
    if (c) {
      const i0 = c.words[0].i, i1 = c.words.at(-1).i;
      const cls = 'cap ' + (s.captions === 'clean' ? 'clean' + (s.caption_box || c.box ? ' boxed' : '') + (c.strong ? ' strong' : '') : s.captions === 'classic' ? 'classic' : '');
      const ws = c.words.map((w, j) => {
        const next = c.words[j + 1];
        const on = s.captions === 'pop' && out >= w.a && out < (next ? next.a : c.b);
        let t = capWord(w, kase);
        if (s.captions === 'clean' && j === c.words.length - 1) t = t.replace(/[,;:]$/, '');
        return `<span data-i="${w.i}"${on ? ' class="hi"' : ''}>${t}</span>`;
      });
      const txt = ws.join(' ');
      const ys = c.y && s.captions === 'clean' ? ` style="top:${c.y * 100}%"` : '';
      html = `<div class="${cls}" data-i0="${i0}" data-i1="${i1}"${ys} title="Clique para corrigir o texto">${txt}</div>`;
    }
  }
  layer.classList.toggle('clean', !!em || s.captions === 'clean');
  if (layer._h !== html) { layer.innerHTML = html; layer._h = html; }
  const up = s.uppercase ? 'text-transform:uppercase' : '';
  const th = active.filter(o => o.type === 'text').map(t =>
    `<div class="${t.style === 'keyword' ? 'kw' : t.style === 'lower' ? 'lower' : 'ttl'}" style="${up}">${esc(t.text)}</div>`).join('');
  const tl = $('#title-layer');
  if (tl._h !== th) { tl.innerHTML = th; tl._h = th; }
  const bh = active.filter(o => o.type === 'behind' && !o.big).map(o => `<div>${esc(o.text)}</div>`).join('');
  const bl = $('#behind-layer');
  if (bl._h !== bh) { bl.innerHTML = bh; bl._h = bh; }
}

function renderOverlayPreview(out, paused, active) {
  const layer = $('#ov-layer');
  const on = new Set();
  const sp = $('#video').playbackRate || 1;
  // B-rolls que vão aparecer em até 1,5 s já ficam CARREGADOS e posicionados (escondidos): na troca não aparece
  // nada "no meio" (nem a sua cara entre um vídeo e outro)
  const soon = state.c.overlays.filter(o => o.type === 'media' && o.file && !(o.layout === 'card3d' && !isVideo(o.file))
    && out >= o.a - 1.5 && out < o.b);
  for (const o of soon) {
    const visible = out >= o.a && out < o.b;
    if (visible) on.add(o.id);
    let el = state.ovEls[o.id];
    const key = o.file + '|' + o.layout + '|' + (o.file2 || '') + '|' + (o.fx ?? '') + '|' + (o.fx2 ?? '');
    if (!el || el._key !== key) {
      el?.remove();
      const vid = isVideo(o.file);
      const src = assetUrl(o.file);
      // `fx` = de que lado o recorte horizontal fica (0 esquerda, 0.5 centro, 1 direita) — igual ao render
      const op = (k) => o[k] != null ? ` style="object-position:${o[k] * 100}% 50%"` : '';
      const tag = vid ? `<video src="${src}" muted loop playsinline preload="auto"${op('fx')}></video>` : `<img src="${src}"${op('fx')}>`;
      el = document.createElement('div');
      if (o.layout === 'viral') {                  // modelo viral: fundo ônix + quadro arredondado no centro
        el.className = 'viral-prev';
        const ar = o.ar ? Math.min(1.8, Math.max(0.75, o.ar)) : 1;      // proporção do ativo (como no render)
        const [FW, FH] = state.c.frame || [1080, 1920];
        if (FH > FW) {   // mesma conta do render (timeline.viral_geom): acima da zona das bolinhas do Reels
          let cw = FW * 0.88, ch = cw / ar;
          const hmax = FH * (0.68 - 0.10);
          if (ch > hmax) { ch = hmax; cw = hmax * ar; }
          const top = Math.max(FH * 0.10, Math.min(FH * 0.47 - ch / 2, FH * 0.68 - ch));
          el.innerHTML = `<div class="viral-box" style="aspect-ratio:${ar};left:${(1 - cw / FW) * 50}%;width:${cw / FW * 100}%;top:${top / FH * 100}%">${tag}</div>`;
        } else {
          el.innerHTML = `<div class="viral-box" style="aspect-ratio:${ar};top:calc(47% - ${44 / ar}cqw)">${tag}</div>`;
        }
      } else if (o.layout === 'duo' && o.file2) {   // dois ativos: um em cima, outro embaixo (igual ao render)
        const vid2 = isVideo(o.file2), src2 = assetUrl(o.file2);
        const tag2 = vid2 ? `<video src="${src2}" muted loop playsinline preload="auto" data-cs="${o.clip_start2 || 0}"${op('fx2')}></video>` : `<img src="${src2}"${op('fx2')}>`;
        el.className = 'duo-prev';
        el.innerHTML = `<div class="duo-a">${tag}</div><div class="duo-b">${tag2}</div><div class="topo-seam duo-seam"></div>`;
      } else if (o.layout === 'tv' && o.room_t != null) {   // TV numa sala de verdade (igual ao render)
        el.className = 'topo-prev meio tvsala';
        // a sala com a tela TRANSPARENTE (tv_sala_alpha.webm, mesma chave do render) fica POR CIMA do comercial
        el.innerHTML = `<div class="topo-box">` + tag.replace(/<(video|img)/, '<$1 class="tv-com"') +
          `<video class="tv-room" src="${assetUrl(TV_SALA.alpha)}" muted playsinline preload="auto" data-cs="${o.room_t}"></video></div><div class="topo-seam"></div>`;
      } else if (o.layout === 'tv') {              // TV de verdade: moldura + vídeo inteiro na tela (igual ao render)
        el.className = 'tv-prev';
        el.innerHTML = `<div class="tv-set"><div class="tv-screen">${tag}</div><img class="tv-frame" src="img/tv.png"></div>`;
      } else if (o.layout === 'topo' || o.layout === 'meio') {   // tela dividida 1 (topo) e 2 (meio, 50/50)
        el.className = 'topo-prev ' + o.layout;
        // o ativo PREENCHE a faixa (sem cópia desfocada em cima/embaixo — reprovado), recortado do lado `fx`
        el.innerHTML = `<div class="topo-box">${tag.replace(/<(video|img)/, '<$1 class="tb-fill"')}</div><div class="topo-seam"></div>`;
      } else if (o.layout === 'card' || o.layout === 'card3d') {
        el.className = 'card';
        el.innerHTML = `<div class="bgimg" style="background-image:url('${vid ? '' : src}')"></div>` + tag.replace(/<(video|img)/, '<$1 class="fg"');
      } else {
        el.innerHTML = tag.replace(/<(video|img)/, `<$1 class="ov${o.layout === 'pip' ? ' pip' : ''}"`);
        el.style.cssText = 'position:absolute;inset:0';
      }
      el._key = key;
      layer.appendChild(el);
      // a imagem é DECODIFICADA já agora, escondida (V020 16/11: a foto grande só era decodificada ao aparecer e a luz da
      // transição ficava branca mais tempo — 'o flash leva mais tempo que o normal')
      el.querySelectorAll('img').forEach(im => im.decode?.().catch(() => {}));
      state.ovEls[o.id] = el;
    }
    el.style.display = visible ? '' : 'none';
    // foto nunca parada: zoom in lento (6% ao longo da janela — igual ao render)
    if (!vid0(o)) for (const im of el.querySelectorAll('img:not(.tv-frame)')) {
      const pr = Math.min(1, Math.max(0, (out - o.a) / Math.max(0.3, o.b - o.a)));
      const kb = o.kb != null ? +o.kb : 0.06;                      // `kb`: quanto aproxima (negativo = afasta) — igual ao render
      im.style.transform = `scale(${(kb >= 0 ? 1 + kb * pr : 1 - kb - (-kb) * pr).toFixed(4)})`;
    }
    for (const vEl of el.querySelectorAll('video')) {
      const cs = vEl.dataset.cs != null ? +vEl.dataset.cs : (o.clip_start || 0);
      // o plano escolhido acaba antes da janela (`shot_end`): toca mais devagar (até 0,55×) e segura o último
      // quadro — nunca invade a cena seguinte do comercial (igual ao render)
      let shot = vEl.dataset.cs == null && o.shot_end ? o.shot_end - cs : 0;
      const dur = o.b - o.a;
      if (shot > 0.3 && shot / (dur + 0.25) < 0.6) shot = 0;    // curto demais: segue o vídeo (nunca rebobina — V015)
      const rate = shot > 0.3 && shot < dur + 0.25 ? Math.max(0.6, shot / (dur + 0.25)) : 1;
      let want = Math.max(0, out - o.a) * rate + cs;
      // plano curto: vai e volta (bumerangue) como no render — nunca congela
      const L = shot - 0.06, pp = (want - cs);
      const held = rate < 1 && pp >= L;
      if (held) { const k = Math.floor(pp / L), r = pp - k * L; want = cs + (k % 2 ? L - r : r); }
      vEl.playbackRate = sp * rate;                // acompanha a velocidade do vídeo (1,2x…)
      const w = vEl.duration ? want % vEl.duration : want;
      if (!visible || paused || held) {
        if (!vEl.paused) vEl.pause();
        if (Math.abs(vEl.currentTime - w) > 0.05) vEl.currentTime = w;
      } else {
        if (vEl.paused) vEl.play().catch(() => {});
        if (Math.abs(vEl.currentTime - w) > 0.35) vEl.currentTime = w;
      }
    }
  }
  const keep = new Set(soon.map(o => o.id));
  for (const [id, el] of Object.entries(state.ovEls)) {
    if (!keep.has(id)) { el.style.display = 'none'; el.querySelector('video')?.pause(); }
  }
}

// TV na sala: a janela acompanha a TV (a câmera da sala passeia) e o comercial fica exatamente sobre a tela verde
const vid0 = (o) => isVideo(o.file);

function tvSalaTick(o, out) {
  const box = state.ovEls[o.id]?.querySelector('.topo-box');
  if (!box || !box.offsetWidth) return;
  const k = box.offsetWidth / TV_SALA.cw, T = Math.min(TV_SALA.dur, (o.room_t || 0) + Math.max(0, out - o.a));
  const room = box.querySelector('.tv-room'), com = box.querySelector('.tv-com');
  if (room) Object.assign(room.style, { width: 1280 * k + 'px', height: 720 * k + 'px',
    left: -(TV_SALA.x0 + TV_SALA.vx * T) * k + 'px', top: -TV_SALA.y0 * k + 'px' });
  const m = TV_SALA.margin;                            // o comercial passa da tela por trás da moldura (render.TV_MARGIN)
  if (com) Object.assign(com.style, { left: (TV_SALA.sx - m) * k + 'px', top: (TV_SALA.sy - m) * k + 'px',
    width: (TV_SALA.sw + 2 * m) * k + 'px', height: (TV_SALA.sh + 2 * m) * k + 'px', filter: 'brightness(1.02) saturate(1.05)' });
}

function motionSrc(o) {
  const vertical = aspect() < 1;
  const params = { ...(o.params || {}), dur: +(o.b - o.a).toFixed(2), vertical };
  let tpl = o.template;
  if (o.type === 'media') { tpl = 'card3d'; params.src = assetUrl(o.file); }
  if (tpl === 'card3d' && o.type === 'motion' && o.file) params.src = assetUrl(o.file);
  if (['carrossel3d', 'prints_soma', 'hook_cards', 'slogan', 'polaroid', 'produto_oferta', 'por_tras', 'alcance', 'guerra_peste', 'niveis', 'anuncio', 'perfis', 'apps_pop', 'pontinho', 'celular', 'tempo'].includes(tpl)) params.files = (params.files || []).map(assetUrl);
  return `/motion/${tpl}.html?v=${state.motionV || 0}#${encodeURIComponent(JSON.stringify(params))}`;
}
function renderMotionPreview(out, active) {
  const layer = $('#motion-layer');
  const on = new Set();
  for (const o of active) {
    const isMotion = o.type === 'motion' || (o.type === 'media' && o.layout === 'card3d' && o.file && !isVideo(o.file));
    if (!isMotion) continue;
    on.add(o.id);
    const src = motionSrc(o);
    let el = state.motionEls[o.id];
    if (!el || el._src !== src) {
      el?.remove();
      el = document.createElement('iframe');
      el.src = src; el._src = src;
      layer.appendChild(el);
      state.motionEls[o.id] = el;
    }
    el.style.display = '';
    try { el.contentWindow.__seek && el.contentWindow.__seek(out - o.a); } catch {}
  }
  for (const [id, el] of Object.entries(state.motionEls)) if (!on.has(id)) el.style.display = 'none';
}

function highlightWord(t) {
  const words = state.p.words;
  let i = -1, lo = 0, hi = words.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (words[m].end < t) lo = m + 1; else if (words[m].start > t) hi = m - 1; else { i = m; break; }
  }
  if (i === state.curWord) return;
  $('#transcript .w.cur')?.classList.remove('cur');
  state.curWord = i;
  if (i < 0) return;
  const el = $(`#transcript [data-i="${i}"]`);
  if (!el) return;
  el.classList.add('cur');
  if (!$('#video').paused) {
    const box = $('#transcript'), r = el.getBoundingClientRect(), br = box.getBoundingClientRect();
    if (r.top < br.top + 30 || r.bottom > br.bottom - 60) box.scrollTop += r.top - br.top - br.height / 3;
  }
}

function renderCutCaption(t) {
  // no modo "ver cortes": mostra, riscado, o que foi falado no trecho cortado
  const words = state.p.words;
  const i = words.findIndex(w => w.w && t >= w.start - 0.05 && t <= w.end + 0.15);
  const layer = $('#cap-layer');
  let html = '';
  if (i >= 0) {
    const a = Math.max(0, i - 1), txt = words.slice(a, a + 3).map(w => w.w).filter(Boolean).join(' ');
    html = `<div class="cap clean cutcap">${esc(txt)}</div>`;
  }
  layer.classList.add('clean');
  if (layer._h !== html) { layer.innerHTML = html; layer._h = html; }
  for (const id of ['#title-layer', '#behind-layer']) { $(id).innerHTML = ''; $(id)._h = ''; }
  $('#motion-layer').querySelectorAll('iframe').forEach(f => f.style.display = 'none');
  $('#ov-layer').querySelectorAll(':scope > div').forEach(d => d.style.display = 'none');
}

function toggleShowCuts() {
  state.showCuts = !state.showCuts;
  $('#show-cuts').classList.toggle('on', state.showCuts);
  $('#show-cuts').textContent = state.showCuts ? '👁 Vendo cortes' : '👁 Ver cortes';
  toast(state.showCuts ? 'Vendo o vídeo original: o que foi tirado aparece em vermelho. R restaura o trecho sob a agulha.' : 'Visão de edição: os pedaços encostados, como no vídeo final');
  tl.v0 = 0; tl.zoom = 1; $('#tl-zoom').value = 1;     // o eixo muda (original × final)
  drawTimeline();
  tick(true);
}

// anda `sec` segundos do VÍDEO FINAL (pula os cortes; na visão "ver cortes", anda no original)
function nudge(sec) {
  const v = $('#video');
  if (state.showCuts) { v.currentTime = Math.max(0, Math.min(state.p.source.duration - 0.05, v.currentTime + sec)); return tick(true); }
  const sp = +state.c.settings.speed || 1;
  const out = Math.max(0, Math.min(state.c.duration - 0.05, toOutput(v.currentTime) + sec * sp));
  v.currentTime = outToSrc(out);
  tick(true);
}

function togglePlay() {
  const v = $('#video');
  if (v.paused && state.showCuts) {
    if (v.currentTime >= state.p.source.duration - 0.05) v.currentTime = 0;
    return v.play();
  }
  if (v.paused) {
    const segs = state.c.segments, last = segs.at(-1);
    if (!last) return;
    if (v.currentTime >= last.end - 0.05) v.currentTime = segs[0].start;
    v.play();
  } else v.pause();
}

// ------------------------------------------------------------------ timeline (editor por tempo)
const tl = { zoom: 1, v0: 0, sel: null, markIn: null, drag: null, seg: null, trim: null };
let tlBase = null;
// ---------------------------------------------------------------- timeline estilo CapCut
// Visão de EDIÇÃO (padrão): eixo = tempo do VÍDEO FINAL; os pedaços ficam encostados (excluir um faz o resto
// andar para a esquerda). "Ver cortes" (V): eixo = vídeo original, com o que foi tirado em vermelho.
const editView = () => !state.showCuts;
const musicEnd = () => Math.max(0, ...(state.p?.music || []).map(c => c.start + c.dur));
// na edição, sobra um espaço depois do fim do vídeo (como no CapCut) para a música poder passar do fim
const tlDur = () => editView() ? Math.max(0.1, state.c.duration, musicEnd()) + Math.max(3, state.c.duration * 0.18)
  : state.p.source.duration;
const S2V = t => editView() ? toOutput(t) : t;            // tempo do original -> eixo da timeline
const V2S = tv => editView() ? outToSrc(tv) : tv;         // eixo da timeline -> tempo do original
const segV = s => { const a = S2V(s.start); return [a, editView() ? a + (s.end - s.start) : s.end]; };

function tlView() {
  const dur = tlDur();
  const span = dur / tl.zoom;
  tl.v0 = Math.max(0, Math.min(dur - span, tl.v0));
  return { dur, span, v0: tl.v0, v1: tl.v0 + span };
}
const tlX = (t, W) => { const v = tlView(); return (t - v.v0) / v.span * W; };
const tlT = (x, W) => { const v = tlView(); return v.v0 + x / W * v.span; };

// ---------------------------------------------------------------- OBSERVAÇÕES na edição (como os comentários do roteiro)
// ✎ Observação (ou O): arrasta um retângulo sobre a cena, escreve o problema. Fica no instante do vídeo (marcador
// dourado na timeline + retângulo tracejado quando a agulha passa por ali) e na aba 📝 Observações (abertas e
// histórico). O Claude implementa ("implemente as observações deste vídeo") e marca cada uma como resolvida.
const obs = { mode: false, drag: null, rect: null, sel: null, shown: '' };
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// volume da música em dB: o render e a prévia aplicam vol × 1,6 (ganho linear) na faixa — mostra exatamente esse ganho
function volDb(v) { v = +v || 0; return v <= 0.001 ? 'mudo' : `${(20 * Math.log10(v * 1.6)).toFixed(1).replace('.', ',')} dB`; }
// SLIDER DE MÚSICA EM dB (22/10: "faixa maior de decibéis, pra mudar tá pouco sensível e o menor volume nem sempre é baixo
// o suficiente"): −60…0 dB em passos de 0,5 dB (a mesma precisão em qualquer volume); todo à esquerda = mudo
const DB_MIN = -60;
const volToDb = v => (+v || 0) <= 0.0006 ? DB_MIN : Math.max(DB_MIN, Math.min(0, 20 * Math.log10(v * 1.6)));
const dbToVol = d => +d <= DB_MIN + 0.01 ? 0 : +(Math.pow(10, +d / 20) / 1.6).toFixed(5);
function obsList() { return state.p?.observacoes || []; }
// Observações ficam ESCONDIDAS durante a prévia (pedido dele: "fica tudo poluído"). "📝 Ver observações" (N) mostra
// os retângulos na cena e os marcadores na timeline, como o "Ver cortes"; a aba 📝 Observações lista todas sempre, e
// clicar num card mostra só aquela.
function toggleShowObs(on) {
  obs.visible = on === undefined ? !obs.visible : on;
  const b = $('#show-obs');
  if (b) { b.classList.toggle('on', obs.visible); b.textContent = obs.visible ? '📝 Vendo observações' : '📝 Ver observações'; }
  obs.shown = '-'; drawTimeline(); tick(true);
}
function obsToggle(on) {
  obs.mode = on === undefined ? !obs.mode : on;
  $('#obs-mode')?.classList.toggle('on', obs.mode);
  $('#frame').classList.toggle('obs-mode', obs.mode);
  if (obs.mode) { $('#video').pause(); toast('Arraste um retângulo sobre o problema na cena (Esc cancela). Enter salva e o vídeo volta a tocar.'); }
  else { obs.drag = null; $('#obs-draft')?.remove(); $('#obs-compose')?.remove(); }
}
function obsFrac(e) {
  const r = $('#frame').getBoundingClientRect();
  return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))];
}
function obsBox(cls, rc, id) {
  const d = document.createElement('div');
  d.className = cls; if (id) d.id = id;
  Object.assign(d.style, { left: rc[0] * 100 + '%', top: rc[1] * 100 + '%', width: rc[2] * 100 + '%', height: rc[3] * 100 + '%' });
  return d;
}
function obsCompose(rc) {
  $('#obs-compose')?.remove();
  const c = document.createElement('div');
  c.id = 'obs-compose'; c.className = 'obs-compose';
  const below = rc[1] + rc[3] < 0.72;
  Object.assign(c.style, { left: Math.min(0.42, Math.max(0.02, rc[0])) * 100 + '%', top: (below ? rc[1] + rc[3] + 0.015 : Math.max(0.02, rc[1] - 0.24)) * 100 + '%' });
  c.innerHTML = `<b>✎ O que está errado aqui? <span>${fmtT(toOutput($('#video').currentTime) / (state.c.settings.speed || 1))}</span></b>
    <textarea id="obs-text" rows="3" placeholder="Escreva ou fale (🎙 / ⌥M). Ex.: minha cabeça devia invadir a tela de cima; legenda cortada… (Enter salva)"></textarea>
    <div class="obs-act"><button class="ghost" id="obs-cancel">Cancelar</button><button class="primary" id="obs-save">Salvar observação</button></div>`;
  $('#obs-layer').appendChild(c);
  setTimeout(() => $('#obs-text')?.focus(), 0);
  c.onmousedown = e => e.stopPropagation();
  c.querySelector('#obs-cancel').onclick = () => obsToggle(false);
  c.querySelector('#obs-save').onclick = obsSave;
  c.querySelector('#obs-text').onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (dit.rec || dit.live || dit.busy ? ditStop(true) : Promise.resolve()).then(() => obsSave(true)); }
    if (e.key === 'Escape') { e.stopPropagation(); if (dit.rec || dit.live) return ditStop(false); obsToggle(false); }
    e.stopPropagation();
  };
  micAttach(c.querySelector('#obs-text'), c.querySelector('.obs-act'));
}
function obsSnap(rc) {
  // monta a cena como ele está vendo (vídeo + B-rolls + recorte + legenda) num JPEG, com o retângulo dele
  const fr = $('#frame'), R = fr.getBoundingClientRect();
  const W = 540, H = Math.round(W * R.height / R.width), sx_ = W / R.width, sy_ = H / R.height;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#150C06'; g.fillRect(0, 0, W, H);
  const visible = e => { for (let p = e; p && p !== fr; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; } return e.offsetWidth > 0; };
  for (const e of fr.querySelectorAll('video, img')) {
    if (!visible(e)) continue;
    const iw = e.videoWidth || e.naturalWidth, ih = e.videoHeight || e.naturalHeight;
    if (!iw || !ih) continue;
    const r = e.getBoundingClientRect(), x = (r.left - R.left) * sx_, y = (r.top - R.top) * sy_, w = r.width * sx_, h = r.height * sy_;
    const st = getComputedStyle(e), fit = st.objectFit;
    let sx = 0, sy = 0, sw = iw, sh = ih, dx = x, dy = y, dw = w, dh = h;
    if (fit === 'cover') { const k = Math.max(w / iw, h / ih); sw = w / k; sh = h / k; sx = (iw - sw) / 2; sy = (ih - sh) / 2; }
    else if (fit === 'contain') { const k = Math.min(w / iw, h / ih); dw = iw * k; dh = ih * k; dx = x + (w - dw) / 2; dy = y + (h - dh) / 2; }
    g.globalAlpha = +st.opacity || 1;
    try { g.drawImage(e, sx, sy, sw, sh, dx, dy, dw, dh); } catch {}
  }
  g.globalAlpha = 1;
  for (const c of fr.querySelectorAll('#cap-layer .cap, #cap-layer .emph')) {          // legenda/destaque visíveis
    if (!visible(c)) continue;
    const r = c.getBoundingClientRect();
    g.font = `700 ${Math.max(10, parseFloat(getComputedStyle(c).fontSize) * sy_)}px Montserrat, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#F5EFE6'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 6;
    g.fillText(c.innerText.replace(/\s+/g, ' ').trim(), (r.left - R.left + r.width / 2) * sx_, (r.top - R.top + r.height / 2) * sy_, W - 10);
    g.shadowBlur = 0;
  }
  g.strokeStyle = '#E0BB6A'; g.lineWidth = 3; g.setLineDash([9, 6]);
  g.strokeRect(rc[0] * W, rc[1] * H, rc[2] * W, rc[3] * H);
  try { return cv.toDataURL('image/jpeg', 0.84); } catch { return ''; }
}
async function obsSave(resume) {
  const text = $('#obs-text')?.value.trim();
  if (!text || !obs.rect) return;
  const v = $('#video');
  const p = await api(`/api/projects/${state.p.id}/observacoes`, { method: 'POST',
    json: { t_src: v.currentTime, t_out: toOutput(v.currentTime), rect: obs.rect, text, snap: obsSnap(obs.rect) } });
  state.p.observacoes = p.observacoes;
  obsToggle(false); renderObs(); drawTimeline(); obs.shown = '';
  const nova = p.observacoes.at(-1);
  toast('Observação salva.', false, 7000, nova && { label: 'Desfazer', fn: () => obsDelete(nova.id, true) });
  if (resume) $('#video').play().catch(() => {});
}
// EXCLUIR sem "tem certeza?": apaga na hora e o aviso oferece "Desfazer" por 8 s (volta a MESMA observação)
async function obsDelete(id, quiet = false) {
  const o = obsList().find(x => x.id === id); if (!o) return;
  const copy = JSON.parse(JSON.stringify(o));
  if (obs.sel === id) obs.sel = null;
  await obsEdit(id, { delete: true });
  if (quiet) return toast('Observação desfeita.');
  toast('Observação excluída.', false, 8000, { label: 'Desfazer', fn: async () => {
    const p = await api(`/api/projects/${state.p.id}/observacoes`, { method: 'POST', json: { restore: copy } });
    state.p.observacoes = p.observacoes; renderObs(); drawTimeline(); obs.shown = '';
    toast('Observação de volta.');
  } });
}
// EDITAR o texto ali mesmo (no card ou no retângulo do vídeo): Enter salva, Esc cancela
function obsEditInline(id, host) {
  const o = obsList().find(x => x.id === id); if (!o || !host) return;
  host.innerHTML = `<textarea class="obs-inline" rows="3">${esc(o.text)}</textarea>
    <div class="obs-inline-h">Enter salva · Esc cancela</div>`;
  const ta = host.querySelector('textarea');
  ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  ta.addEventListener('keydown', async e => {
    e.stopPropagation();
    if (e.key === 'Escape') { renderObs(); obs.shown = ''; }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const v = ta.value.trim();
      if (v && v !== o.text) { await obsEdit(id, { text: v }); toast('Observação editada.'); } else { renderObs(); obs.shown = ''; }
    }
  });
  ta.addEventListener('mousedown', e => e.stopPropagation());
}
async function obsEdit(id, changes) {
  const p = await api(`/api/projects/${state.p.id}/observacoes/${id}`, { method: 'PATCH', json: changes });
  state.p.observacoes = p.observacoes; renderObs(); drawTimeline(); obs.shown = '';
}
function renderObs() {
  const box = $('#obs-list'); if (!box || !state.p) return;
  const all = obsList(), open = all.filter(o => o.status === 'aberto'), done = all.filter(o => o.status !== 'aberto');
  const sp = state.c?.settings?.speed || 1;
  $('#obs-count').textContent = open.length || '';
  const card = o => `<div class="obs-card ${o.status !== 'aberto' ? 'done' : ''} ${obs.sel === o.id ? 'on' : ''}" data-obs="${esc(o.id)}">
      <div class="obs-card-h"><span class="obs-t">▶ ${fmtT(o.t_out / sp)}</span>
        <span class="obs-d">${new Date(o.created).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
        ${o.status === 'aberto' ? `<button class="ghost" data-obs-res="${esc(o.id)}" title="Marcar como resolvida">✓</button>`
          : `<button class="ghost" data-obs-reopen="${esc(o.id)}" title="Reabrir">↺</button>`}
        <button class="ghost" data-obs-edit="${esc(o.id)}" title="Editar o texto">✎</button>
        <button class="ghost" data-obs-del="${esc(o.id)}" title="Excluir (dá para desfazer)">🗑</button></div>
      ${o.snap ? `<img class="obs-snap" src="${mediaUrl(o.snap)}" alt="">` : ''}
      <p class="obs-txt">${esc(o.text)}</p>${o.resolution ? `<div class="obs-res">✓ ${esc(o.resolution)}</div>` : ''}</div>`;
  box.innerHTML = (open.length ? open.sort((a, b) => a.t_out - b.t_out).map(card).join('')
      : '<p class="obs-empty">Nenhuma observação aberta neste vídeo.</p>')
    + (done.length ? `<details class="obs-done"><summary>Histórico (${done.length} resolvida${done.length > 1 ? 's' : ''})</summary>${done.map(card).join('')}</details>` : '');
}
function obsTick(out) {
  if ($('#obs-compose') && !$('#video').paused) $('#video').pause();
  // retângulos das observações perto da agulha (e a selecionada), sem refazer o DOM a cada quadro
  const near = obsList().filter(o => (obs.visible && o.status === 'aberto' && Math.abs(o.t_out - out) < 0.8) || o.id === obs.sel);
  const key = near.map(o => o.id).join(',');
  if (key === obs.shown) return;
  obs.shown = key;
  $$('#obs-layer .obs-mark').forEach(x => x.remove());
  for (const o of near) {
    const d = obsBox('obs-mark' + (o.status !== 'aberto' ? ' done' : ''), o.rect);
    // a observação NO VÍDEO já traz as ações (antes só dava para apagar procurando o card na aba)
    d.innerHTML = `<span><em class="obs-mark-txt">${esc(o.text.length > 70 ? o.text.slice(0, 70) + '…' : o.text)}</em>
      <i class="obs-acts"><button data-mk-edit="${esc(o.id)}" title="Editar o texto">✎</button>${o.status === 'aberto'
        ? `<button data-mk-res="${esc(o.id)}" title="Marcar como resolvida">✓</button>` : ''}<button data-mk-del="${esc(o.id)}" title="Excluir (dá para desfazer)">🗑</button></i></span>`;
    $('#obs-layer').appendChild(d);
  }
}
function setupObs() {
  const fr = $('#frame');
  $('#obs-mode').onclick = () => obsToggle();
  $('#show-obs').onclick = () => toggleShowObs();
  fr.addEventListener('mousedown', e => {
    if (!obs.mode || e.target.closest('#obs-compose')) return;
    e.preventDefault(); e.stopPropagation();
    $('#video').pause(); $('#obs-compose')?.remove();
    obs.drag = obsFrac(e);
    $('#obs-draft')?.remove();
    $('#obs-layer').appendChild(obsBox('obs-draft', [...obs.drag, 0, 0], 'obs-draft'));
  }, true);
  window.addEventListener('mousemove', e => {
    if (!obs.drag) return;
    const [x, y] = obsFrac(e), [x0, y0] = obs.drag;
    obs.rect = [Math.min(x, x0), Math.min(y, y0), Math.abs(x - x0), Math.abs(y - y0)];
    const d = $('#obs-draft');
    if (d) Object.assign(d.style, { left: obs.rect[0] * 100 + '%', top: obs.rect[1] * 100 + '%', width: obs.rect[2] * 100 + '%', height: obs.rect[3] * 100 + '%' });
  });
  window.addEventListener('mouseup', e => {
    if (!obs.drag) return;
    const [x0, y0] = obs.drag; obs.drag = null; obs.justDrew = true;
    if (!obs.rect || obs.rect[2] < 0.03 || obs.rect[3] < 0.02) {        // só um clique: área padrão em volta do ponto
      obs.rect = [Math.max(0, Math.min(0.6, x0 - 0.2)), Math.max(0, Math.min(0.84, y0 - 0.08)), 0.4, 0.16];
      const d = $('#obs-draft');
      if (d) Object.assign(d.style, { left: obs.rect[0] * 100 + '%', top: obs.rect[1] * 100 + '%', width: '40%', height: '16%' });
    }
    obsCompose(obs.rect);
  });
  document.addEventListener('keydown', e => {
    const t = e.target, typing = t.closest?.('input, textarea, [contenteditable="true"]');
    if (typing || $('#editor').classList.contains('hidden')) return;
    if (e.key === 'q' || e.key === 'Q') { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); obsToggle(); } }
    if (e.key === 'Escape' && obs.mode) obsToggle(false);
    if ((e.key === 'Delete' || e.key === 'Backspace') && obs.sel && !obs.mode) { e.preventDefault(); e.stopImmediatePropagation(); obsDelete(obs.sel); }
  });
  $('#obs-layer').addEventListener('mousedown', e => {
    const b = e.target.closest('[data-mk-edit],[data-mk-res],[data-mk-del]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    if (b.dataset.mkDel) return obsDelete(b.dataset.mkDel);
    if (b.dataset.mkRes) return obsEdit(b.dataset.mkRes, { status: 'resolvido' });
    if (b.dataset.mkEdit) return obsEditInline(b.dataset.mkEdit, b.closest('span').querySelector('.obs-mark-txt'));
  }, true);
  $('#obs-list').addEventListener('click', e => {
    const r = e.target.closest('[data-obs-res]'); if (r) return obsEdit(r.dataset.obsRes, { status: 'resolvido' });
    const ro = e.target.closest('[data-obs-reopen]'); if (ro) return obsEdit(ro.dataset.obsReopen, { status: 'aberto' });
    const dl = e.target.closest('[data-obs-del]'); if (dl) return obsDelete(dl.dataset.obsDel);
    const ed = e.target.closest('[data-obs-edit]');
    if (ed) return obsEditInline(ed.dataset.obsEdit, ed.closest('.obs-card').querySelector('.obs-txt'));
    const c = e.target.closest('[data-obs]');
    if (c) {
      const o = obsList().find(x => x.id === c.dataset.obs); if (!o) return;
      obs.sel = obs.sel === o.id ? null : o.id; obs.shown = '';
      const v = $('#video'); v.pause(); v.currentTime = o.t_src;
      renderObs(); drawTimeline();
    }
  });
}

// RÉGUA acima da timeline: só posiciona a agulha (clique = vai para o ponto; arrastar = percorre). Nada nela pode ser
// selecionado ou arrastado — pedido dele: clicar na timeline às vezes pegava um elemento e arrastava sem querer
function drawRuler() {
  const cv = $('#tl-ruler');
  if (!cv || !state.c) return;
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W) return;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const v = tlView(), x = t => tlX(t, W), sp = editView() ? ($('#video').playbackRate || 1) : 1;
  // passo das marcas conforme o zoom (em segundos do eixo), rótulo em tempo do vídeo FINAL (como o contador)
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
  const step = steps.find(s => s / v.span * W >= 9) || 60;
  const major = steps.find(s => s / v.span * W >= 70) || 60;
  g.fillStyle = 'rgba(255,255,255,.035)'; g.fillRect(0, 0, W, H);
  g.font = '10px Inter, sans-serif'; g.textBaseline = 'top';
  for (let t = Math.floor(v.v0 / step) * step; t <= v.v1; t += step) {
    const px = Math.round(x(t)) + 0.5, isMaj = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    g.fillStyle = isMaj ? 'rgba(233,235,240,.55)' : 'rgba(233,235,240,.18)';
    g.fillRect(px, isMaj ? H - 9 : H - 5, 1, isMaj ? 9 : 5);
    if (isMaj) {
      const tt = t / sp;
      g.fillStyle = 'rgba(233,235,240,.6)';
      g.fillText(major < 1 ? tt.toFixed(1) + 's' : fmtT(tt), px + 3, 3);
    }
  }
  // agulha: triângulo + linha
  const cur = S2V($('#video').currentTime || 0), px = x(cur);
  if (px >= -6 && px <= W + 6) {
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(px - 6, 0); g.lineTo(px + 6, 0); g.lineTo(px, 9); g.closePath(); g.fill();
    g.fillRect(px - 0.5, 9, 1, H - 9);
  }
}

function setupRuler() {
  const cv = $('#tl-ruler');
  if (!cv || cv._ok) return;
  cv._ok = true;
  const tAt = e => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(tlDur(), tlT(e.clientX - r.left, r.width))); };
  cv.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !state.c) return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    const v = $('#video');
    const go = ev => { tl.scrubbing = true; v.currentTime = V2S(tAt(ev)); tick(true); drawTimeline(); };
    go(e);
    const move = ev => go(ev);
    const up = () => { tl.scrubbing = false; cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up);
      cv.removeEventListener('pointercancel', up); drawTimeline(); };
    cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  });
  // rolar na régua = o mesmo da timeline (zoom com ⌘, deslocar sem)
  cv.addEventListener('wheel', e => { $('#timeline').dispatchEvent(new WheelEvent('wheel', e)); e.preventDefault(); }, { passive: false });
}

function drawTimeline() {
  if (!state.c) return;
  setupRuler();
  drawRuler();
  const cv = $('#timeline');
  const dpr = devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const v = tlView();
  const x = t => tlX(t, W);
  const css = getComputedStyle(document.documentElement);
  const col = n => css.getPropertyValue(n).trim();
  const top = 26, bot = H - 18;
  const ev = editView();
  const del = new Set(state.p.deleted);
  // fundo: na edição, vazio neutro; vendo cortes, o que foi tirado = vermelho listrado
  g.fillStyle = ev ? '#121418' : '#24141a';
  g.fillRect(0, top, W, bot - top);
  if (!ev) {
    g.save(); g.beginPath(); g.rect(0, top, W, bot - top); g.clip();
    g.strokeStyle = 'rgba(255,93,108,.13)'; g.lineWidth = 1;
    for (let px = -(bot - top); px < W; px += 9) { g.beginPath(); g.moveTo(px, bot); g.lineTo(px + (bot - top), top); g.stroke(); }
    g.restore();
  }
  // cada pedaço = um bloco arredondado (dividir/cortar = blocos separados)
  for (const s of state.c.cuts) {
    const [a, b] = segV(s);
    if (b < v.v0 || a > v.v1) continue;
    const xa = x(a) + 1, w = Math.max(2, x(b) - x(a) - 2);
    g.fillStyle = '#123a37';
    g.beginPath(); g.roundRect ? g.roundRect(xa, top + 1, w, bot - top - 2, 5) : g.rect(xa, top + 1, w, bot - top - 2); g.fill();
    g.strokeStyle = 'rgba(25,211,197,.45)'; g.lineWidth = 1; g.stroke();
  }
  // forma de onda
  const wave = state.wave;
  if (wave.length) {
    const mid = (top + bot) / 2, amp = (bot - top - 6) / 2, sd = state.p.source.duration;
    for (let px = 0; px < W; px++) {
      const tv = tlT(px, W);
      if (tv < 0 || tv > v.dur) continue;
      const t = V2S(tv);
      const p = wave[Math.floor(t / sd * wave.length)] || 0;
      g.fillStyle = ev || segIndexAt(t) >= 0 ? col('--accent') : '#6b3640';
      const h = Math.max(1, p * amp);
      g.fillRect(px, mid - h, 1, h * 2);
    }
  }
  // palavras (com zoom suficiente)
  const pxPerSec = W / v.span;
  if (pxPerSec > 45) {
    g.font = '11px Inter, sans-serif';
    g.textBaseline = 'bottom';
    for (const w of state.p.words) {
      if (!w.w || (ev && del.has(w.i))) continue;
      const a = S2V(w.start);
      if (a < v.v0 - 1 || a > v.v1) continue;
      g.fillStyle = del.has(w.i) ? '#a15d68' : '#e9ebf0';
      g.fillText(w.w, x(a) + 1, top - 2, Math.max(8, (w.end - w.start) * pxPerSec + 30));
    }
  }
  // faixa de cima: visuais (dourado = destaque); zoom = traço fino turquesa
  for (const o of state.p.overlays) {
    if (o.type === 'sfx' || o.type === 'transition' || o.type === 'flash' || LANE_TYPES[o.type]) continue;
    const a = S2V(state.p.words[o.w0]?.start ?? 0), b = Math.max(a, S2V(state.p.words[o.w1 ?? o.w0]?.end ?? 0));
    if (b < v.v0 || a > v.v1) continue;
    if (o.type === 'zoom') { g.fillStyle = 'rgba(95,211,200,.8)'; g.fillRect(x(a), 11, Math.max(3, x(b) - x(a)), 3); continue; }
    if (!VISUAL.has(o.type)) continue;
    g.fillStyle = o.type === 'emphasis' ? (state.c.settings.accent || '#C29A5B') : col('--ov');
    g.fillRect(x(a), 2, Math.max(3, x(b) - x(a)), 6);
  }
  // TELA VERDE: barra verde na faixa de cima — puxe as pontas para mudar a duração, arraste para mover
  for (const o of state.p.overlays) {
    if (!LANE_TYPES[o.type]) continue;
    const dg = tl.dragGs?.id === o.id ? tl.dragGs : null;
    const a = dg ? dg.a : S2V(state.p.words[o.w0]?.start ?? 0);
    const b = dg ? dg.b : Math.max(a + 0.1, S2V(state.p.words[o.w1]?.end ?? 0));
    if (b < v.v0 || a > v.v1) continue;
    const xa = x(a), w = Math.max(8, x(b) - x(a));
    const lt = LANE_TYPES[o.type];
    g.fillStyle = lt.color;
    g.beginPath(); g.roundRect ? g.roundRect(xa, 1, w, 12, 4) : g.rect(xa, 1, w, 12); g.fill();
    if (state.selItem?.id === o.id) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
    g.fillStyle = lt.ink; g.font = '600 9px Inter, sans-serif'; g.textBaseline = 'middle';
    g.fillText(lt.label(o), xa + 6, 7.5, Math.max(0, w - 16));
    g.fillStyle = '#eafff4';
    g.fillRect(xa + 1, 3, 3, 8); g.fillRect(xa + w - 4, 3, 3, 8);
  }
  // sons: bolinha roxa (arrastável); sons que "sobem" mostram a faixa da subida
  for (const o of state.p.overlays) {
    if (o.type !== 'sfx') continue;
    const t = tl.dragSfx?.id === o.id ? tl.dragSfx.t : S2V(sfxT(o));
    const lead = sfxLead(o.sfx);
    if (t < v.v0 - lead || t > v.v1 + 1) continue;
    if (lead > 0.3) { g.fillStyle = 'rgba(201,162,255,.28)'; g.fillRect(x(t - lead), bot + 7, x(t) - x(t - lead), 4); }
    const drag = tl.dragSfx?.id === o.id;
    g.fillStyle = drag ? '#fff' : '#c9a2ff';
    g.beginPath(); g.arc(x(t), bot + 9, drag ? 6.5 : 5, 0, 7); g.fill();
    if (drag) { g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x(t), top, 1, bot - top); }
  }
  // cortes de ritmo (troca de plano sem tirar nada da fala): traço fino
  let lastShot = null;
  for (const p of state.c.segments) {
    const a = ev ? p.out : p.start;
    if (p.shot != null && lastShot != null && p.shot !== lastShot && !p.join && a > v.v0 && a < v.v1) {
      g.fillStyle = 'rgba(255,255,255,.45)';
      g.fillRect(x(a) - 0.5, top + 4, 1.5, bot - top - 8);
    }
    lastShot = p.shot;
  }
  // pulso do que acabou de ser cortado/restaurado (visão de cortes)
  if (tl.pulse && !ev) {
    const k = Math.max(0, 1 - (performance.now() - tl.pulse.t0) / 700);
    g.fillStyle = `rgba(255,93,108,${0.75 * k})`;
    for (const [a, b] of tl.pulse.cut) g.fillRect(x(a), top - 4, Math.max(2, x(b) - x(a)), bot - top + 8);
    g.fillStyle = `rgba(25,211,197,${0.6 * k})`;
    for (const [a, b] of tl.pulse.kept) g.fillRect(x(a), top - 4, Math.max(2, x(b) - x(a)), bot - top + 8);
  }
  // junções: losango = transição (cheio = tem, vazado = corte seco)
  for (const j of joins()) {
    const jt = ev ? j.out : j.t;
    if (jt < v.v0 || jt > v.v1) continue;
    const jx = x(jt), jy = top + 11;
    g.save(); g.translate(jx, jy); g.rotate(Math.PI / 4);
    if (j.tr) { g.fillStyle = '#E0BB6A'; g.fillRect(-6, -6, 12, 12); g.strokeStyle = '#150C06'; g.lineWidth = 1.5; g.strokeRect(-6, -6, 12, 12); }
    else { g.fillStyle = 'rgba(14,15,18,.85)'; g.fillRect(-5, -5, 10, 10); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.2; g.strokeRect(-5, -5, 10, 10); }
    g.restore();
  }
  if (ev && v.dur > state.c.duration + 0.05) {
    const xe = x(state.c.duration);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(xe, top, W - xe, bot - top);
  }
  // régua
  g.fillStyle = '#8b91a0'; g.font = '10px Inter, sans-serif'; g.textBaseline = 'top';
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60].find(st => st * pxPerSec > 70) || 60;
  for (let t = Math.ceil(v.v0 / step) * step; t < v.v1; t += step) {
    g.fillRect(x(t), bot, 1, 4);
    g.fillText(fmt(t) + (step < 1 ? '.' + Math.round((t % 1) * 10) : ''), x(t) + 2, bot + 4);
  }
  // pedaço selecionado: contorno arredondado + alças; prévia do ajuste ao arrastar a borda
  if (tl.seg) {
    let [a, b] = segV({ start: tl.seg[0], end: tl.seg[1] });
    if (tl.trim) {
      const o = tl.trim.side === 'a' ? a : b, nt = tl.trim.v;
      const lo = Math.min(o, nt), hi = Math.max(o, nt);
      const growing = tl.trim.side === 'a' ? nt < o : nt > o;
      g.fillStyle = growing ? 'rgba(25,211,197,.35)' : 'rgba(255,93,108,.45)';
      g.fillRect(x(lo), top, x(hi) - x(lo), bot - top);
      if (tl.trim.side === 'a') a = nt; else b = nt;
      const d = nt - o;
      g.fillStyle = '#fff'; g.font = 'bold 11px Inter, sans-serif'; g.textBaseline = 'top';
      g.fillText(`${d > 0 ? '+' : ''}${d.toFixed(2)}s`, x(nt) + 6, top + 2);
    }
    const sx = x(a) + 1, sw = Math.max(4, x(b) - x(a) - 2);
    g.save();
    g.shadowColor = 'rgba(255,255,255,.35)'; g.shadowBlur = 8;
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.setLineDash([]);
    g.beginPath(); g.roundRect ? g.roundRect(sx, top + 1, sw, bot - top - 2, 9) : g.rect(sx, top + 1, sw, bot - top - 2); g.stroke();
    g.restore();
    g.fillStyle = '#fff';
    for (const xe of [x(a), x(b)]) {
      g.beginPath(); g.roundRect ? g.roundRect(xe - 4, top + (bot - top) / 2 - 13, 8, 26, 4) : g.rect(xe - 4, top + (bot - top) / 2 - 13, 8, 26); g.fill();
    }
  }
  // intervalo selecionado (shift + arrastar)
  if (tl.sel) {
    const a = S2V(tl.sel[0]), b = Math.max(a, S2V(tl.sel[1]));
    g.fillStyle = 'rgba(255,255,255,.16)';
    g.fillRect(x(a), 0, x(b) - x(a), H);
    g.fillStyle = '#fff';
    g.fillRect(x(a), 0, 1, H); g.fillRect(x(b), 0, 1, H);
  } else if (tl.markIn != null) {
    g.fillStyle = '#ffd60a'; g.fillRect(x(S2V(tl.markIn)), 0, 2, H);
  }
  for (const o of obsList().filter(o => obs.visible || o.id === obs.sel)) {   // observações (só com "Ver observações"): dourado = aberta / verde = resolvida
    const px = x(S2V(o.t_src));
    if (px < -8 || px > W + 8) continue;
    g.fillStyle = o.status === 'aberto' ? '#E0BB6A' : 'rgba(62,207,142,.7)';
    g.beginPath(); g.moveTo(px - 6, top - 12); g.lineTo(px + 6, top - 12); g.lineTo(px, top - 3); g.closePath(); g.fill();
    g.fillRect(px - 0.5, top - 3, 1, bot - top + 3);
  }
  tlBase = g.getImageData(0, 0, cv.width, cv.height);
  drawMusicLane();
  drawPlayhead($('#video').currentTime, true);
  updateSelUI();
}
let lastHead = -1;
function drawPlayhead(t, force) {
  const cv = $('#timeline');
  if (!tlBase) return;
  const W = cv.clientWidth;
  const tv = S2V(t);
  // acompanha a agulha quando está com zoom e tocando
  const v = tlView();
  if (tl.zoom > 1 && !tl.trim && !tl.scrubbing && !tl.dragMusic && (tv > v.v1 - v.span * 0.06 || tv < v.v0) && (!$('#video').paused || force)) {
    const target = Math.max(0, Math.min(v.dur - v.span, tv - v.span * 0.2));
    if (Math.abs(target - v.v0) > v.span * 0.02) {   // só rola se houver para onde (evita laço no fim)
      tl.v0 = target;
      drawTimeline();
      return;
    }
  }
  const px = Math.round(tlX(tv, W));
  if (px === lastHead && !force) return;
  lastHead = px;
  const g = cv.getContext('2d');
  g.putImageData(tlBase, 0, 0);
  g.fillStyle = '#fff';
  g.fillRect(px - 1, 0, 2, cv.clientHeight);
  g.beginPath();                          // alça para pegar a agulha
  g.moveTo(px - 7, 0); g.lineTo(px + 7, 0); g.lineTo(px + 7, 10); g.lineTo(px, 17); g.lineTo(px - 7, 10); g.closePath();
  g.fill();
  drawMusicHead(tv);
}
function updateSelUI() {
  const box = $('#tl-sel');
  if (!tl.sel && !tl.seg) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const r = tl.sel || tl.seg;
  $('#tl-sel-txt').textContent = tl.sel ? `intervalo de ${(r[1] - r[0]).toFixed(2)}s` : `pedaço de ${(r[1] - r[0]).toFixed(2)}s`;
}
function setZoom(z, anchorV) {
  const old = tlView();
  tl.zoom = Math.max(1, Math.min(80, z));
  const span = old.dur / tl.zoom;
  const t = anchorV ?? S2V($('#video').currentTime);
  const frac = (t - old.v0) / old.span;   // o ponto âncora fica no mesmo lugar da tela
  tl.v0 = t - frac * span;
  $('#tl-zoom').value = tl.zoom;
  drawTimeline();
}
async function rangeEdit(mode, range, ripple = false) {
  const r = range || tl.sel || autoRange(mode);
  if (!r) return toast(mode === 'cut' ? 'Selecione um pedaço (clique) ou um intervalo (shift + arrastar).' : 'Posicione a agulha num trecho cortado (vermelho) ou selecione um trecho.', true);
  state.history.push(snapshot());
  try {
    applyServer(await api(`/api/projects/${state.p.id}/range`, { method: 'POST', json: { a: r[0], b: r[1], mode, ripple } }));
    toast(mode === 'cut' ? (ripple ? 'Pedaço excluído — o resto veio para a esquerda' : 'Trecho cortado') : 'Trecho restaurado');
  } catch (e) { toast(e.message, true); }
  tl.sel = null; tl.markIn = null; drawTimeline();
}
function autoRange(mode) {
  // R sem seleção: restaura o trecho cortado onde a agulha está (na visão de cortes)
  const t = $('#video').currentTime;
  if (mode === 'cut') return null;
  if (segIndexAt(t) >= 0) return null;
  const segs = state.c.segments;
  const prev = [...segs].reverse().find(s => s.end <= t), next = segs.find(s => s.start >= t);
  return [prev ? prev.end : 0, next ? next.start : state.p.source.duration];
}
function selectSegAt(t) {
  const s = state.c.cuts.find(s => t >= s.start - 0.01 && t <= s.end + 0.01);
  tl.seg = s ? [s.start, s.end] : null;
  tl.sel = null;
  drawTimeline();
}
// DIVIDIR (S / B / X): a lâmina no ponto da agulha — dois cortes = um pedaço
function splitAtHead() {
  const t = +$('#video').currentTime.toFixed(3);
  const s = state.c.cuts.find(s => t > s.start + 0.05 && t < s.end - 0.05);
  if (!s) return toast('Posicione a agulha dentro de um pedaço (longe das pontas) para dividir.', true);
  patch({ splits: [...(state.p.splits || []), t] });
  tl.seg = null;
  toast('Dividido ✂ — clique num pedaço para selecioná-lo; Delete exclui');
}
// ⌘C / ⌘V: copia o item selecionado (música, tela verde, som, destaque…) e cola na agulha
function selectItem(kind, id) { state.selItem = id ? { kind, id } : null; }
function copySelected() {
  const it = state.selItem || (state.musicSel ? { kind: 'music', id: state.musicSel } : null);
  if (!it) return toast('Clique num item (música, trecho verde, som) para selecionar e depois ⌘C.', true);
  const src = it.kind === 'music' ? musicClips().find(c => c.id === it.id) : state.p.overlays.find(o => o.id === it.id);
  if (!src) return;
  state.clip = { kind: it.kind, data: JSON.parse(JSON.stringify(src)) };
  toast(`Copiado: ${it.kind === 'music' ? '♫ ' + (src.title || 'música') : (TYPE_INFO[src.type]?.[1] || src.type)} — ⌘V cola na agulha`);
}
function pasteAtHead() {
  const c = state.clip;
  if (!c) return toast('Nada copiado ainda (selecione um item e ⌘C).', true);
  if (c.kind === 'music') {
    const start = Math.max(0, toOutput($('#video').currentTime));
    const others = musicClips().map(x => (x.start < start && x.start + x.dur > start) ? { ...x, dur: +(start - x.start).toFixed(2) } : x);
    const next = Math.min(1e9, ...others.filter(x => x.start >= start).map(x => x.start));
    const clip = { ...c.data, id: uid(), start: +start.toFixed(2), dur: +Math.max(0.5, Math.min(c.data.dur, next - start)).toFixed(2) };
    state.musicSel = clip.id;
    patch({ music: [...others, clip] });
  } else {
    const W = state.p.words, del = new Set(state.p.deleted), o = c.data;
    const n = Math.max(0, (o.w1 ?? o.w0) - o.w0);
    const w0 = wordAtHead();
    let w1 = w0, k = 0;
    while (k < n && w1 + 1 < W.length) { w1++; if (!del.has(w1)) k++; }
    const no = { ...o, id: uid(), w0, w1, auto: false };
    patch({ overlays: [...state.p.overlays, no] });
    selectItem('overlay', no.id);
  }
  toast('Colado na agulha');
}

function deleteSelected() {
  if (tl.sel) return rangeEdit('cut', tl.sel, true);
  if (tl.seg) { const r = tl.seg; tl.seg = null; return rangeEdit('cut', r, true); }
  if (state.musicSel) return removeMusic(state.musicSel);
  toast('Selecione um pedaço (clique nele) para excluir.', true);
}
function nearHead(e) {
  const cv = $('#timeline'), r = cv.getBoundingClientRect();
  const px = tlX(S2V($('#video').currentTime), r.width);
  const y = e.clientY - r.top;
  return Math.abs(e.clientX - r.left - px) <= (y < 22 ? 10 : 5);   // alça no topo: área maior
}
function edgeAt(e) {
  if (!tl.seg || nearHead(e)) return null;
  const cv = $('#timeline'), r = cv.getBoundingClientRect(), W = r.width, px = e.clientX - r.left;
  const y = e.clientY - r.top;
  const mid = 26 + (cv.clientHeight - 18 - 26) / 2;
  if (Math.abs(y - mid) > 18) return null;      // só nas alças brancas (meio da faixa), de propósito
  const [a, b] = segV({ start: tl.seg[0], end: tl.seg[1] });
  const da = Math.abs(px - tlX(a, W)), db = Math.abs(px - tlX(b, W));
  if (Math.min(da, db) > 6) return null;
  return da <= db ? 'a' : 'b';
}

// coloca o menu dentro da tela (abre para cima/esquerda perto das bordas)
function placeMenu(m, x, y) {
  m.style.left = '0px'; m.style.top = '0px';
  const r = m.getBoundingClientRect(), pad = 8;
  const left = x + r.width + pad > innerWidth ? Math.max(pad, x - r.width) : x;
  const top = y + r.height + pad > innerHeight ? Math.max(pad, y - r.height) : y;
  m.style.left = left + 'px'; m.style.top = top + 'px';
}

// menu do botão direito num pedaço
function clipMenu(ev, seg) {
  document.querySelector('.ctx-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'ctx-menu';
  m.style.left = ev.clientX + 'px'; m.style.top = ev.clientY + 'px';
  m.innerHTML = `<button data-a="split">✂ Dividir aqui <kbd>S</kbd></button>
    <button data-a="del" class="danger">🗑 Excluir pedaço <kbd>Del</kbd></button>
    <button data-a="cancel">Cancelar</button>`;
  document.body.appendChild(m);
  placeMenu(m, ev.clientX, ev.clientY);
  const close = () => { m.remove(); removeEventListener('mousedown', outside, true); };
  const outside = e2 => { if (!m.contains(e2.target)) close(); };
  setTimeout(() => addEventListener('mousedown', outside, true), 0);
  m.onclick = e2 => {
    const a = e2.target.closest('[data-a]')?.dataset.a;
    close();
    if (a === 'split') splitAtHead();
    if (a === 'del' && seg) { tl.seg = [seg.start, seg.end]; deleteSelected(); }
  };
}

function setupTimeline() {
  const cv = $('#timeline');
  const tAt = e => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(tlDur(), tlT(e.clientX - r.left, r.width))); };
  cv.addEventListener('contextmenu', e => {
    e.preventDefault();
    const t = V2S(tAt(e));
    const s = state.c.cuts.find(s => t >= s.start - 0.01 && t <= s.end + 0.01);
    if (s) { tl.seg = [s.start, s.end]; drawTimeline(); }
    $('#video').currentTime = t; tick(true);
    clipMenu(e, s);
  });
  cv.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const r = cv.getBoundingClientRect();
    state.musicSel = null; drawMusicLane();
    // faixa de sons (embaixo): bolinha = trocar/remover (arrastar = mover); espaço vazio = acrescentar
    if (e.clientY - r.top > cv.clientHeight - 18) {
      const tv = tAt(e), tol = tlView().span / r.width * 9;
      const near = state.p.overlays.filter(o => o.type === 'sfx' && Math.abs(S2V(sfxT(o)) - tv) < tol)
        .sort((a, b) => Math.abs(S2V(sfxT(a)) - tv) - Math.abs(S2V(sfxT(b)) - tv));
      const o = near[0];
      if (!o) return openSfxPicker(null, wordAtTime(V2S(tv)));
      const x0 = e.clientX, grab = S2V(sfxT(o)) - tv;
      let moved = false;
      const move = ev => {
        if (!moved && Math.abs(ev.clientX - x0) < 4) return;
        moved = true;
        tl.dragSfx = { id: o.id, t: Math.max(0, Math.min(tlDur(), tAt(ev) + grab)) };
        drawTimeline();
      };
      const up = () => {
        removeEventListener('mousemove', move); removeEventListener('mouseup', up);
        selectItem('overlay', o.id);
        if (!moved) { tl.dragSfx = null; return openSfxPicker(o); }
        const nt = tl.dragSfx.t;
        tl.dragSfx = null;
        moveSfx(o, V2S(nt));
      };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
      return;
    }
    // barra verde (tela verde): pontas = duração, meio = mover
    if (e.clientY - r.top < 15) {
      const tv = tAt(e), W2 = r.width, px = e.clientX - r.left;
      const hitGs = state.p.overlays.filter(o => LANE_TYPES[o.type]).map(o => {
        const a = S2V(state.p.words[o.w0].start), b = S2V(state.p.words[o.w1].end);
        return { o, xa: tlX(a, W2), xb: tlX(b, W2), a, b };
      }).find(h => px >= h.xa - 6 && px <= h.xb + 6);
      if (hitGs) {
        const edge = Math.abs(px - hitGs.xa) < 8 ? 'a' : Math.abs(px - hitGs.xb) < 8 ? 'b' : null;
        const W = state.p.words, del = new Set(state.p.deleted);
        const keptIdx = W.filter(w => !del.has(w.i) && w.w).map(w => w.i);
        const firstFrom = t => keptIdx.find(i => W[i].start >= t - 0.05) ?? keptIdx.at(-1);
        const lastUpTo = t => [...keptIdx].reverse().find(i => W[i].end <= t + 0.05) ?? keptIdx[0];
        const o = hitGs.o, x0 = e.clientX;
        const A = hitGs.a, B = hitGs.b, dur = B - A, total = tlDur();
        const i0 = keptIdx.indexOf(o.w0), count = Math.max(0, keptIdx.indexOf(o.w1) - i0);
        let moved = false;
        const move = ev => {
          if (!moved && Math.abs(ev.clientX - x0) < 3) return;
          moved = true;
          const d = tAt(ev) - tv;
          let na = A, nb = B;
          if (edge === 'a') na = Math.max(0, Math.min(B - 0.4, A + d));
          else if (edge === 'b') nb = Math.min(state.c.duration, Math.max(A + 0.4, B + d));
          else { na = Math.max(0, Math.min(state.c.duration - dur, A + d)); nb = na + dur; }
          tl.dragGs = { id: o.id, a: na, b: nb };
          drawTimeline();
        };
        const up = () => {
          removeEventListener('mousemove', move); removeEventListener('mouseup', up);
          const dg = tl.dragGs; tl.dragGs = null;
          selectItem('overlay', o.id);
          if (!moved || !dg) { $('#video').currentTime = V2S(tv); tick(true); drawTimeline(); return; }   // clique: a agulha vai ONDE clicou
          let w0 = o.w0, w1 = o.w1;
          if (edge === 'a') w0 = Math.min(firstFrom(V2S(dg.a)), o.w1);
          else if (edge === 'b') w1 = Math.max(lastUpTo(V2S(dg.b)), o.w0);
          else {                                  // mover: mesmo número de palavras
            w0 = firstFrom(V2S(dg.a));
            const k = keptIdx.indexOf(w0);
            w1 = keptIdx[Math.min(keptIdx.length - 1, k + count)];
          }
          editOverlay(o.id, { w0, w1 });
        };
        addEventListener('mousemove', move); addEventListener('mouseup', up);
        return;
      }
    }
    // losango numa junção: escolher a transição daquele corte
    const jy = e.clientY - r.top;
    if (jy >= 26 && jy <= 26 + 22) {
      const tv = tAt(e), tol = tlView().span / r.width * 9;
      const j = joins().find(j => Math.abs((editView() ? j.out : j.t) - tv) < tol);
      if (j) return openTransitionPicker(j);
    }
    const t0 = tAt(e), x0 = e.clientX;
    const v = $('#video');
    const scrubTo = ev => { tl.scrubbing = true; v.currentTime = V2S(tAt(ev)); tick(true); };
    // 1) pegar a agulha (alça ou linha) — tem prioridade sobre tudo
    if (nearHead(e)) {
      const move = ev => scrubTo(ev);
      const up = () => { tl.scrubbing = false; removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
      return;
    }
    // 2) borda do pedaço selecionado = estender/encurtar (no original: devolve ou tira fala)
    const side = edgeAt(e);
    if (side) {
      const [va, vb] = segV({ start: tl.seg[0], end: tl.seg[1] });
      const origV = side === 'a' ? va : vb, origS = side === 'a' ? tl.seg[0] : tl.seg[1];
      tl.trim = { side, v: origV };
      const move = ev => {
        let tv = tAt(ev);
        if (side === 'a') tv = Math.min(tv, vb - 0.1); else tv = Math.max(tv, va + 0.1);
        tl.trim.v = tv;
        v.currentTime = Math.max(0, Math.min(state.p.source.duration, origS + (tv - origV)));
        drawTimeline();
      };
      const up = async () => {
        removeEventListener('mousemove', move); removeEventListener('mouseup', up);
        const d = tl.trim.v - origV;
        tl.trim = null;
        if (Math.abs(d) < 0.02) return drawTimeline();
        const nt = Math.max(0, Math.min(state.p.source.duration, origS + d)), other = side === 'a' ? tl.seg[1] : tl.seg[0];
        const grow = side === 'a' ? nt < origS : nt > origS;
        await rangeEdit(grow ? 'keep' : 'cut', [Math.min(nt, origS), Math.max(nt, origS)]);
        selectSegAt((nt + other) / 2);
      };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
      return;
    }
    // 3) shift + arrastar = selecionar um intervalo (Delete exclui)
    if (e.shiftKey) {
      tl.seg = null;
      const move = ev => { const t1 = tAt(ev); tl.sel = [V2S(Math.min(t0, t1)), V2S(Math.max(t0, t1))]; drawTimeline(); };
      const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
      return;
    }
    // 4) clique/arrasto normal = mover a agulha; clique sem arrastar seleciona o pedaço
    let moved = false;
    tl.sel = null;
    scrubTo(e);
    const move = ev => { if (Math.abs(ev.clientX - x0) > 3) moved = true; scrubTo(ev); };
    const up = () => {
      tl.scrubbing = false;
      removeEventListener('mousemove', move); removeEventListener('mouseup', up);
      if (!moved) selectSegAt(V2S(t0)); else drawTimeline();
    };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  });
  cv.addEventListener('mousemove', e => {
    if (e.buttons) return;
    const r2 = cv.getBoundingClientRect();
    let gsCur = null;
    if (e.clientY - r2.top < 15) {
      const px = e.clientX - r2.left;
      for (const o of state.p.overlays.filter(o => LANE_TYPES[o.type])) {
        const xa = tlX(S2V(state.p.words[o.w0].start), r2.width), xb = tlX(S2V(state.p.words[o.w1].end), r2.width);
        if (px >= xa - 6 && px <= xb + 6) gsCur = (Math.abs(px - xa) < 8 || Math.abs(px - xb) < 8) ? 'ew-resize' : 'grab';
      }
    }
    cv.style.cursor = gsCur || (nearHead(e) ? 'grab' : edgeAt(e) ? 'ew-resize' : 'default');
  });
  const wheel = e => {
    e.preventDefault();
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
    if (horizontal) {   // trackpad para o lado ou shift+scroll: anda pela timeline
      tl.v0 += (e.deltaX || e.deltaY) / cv.clientWidth * tlView().span; drawTimeline(); return;
    }
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025));
    setZoom(tl.zoom * factor, tAt(e), e);
  };
  cv.addEventListener('wheel', wheel, { passive: false });
  $('#music-lane').addEventListener('wheel', wheel, { passive: false });
  $('#tl-zoom').oninput = e => setZoom(+e.target.value);
  $('#tl-in').onclick = () => setZoom(tl.zoom * 1.6);
  $('#tl-out').onclick = () => setZoom(tl.zoom / 1.6);
  $('#tl-split').onclick = splitAtHead;
  $('#tl-cut').onclick = deleteSelected;
  $('#tl-keep').onclick = () => rangeEdit('keep');
  $('#tl-clear').onclick = () => { tl.sel = null; tl.seg = null; tl.markIn = null; drawTimeline(); };
  setupMusicLane();
}

// ------------------------------------------------------------------ faixa de música (estilo CapCut)
// clipes no tempo do VÍDEO EDITADO: {id, file: 'lib:slug'|asset, title, start, in, dur, len, vol, fade}
const M2V = out => editView() ? out : outToSrc(out);
const V2M = tv => editView() ? tv : toOutput(tv);
let musicLib = null;
const musicEls = {};
const musicClips = () => state.p.music || [];

function drawMusicLane() {
  const cv = $('#music-lane');
  if (!cv || !state.c) return;
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  g.fillStyle = '#121418'; g.fillRect(0, 0, W, H);
  const x = t => tlX(t, W);
  const clips = musicClips();
  if (!clips.length) {
    // faixa vazia: um botão claro "＋ Adicionar música" (clique em qualquer ponto da faixa)
    const label = '＋  Adicionar música';
    g.font = '600 12px Inter, sans-serif'; g.textBaseline = 'middle';
    const tw = g.measureText(label).width + 24;
    g.fillStyle = 'rgba(176,160,255,.16)'; g.strokeStyle = 'rgba(176,160,255,.55)'; g.lineWidth = 1;
    g.beginPath(); g.roundRect ? g.roundRect(8, 4, tw, H - 8, 8) : g.rect(8, 4, tw, H - 8); g.fill(); g.stroke();
    g.fillStyle = '#e4ddff'; g.fillText(label, 20, H / 2);
  }
  for (const c of clips) {
    const d = tl.dragMusic?.id === c.id ? tl.dragMusic : c;
    const a = M2V(d.start), b = editView() ? d.start + d.dur : M2V(Math.min(state.c.duration, d.start + d.dur));
    const xa = x(a), w = Math.max(6, x(b) - x(a));
    const sel = state.musicSel === c.id;
    g.fillStyle = sel ? '#4a3b86' : '#3a2f66';
    g.beginPath(); g.roundRect ? g.roundRect(xa + 1, 3, w - 2, H - 6, 6) : g.rect(xa + 1, 3, w - 2, H - 6); g.fill();
    g.strokeStyle = sel ? '#fff' : 'rgba(176,160,255,.7)'; g.lineWidth = sel ? 2 : 1; g.stroke();
    // "ondinha" decorativa
    g.fillStyle = 'rgba(200,190,255,.35)';
    for (let px = xa + 4; px < xa + w - 4; px += 3) {
      const hh = 3 + 6 * Math.abs(Math.sin(px * 0.13 + c.start)) * Math.abs(Math.cos(px * 0.031));
      g.fillRect(px, H / 2 - hh / 2, 1.5, hh);
    }
    g.fillStyle = '#efeaff'; g.font = '600 11px Inter, sans-serif'; g.textBaseline = 'middle';
    g.fillText('♫ ' + (c.title || c.file), xa + 8, H / 2, Math.max(0, w - 16));
    if (sel) {
      g.fillStyle = '#fff';
      for (const xe of [xa + 1, xa + w - 1]) { g.beginPath(); g.roundRect ? g.roundRect(xe - 3, H / 2 - 9, 6, 18, 3) : g.rect(xe - 3, H / 2 - 9, 6, 18); g.fill(); }
    }
  }
  if (editView() && tlDur() > state.c.duration + 0.05) {     // depois do fim do vídeo: escurecido
    const xe = x(state.c.duration);
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(xe, 0, W - xe, H);
    g.fillStyle = '#ff5d6c'; g.fillRect(xe - 1, 0, 2, H);
    g.fillStyle = '#c8ccd6'; g.font = '10px Inter, sans-serif'; g.textBaseline = 'top';
    g.fillText('fim do vídeo', xe + 4, 2);
  }
  state.musicBase = g.getImageData(0, 0, cv.width, cv.height);
}
function drawMusicHead(tv) {
  const cv = $('#music-lane');
  if (!cv || !state.musicBase) return;
  const g = cv.getContext('2d');
  g.putImageData(state.musicBase, 0, 0);
  g.fillStyle = '#fff';
  g.fillRect(Math.round(tlX(tv, cv.clientWidth)) - 1, 0, 2, cv.clientHeight);
}

async function loadMusicLib() {
  if (!musicLib) { try { musicLib = await api('/api/music'); } catch { musicLib = []; } }
  return musicLib;
}
function audioLen(src) {
  return new Promise(res => { const a = new Audio(); a.preload = 'metadata'; a.src = src;
    a.onloadedmetadata = () => res(a.duration || 0); a.onerror = () => res(0); });
}
const musicSrc = c => c.file.startsWith('lib:') ? `/api/music/${c.file.slice(4)}/file` : assetUrl(c.file);

function addMusicClip(file, title, len) {
  const start = Math.max(0, Math.min(state.c.duration - 1, toOutput($('#video').currentTime)));
  // a música que estiver tocando nesse ponto termina aqui; a nova vai até a próxima (ou até o fim do vídeo)
  const others = musicClips().map(c => (c.start < start && c.start + c.dur > start) ? { ...c, dur: +(start - c.start).toFixed(2) } : c);
  const nextStart = Math.min(1e9, ...others.filter(c => c.start >= start).map(c => c.start));
  const dur = Math.max(1, Math.min(len || 9999, nextStart - start, Math.max(state.c.duration - start, 1)));
  const clip = { id: uid(), file, title, start: +start.toFixed(2), in: 0, dur: +dur.toFixed(2), len: len || null, vol: 0.18, fade: 1.5 };
  state.musicSel = clip.id;
  patch({ music: [...others, clip] }).then(() => flashMusic(clip.id));
  toast(`♫ ${title} adicionada em ${fmt(start)} na faixa de música (embaixo) — arraste para mover, puxe as pontas para aparar`, false, 6000);
}
// mostra onde a música entrou: rola a timeline até ela e pisca
function flashMusic(id) {
  const c = musicClips().find(x => x.id === id);
  if (!c) return;
  const v = tlView();
  if (c.start < v.v0 || c.start > v.v1) { tl.v0 = Math.max(0, c.start - v.span * 0.1); drawTimeline(); }
  const lane = $('#music-lane');
  lane.classList.remove('flash'); void lane.offsetWidth; lane.classList.add('flash');
  lane.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function removeMusic(id) {
  state.musicSel = null;
  patch({ music: musicClips().filter(c => c.id !== id) });
  toast('Música removida');
}
function editMusic(id, changes, record = true) {
  patch({ music: musicClips().map(c => c.id === id ? { ...c, ...changes } : c) }, record);
}

function replaceMusic(id, file, title, len) {
  const c = musicClips().find(x => x.id === id);
  if (!c) return;
  const others = musicClips().filter(o => o.id !== id);
  const nextStart = Math.min(1e9, ...others.filter(o => o.start >= c.start + 0.01).map(o => o.start));
  const dur = Math.max(0.5, Math.min(len || c.dur, Math.max(c.dur, Math.min(len || c.dur, nextStart - c.start)), nextStart - c.start));
  editMusic(id, { file, title, len: len || null, in: 0, dur: +dur.toFixed(2) });
  toast(`🔁 Música trocada por “${title}”`);
}

// grupos do seletor: ⭐ favoritas e 🎬 dos vídeos aprovados (editado/publicado no kanban) no topo, depois o catálogo
function musGroups(lib) {
  const gs = [];
  const fav = lib.filter(m => m.fav), apr = lib.filter(m => m.aprovado?.length);
  // 🏆 HALL DA FAMA no topo (V015 02/11): a dos vídeos destaque primeiro, depois as que ele pôs no hall
  const hall = lib.filter(m => m.hall).sort((a, b) => (b.hall.startsWith('★') ? 1 : 0) - (a.hall.startsWith('★') ? 1 : 0));
  if (hall.length) gs.push(['🏆 Hall da fama — músicas de vídeos que funcionaram', hall]);
  if (fav.length) gs.push(['⭐ Favoritas', fav]);
  if (apr.length) gs.push(['🎬 Dos vídeos aprovados', apr]);
  for (const g of [...new Set(lib.map(m => m.group || 'Outras'))].filter(g => g !== '🎬 Dos vídeos aprovados'))
    gs.push([g, lib.filter(m => (m.group || 'Outras') === g)]);
  return gs;
}
async function openMusicPicker(replaceId = null) {
  const lib = await loadMusicLib();
  const cur = replaceId && musicClips().find(c => c.id === replaceId);
  const body = dialog(`<h3>${cur ? 'Trocar a música “' + esc(cur.title || '') + '”' : 'Música'}</h3>
    <p class="hint">▶ para ouvir · “＋ Adicionar” coloca a música a partir da agulha, na faixa de música (depois é só arrastar/aparar).
      Todas instrumentais e liberadas para uso comercial (Mixkit; Kevin MacLeod com crédito automático na exportação).</p>
    ${replaceId ? '' : `<div class="mus-ig">🔥 <b>Quer o áudio que está em alta no Instagram?</b> Ele só pode ser usado <i>dentro</i> do app
      (direitos autorais) — e é justamente lá que ajuda no alcance. Deixe a faixa de música vazia aqui, exporte, e na hora de postar
      toque em <b>“Adicionar áudio”</b> no Instagram e escolha um dos <b>em alta</b>, bem baixinho.</div>`}
    ${musGroups(lib).map(([g, items]) => `<h4 class="mus-group">${esc(g)}</h4>
      <div class="mus-list">${items.map(m => `<div class="mus-item">
      <button class="act" data-play="${m.slug}">▶</button>
      <div class="mus-txt"><b>${esc(m.title)}</b><span class="muted">${esc(m.mood)}${m.duration ? ' · ' + fmt(m.duration) : ''}${
        m.aprovado?.length ? ' · usada no ' + esc(m.aprovado.join(', ')) : ''}${m.hall ? ' · 🏆 ' + esc(m.hall) : ''}</span></div>
      <button class="mus-star mus-hall${m.hall ? ' on' : ''}" data-hall="${m.slug}" title="${m.hall ? 'Tirar do Hall da fama' : 'Pôr no Hall da fama'}">🏆</button>
      <button class="mus-star${m.fav ? ' on' : ''}" data-fav="${m.slug}" title="${m.fav ? 'Tirar das favoritas' : 'Marcar como favorita'}">${m.fav ? '★' : '☆'}</button>
      <button class="mus-add" data-use="${m.slug}">${replaceId ? '🔁 Trocar por esta' : '＋ Adicionar'}</button></div>`).join('')}</div>`).join('')}
    <div class="row" style="margin-top:12px"><button class="tool" id="mus-upload">⬆ Enviar música minha (MP3)</button></div>`);
  let player = null;
  body.addEventListener('click', async e => {
    const hl = e.target.closest('[data-hall]');
    if (hl) {                                   // 🏆 põe/tira do Hall da fama (config.json); vale em todos os vídeos
      e.stopPropagation();
      const m = lib.find(x => x.slug === hl.dataset.hall);
      if (m.hall?.startsWith('★')) return toast('Essa está no Hall porque o vídeo dela é destaque no kanban.');
      const on = !m.hall;
      await api(`/api/music/${m.slug}/hall`, { method: 'POST', json: { on } });
      m.hall = on ? 'no hall' : null;
      for (const b of $$(`[data-hall="${m.slug}"]`, body)) b.classList.toggle('on', on);
      toast(on ? `🏆 ${m.title} no Hall da fama.` : `${m.title} saiu do Hall da fama.`);
      musicLib = null;
      return;
    }
    const fv = e.target.closest('[data-fav]');
    if (fv) {                                   // ⭐ marca/desmarca (salvo no config.json); vale em todos os vídeos
      e.stopPropagation();
      const m = lib.find(x => x.slug === fv.dataset.fav); m.fav = !m.fav;
      await api(`/api/music/${m.slug}/fav`, { method: 'POST', json: { on: m.fav } });
      for (const b of $$(`[data-fav="${m.slug}"]`, body)) { b.textContent = m.fav ? '★' : '☆'; b.classList.toggle('on', m.fav); }
      toast(m.fav ? `⭐ ${m.title} nas favoritas.` : `${m.title} saiu das favoritas.`);
      musicLib = null;                          // ao reabrir, os grupos já saem reordenados
      return;
    }
    const pl = e.target.closest('[data-play]');
    if (pl) {
      const m = lib.find(x => x.slug === pl.dataset.play);
      if (player && player._slug === m.slug && !player.paused) { player.pause(); pl.textContent = '▶'; return; }
      player?.pause(); $$('[data-play]', body).forEach(b => b.textContent = '▶');
      player = new Audio(m.src); player._slug = m.slug; player.volume = 0.6; player.play(); pl.textContent = '❚❚';
      return;
    }
    const use = e.target.closest('[data-use]') || (e.target.closest('.mus-txt') && e.target.closest('.mus-item')?.querySelector('[data-use]'));
    if (use) {
      player?.pause();
      const m = lib.find(x => x.slug === use.dataset.use);
      const len = m.duration || await audioLen(m.src);
      $('#dialog').classList.add('hidden');
      if (replaceId) replaceMusic(replaceId, m.file, m.title, len); else addMusicClip(m.file, m.title, len);
    }
  });
  $('#mus-upload', body).onclick = () => pickAsset(async file => {
    player?.pause();
    $('#dialog').classList.add('hidden');
    const title = file.replace(/^[a-f0-9]{6}_/, '').replace(/\.[^.]+$/, ''), len = await audioLen(assetUrl(file));
    if (replaceId) replaceMusic(replaceId, file, title, len); else addMusicClip(file, title, len);
  }, 'audio/*');
  const obs = new MutationObserver(() => { if ($('#dialog').classList.contains('hidden')) { player?.pause(); obs.disconnect(); } });
  obs.observe($('#dialog'), { attributes: true });
}

function musicMenu(ev, c) {
  document.querySelector('.ctx-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'ctx-menu';
  m.style.left = ev.clientX + 'px'; m.style.top = ev.clientY + 'px';
  const pct = v => volDb(v);                       // dB de verdade aplicados na música (o mesmo ganho da exportação)
  m.innerHTML = `<div class="ctx-title">♫ ${esc(c.title || '')}</div>
    <div class="ctx-row">🔊 <input type="range" min="${DB_MIN}" max="0" step="0.5" value="${volToDb(c.vol ?? 0.18).toFixed(1)}"><span class="vol-val">${pct(c.vol ?? 0.18)}</span></div>
    <button data-a="swap">🔁 Trocar música</button>
    <button data-a="split">✂ Dividir a música na agulha</button>
    <button data-a="del" class="danger">🗑 Remover música <kbd>Del</kbd></button>`;
  document.body.appendChild(m);
  placeMenu(m, ev.clientX, ev.clientY);
  $('input', m).oninput = e2 => { $('.vol-val', m).textContent = pct(dbToVol(+e2.target.value)); };
  const close = () => { m.remove(); removeEventListener('mousedown', outside, true); };
  const outside = e2 => { if (!m.contains(e2.target)) close(); };
  setTimeout(() => addEventListener('mousedown', outside, true), 0);
  $('input', m).onchange = e2 => editMusic(c.id, { vol: dbToVol(+e2.target.value) });
  m.onclick = e2 => {
    const a = e2.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    close();
    if (a === 'del') removeMusic(c.id);
    if (a === 'swap') openMusicPicker(c.id);
    if (a === 'split') {
      const t = toOutput($('#video').currentTime);
      if (t <= c.start + 0.3 || t >= c.start + c.dur - 0.3) return toast('Ponha a agulha dentro da música para dividir.', true);
      const d1 = t - c.start;
      const c2 = { ...c, id: uid(), start: +t.toFixed(2), in: +(c.in + d1).toFixed(2), dur: +(c.dur - d1).toFixed(2) };
      patch({ music: musicClips().flatMap(x => x.id === c.id ? [{ ...x, dur: +d1.toFixed(2) }, c2] : [x]) });
    }
  };
}

function setupMusicLane() {
  const cv = $('#music-lane');
  const vAt = e => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(tlDur(), tlT(e.clientX - r.left, r.width))); };
  const hit = e => {
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left, W = r.width;
    for (const c of [...musicClips()].reverse()) {
      const xa = tlX(M2V(c.start), W), xb = tlX(editView() ? c.start + c.dur : M2V(Math.min(state.c.duration, c.start + c.dur)), W);
      if (px >= xa - 4 && px <= xb + 4) return { c, edge: Math.abs(px - xa) < 7 ? 'a' : Math.abs(px - xb) < 7 ? 'b' : null };
    }
    return null;
  };
  cv.addEventListener('dblclick', e => { const h = hit(e); openMusicPicker(h ? h.c.id : null); });
  cv.addEventListener('contextmenu', e => { e.preventDefault(); const h = hit(e); if (h) { state.musicSel = h.c.id; drawMusicLane(); musicMenu(e, h.c); } });
  cv.addEventListener('mousemove', e => { if (e.buttons) return; const h = hit(e); cv.style.cursor = h ? (h.edge ? 'ew-resize' : 'grab') : (musicClips().length ? 'default' : 'pointer'); });
  cv.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const h = hit(e);
    if (!h && !musicClips().length) return openMusicPicker();   // faixa vazia: um clique já abre a lista
    if (!h) {                                    // espaço vazio: move a agulha
      state.musicSel = null; tl.seg = null;
      $('#video').currentTime = V2S(vAt(e)); tick(true); drawTimeline();
      return;
    }
    const c = h.c, v0 = vAt(e), x0 = e.clientX;
    state.musicSel = c.id; tl.seg = null; tl.sel = null; selectItem('music', c.id);
    const maxLen = c.len || 1e9;
    // vizinhas: a música não pode passar por cima de outra (pode ter buraco entre elas)
    const others = musicClips().filter(o => o.id !== c.id);
    const prevEnd = Math.max(0, ...others.filter(o => o.start + o.dur <= c.start + 0.01).map(o => o.start + o.dur));
    const nextStart = Math.min(1e9, ...others.filter(o => o.start >= c.start + c.dur - 0.01).map(o => o.start));
    let moved = false;
    const move = ev => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      const d = V2M(vAt(ev)) - V2M(v0);
      let nc = { id: c.id, start: c.start, in: c.in || 0, dur: c.dur };
      if (h.edge === 'a') {                    // aparar o começo: a música começa mais adiante (ou volta)
        const dd = Math.max(-Math.min(c.start - prevEnd, c.in || 0), Math.min(c.dur - 0.5, d));
        nc = { ...nc, start: c.start + dd, in: (c.in || 0) + dd, dur: c.dur - dd };
      } else if (h.edge === 'b') {             // aparar/esticar o fim (até o fim da música ou a próxima)
        nc.dur = Math.max(0.5, Math.min(maxLen - (c.in || 0), nextStart - c.start, c.dur + d));
      } else {                                 // mover entre as vizinhas
        nc.start = Math.max(prevEnd, Math.min(nextStart - c.dur, c.start + d));
      }
      tl.dragMusic = nc;
      drawMusicLane(); drawMusicHead(S2V($('#video').currentTime));
    };
    const up = () => {
      removeEventListener('mousemove', move); removeEventListener('mouseup', up);
      const nc = tl.dragMusic; tl.dragMusic = null;
      if (moved && nc) editMusic(c.id, { start: +nc.start.toFixed(2), in: +nc.in.toFixed(2), dur: +nc.dur.toFixed(2) });
      else drawTimeline();
    };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  });
  $('#tl-add-music').onclick = () => openMusicPicker();
  $('#tl-add-gs').onclick = addCornerAtHead;
}

// prévia: a música toca junto, em 1x (mesmo com o vídeo acelerado), no ponto certo
function syncMusic(out, playing) {
  const sp = +state.c.settings.speed || 1;
  // fim estendido (end_hold): a voz some logo depois da última palavra, igual ao render
  const hold = +state.c.settings.end_hold || 0.6, vEl = $('#video');
  if (vEl && hold > 0.8) {
    if (state._lwOut == null || state._lwKey !== state.c) {
      state._lwKey = state.c;
      const lw = state.p.words.filter(w => !w.deleted && (w.w || '').trim()).reduce((m, w) => Math.max(m, w.end), 0);
      state._lwOut = toOutput(lw);
    }
    const k = (out - (state._lwOut + 0.12)) / 0.3;
    vEl.volume = Math.max(0, Math.min(1, 1 - k));
  } else if (vEl && vEl.volume !== 1) vEl.volume = 1;
  const live = new Set();
  for (const c of musicClips()) {
    const inside = out >= c.start && out < c.start + c.dur;
    let el = musicEls[c.id];
    if (!inside || !playing) { if (el && !el.paused) el.pause(); continue; }
    live.add(c.id);
    if (!el) { el = musicEls[c.id] = new Audio(musicSrc(c)); el.preload = 'auto'; }
    const fadeIn = Math.min(1, (out - c.start) / sp / 0.6), fadeOut = Math.min(1, (c.start + c.dur - out) / sp / (c.fade || 1));
    const base = Math.max(0, Math.min(1, (c.vol ?? 0.18) * 1.6 * Math.min(fadeIn, fadeOut)));
    // faixa mais curta que o vídeo: recomeça com crossfade de 3 s (igual à exportação, music.LOOP_X) — duas "cópias"
    // alternadas (par/ímpar) tocando a faixa desde `in`
    const X = 3, in0 = c.in || 0, span = (el.duration || 0) - in0, r = (out - c.start) / sp;
    const plays = [];                                    // [elemento, posição, ganho]
    if (span > X * 3 && r > span - X) {
      const T = span - X, i = Math.floor(r / T);
      const elB = musicEls[c.id + '#b'] || (musicEls[c.id + '#b'] = Object.assign(new Audio(musicSrc(c)), { preload: 'auto' }));
      const pick = q => (q % 2 ? elB : el);
      const li = r - i * T;                             // instância i (entrando)
      plays.push([pick(i), in0 + li, i > 0 ? Math.min(1, li / X) : 1]);
      const lp = r - (i - 1) * T;                       // instância i-1 (saindo)
      if (i > 0 && lp < span) plays.push([pick(i - 1), in0 + lp, Math.max(0, (span - lp) / X)]);
      live.add(c.id + '#b');
    } else plays.push([el, r + in0, 1]);
    for (const [e, pos, g] of plays) {
      e.volume = Math.max(0, Math.min(1, base * g));
      if (e.paused) { e.currentTime = pos; e.play().catch(() => {}); }
      else if (Math.abs(e.currentTime - pos) > 0.3) e.currentTime = pos;
    }
    for (const e of [el, musicEls[c.id + '#b']]) if (e && !plays.some(x => x[0] === e) && !e.paused) e.pause();
  }
  for (const id in musicEls) if (!live.has(id) && !musicEls[id].paused) musicEls[id].pause();
}

// ------------------------------------------------------------------ efeitos sonoros (seletor)
function openSfxPicker(o, w0) {
  const lib = state.status.sfx.filter(s => !s.hidden);
  const cats = [...new Set(lib.map(s => s.cat))];
  const isNew = !o;
  if (isNew) o = { sfx: null };
  const body = dialog(`<h3>${isNew ? 'Acrescentar som em “' + esc(state.p.words[w0]?.w || '') + '”' : 'Efeito sonoro'}</h3><p class="hint">Clique no ▶ para ouvir · clique no nome para usar.
      Sons livres para uso comercial (Mixkit / Freesound CC0). Para usar os seus, coloque arquivos na pasta <code>sfx/</code>.</p>
    <div class="sfx-grid">${cats.map(c => `<div class="sfx-cat"><h4>${esc(c)}</h4><div class="opts">${lib.filter(s => s.cat === c).map(s =>
      `<div class="sfx-opt ${s.name === o.sfx ? 'on' : ''}" data-n="${esc(s.name)}" title="${esc(s.desc)}"><span class="pl" data-play="${esc(s.name)}">▶</span>${esc(s.desc.split(' — ')[0])}</div>`).join('')}</div></div>`).join('')}</div>
    ${isNew ? '' : '<div class="row" style="margin-top:12px"><button class="tool" id="sfx-remove">Remover este som</button></div>'}`);
  body.addEventListener('click', e => {
    const pl = e.target.closest('[data-play]');
    if (pl) { e.stopPropagation(); return playSfx(pl.dataset.play); }
    const opt = e.target.closest('[data-n]');
    if (!opt) return;
    if (isNew) { o.id = uid(); patch({ overlays: [...state.p.overlays, { id: o.id, type: 'sfx', sfx: opt.dataset.n, w0, w1: w0 }] }); toast('Som acrescentado'); }
    else editOverlay(o.id, { sfx: opt.dataset.n });
    playSfx(opt.dataset.n); $('#dialog').classList.add('hidden');
  });
  if (!isNew) $('#sfx-remove', body).onclick = () => { removeOverlay(o.id); $('#dialog').classList.add('hidden'); };
}

// ------------------------------------------------------------------ trilha de trechos (estilo CapCut)
let seqKnown = new Set();
function renderSeqbar() {
  const bar = $('#seqbar');
  if (!bar || !state.c) return;
  const cuts = state.c.cuts, js = joins();
  const W = state.p.words, del = new Set(state.p.deleted);
  const key = s => s.start.toFixed(2);
  bar.innerHTML = cuts.map((s, k) => {
    const words = W.filter(w => !del.has(w.i) && w.w && w.start >= s.start - 0.05 && w.end <= s.end + 0.05).slice(0, 4).map(w => w.w).join(' ');
    const j = js.find(x => x.k === k);
    const chip = k ? `<button class="sq-join ${j?.tr ? 'on' : ''}" data-j="${k}" title="${j?.tr ? 'Transição: ' + esc(trName(j.tr.type === 'flash' ? 'branco' : j.tr.style)) : 'Corte seco — clique para pôr uma transição'}">◆</button>` : '';
    const born = seqKnown.size && !seqKnown.has(key(s)) ? ' born' : '';
    return chip + `<div class="sq-clip${born}" data-k="${k}" style="flex-grow:${(s.end - s.start).toFixed(2)}" title="Trecho ${k + 1} · ${(s.end - s.start).toFixed(1)}s — arraste para mudar a ordem">
      <b>${k + 1}</b><span>${esc(words)}</span></div>`;
  }).join('');
  seqKnown = new Set(cuts.map(key));
  $('#seq-reset').classList.toggle('hidden', !(state.p.order || []).length);
}

function setupSeqbar() {
  const bar = $('#seqbar');
  bar.addEventListener('click', e => {
    const jb = e.target.closest('[data-j]');
    if (jb) { const j = joins().find(x => x.k === +jb.dataset.j); if (j) openTransitionPicker(j); }
  });
  bar.addEventListener('contextmenu', e => {
    const clip = e.target.closest('.sq-clip'); if (!clip) return;
    e.preventDefault();
    const sg = state.c.cuts[+clip.dataset.k];
    tl.seg = [sg.start, sg.end]; drawTimeline();
    clipMenu(e, sg);
  });
  bar.addEventListener('pointerdown', e => {
    const clip = e.target.closest('.sq-clip');
    if (!clip || e.button !== 0) return;
    const k = +clip.dataset.k, x0 = e.clientX;
    const clips = $$('.sq-clip', bar);
    let dragging = false, target = k;
    const mark = document.createElement('div'); mark.className = 'sq-drop';
    const move = ev => {
      const dx = ev.clientX - x0;
      if (!dragging && Math.abs(dx) < 6) return;
      if (!dragging) { dragging = true; clip.classList.add('dragging'); bar.appendChild(mark); }
      clip.style.transform = `translateX(${dx}px)`;
      // posição de soltura = entre quais blocos o ponteiro está
      target = clips.filter(c => c !== clip).reduce((n, c) => { const r = c.getBoundingClientRect(); return ev.clientX > r.left + r.width / 2 ? n + 1 : n; }, 0);
      const others = clips.filter(c => c !== clip), br = bar.getBoundingClientRect();
      const ref = others[target] ? others[target].getBoundingClientRect().left : others.at(-1).getBoundingClientRect().right + 2;
      mark.style.left = (ref - br.left + bar.scrollLeft - 2) + 'px';
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      mark.remove();
      if (!dragging) {                     // clique: seleciona o trecho na timeline e vai para ele
        const s = state.c.cuts[k];
        tl.seg = [s.start, s.end];
        $('#video').currentTime = s.start; tick(true); drawTimeline();
        return;
      }
      clip.classList.remove('dragging'); clip.style.transform = '';
      if (target === k) return;
      const arr = [...state.c.cuts];
      const [mv] = arr.splice(k, 1);
      arr.splice(target, 0, mv);
      patch({ order: arr.map(s => +((s.start + s.end) / 2).toFixed(3)) });
      toast(`Trecho ${k + 1} movido para a posição ${target + 1}`);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  $('#seq-reset').onclick = () => { patch({ order: [] }); toast('Ordem original'); };
  // trilha de trechos (texto de cada pedaço): recolhida por padrão, abre no botão
  const setSeq = open => {
    $('.seq-wrap').classList.toggle('collapsed', !open);
    $('#seq-toggle').textContent = open ? '▾ Trechos' : '▸ Trechos';
    try { localStorage.setItem('seqOpen', open ? '1' : '0'); } catch {}
  };
  let seqOpen = false;
  try { seqOpen = localStorage.getItem('seqOpen') === '1'; } catch {}
  setSeq(seqOpen);
  $('#seq-toggle').onclick = () => setSeq($('.seq-wrap').classList.contains('collapsed'));
  $('#tl-add-sfx').onclick = () => openSfxPicker(null, wordAtHead());
  $('#tl-add-tr').onclick = () => {
    const js = joins();
    if (!js.length) return toast('Ainda não há cortes entre trechos', true);
    const t = $('#video').currentTime;
    openTransitionPicker(js.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  };
}

// ------------------------------------------------------------------ sons na timeline
// faixa de cima da timeline (estilo CapCut, acima do vídeo principal): blocos arrastáveis
const LANE_TYPES = {
  greenscreen: { color: 'rgba(62,207,142,.85)', ink: '#06241a', label: () => '🟩 você no canto' },
  media: { color: 'rgba(240,145,107,.9)', ink: '#2a1208', label: o => '▣ ' + (o.file || o.desc || 'B-roll').replace(/^[a-z0-9]{2,6}_/, '').replace(/\.[^.]+$/, '') },
  motion: { color: 'rgba(176,160,255,.9)', ink: '#1b1438', label: o => '✦ ' + (o.params?.icon || o.template || 'animação') },
};
const sfxT = o => (state.p.words[o.w0]?.start ?? 0) + (+o.offset || 0);       // momento do som (no original)
const sfxLead = name => +(state.status?.sfx?.find(x => x.name === name)?.lead || 0);
function moveSfx(o, t) {
  // ancora na palavra que está tocando naquele instante e guarda o ajuste fino (s) em `offset`
  const W = state.p.words, del = new Set(state.p.deleted);
  let w0 = -1;
  for (let i = 0; i < W.length; i++) if (!del.has(W[i].i) && W[i].w && W[i].start <= t + 0.001) w0 = i;
  if (w0 < 0) w0 = W.findIndex(w => !del.has(w.i) && w.w);
  const offset = +(t - W[w0].start).toFixed(3);
  patch({ overlays: state.p.overlays.map(x => x.id === o.id ? { ...x, w0, w1: w0, offset, auto: false } : x) });
  toast(`Som movido para ${fmt(t)}${sfxLead(o.sfx) > 0.3 ? ' (é onde ele termina de subir)' : ''}`);
}

// ------------------------------------------------------------------ transições entre trechos
const TR_STYLES = [
  { id: '', name: 'Nenhuma', desc: 'corte seco' },
  { id: 'leak', name: 'Luz', desc: 'film burn quente → creme (da referência)' },
  { id: 'branco', name: 'Branco', desc: 'mergulho rápido no creme' },
  { id: 'escuro', name: 'Escuro', desc: 'mergulho rápido no ônix' },
  { id: 'desfoque', name: 'Desfoque', desc: 'desfoca e volta' },
];
const trName = st => TR_STYLES.find(x => x.id === st)?.name || st;

function wordAtTime(t) {
  const W = state.p.words, del = new Set(state.p.deleted);
  const i = W.findIndex(w => w.end > t && !del.has(w.i));
  return i < 0 ? W.length - 1 : i;
}
// junções que aceitam transição: cortes reais e o corte do hook (calculadas no servidor)
function joins() {
  if (!state.c) return [];
  const W = state.p.words, cuts = state.c.cuts;
  return (state.c.joins || []).map(j => {
    const tr = state.p.overlays.find(o => (o.type === 'transition' || o.type === 'flash') && W[o.w0] &&
      Math.abs(W[o.w0].start - j.t) < 0.8 && W[o.w0].start - j.t > -0.8);
    const k = cuts.findIndex(c => Math.abs(c.start - j.t) < 0.01);
    return { k: k > 0 ? k : null, t: j.t, out: j.out, kind: j.kind, w0: j.w, tr };
  });
}

function outToSrc(out) {
  const segs = state.c.segments;
  if (!segs.length) return 0;
  for (const p of segs) if (out >= p.out && out < p.out + (p.end - p.start)) return p.start + (out - p.out);
  if (out <= 0) return segs[0].start;
  const last = segs[segs.length - 1];                     // depois do fim: fim do último pedaço
  return last.end - 0.001;
}

function setJoinTransition(j, style) {
  let ovs = state.p.overlays.filter(o => o !== j.tr && !(j.tr && o.id === j.tr.id));
  if (style) ovs = [...ovs, { id: uid(), type: 'transition', style, w0: j.w0, w1: j.w0 }];
  return ovs;
}

function previewJoin(j) {
  const v = $('#video');
  v.currentTime = outToSrc(Math.max(0, j.out - 0.8));
  v.play().catch(() => {});
}

function openTransitionPicker(j) {
  const cur = j.tr ? (j.tr.type === 'flash' ? 'branco' : j.tr.style) : '';
  const body = dialog(`<h3>Transição neste corte</h3>
    <p class="hint">${j.kind === 'hook' ? 'Corte do fim do hook' : `Entre o trecho ${j.k} e o ${j.k + 1}`} · a prévia toca sozinha ao escolher.</p>
    <div class="tr-grid">${TR_STYLES.map(x => `<button class="tr-opt ${x.id === cur ? 'on' : ''}" data-st="${x.id}">
      <span class="tr-sw tr-${x.id || 'none'}"></span><b>${x.name}</b><small>${x.desc}</small></button>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="tool" id="tr-all">Usar a escolhida em TODOS os cortes</button></div>`);
  let chosen = cur;
  body.addEventListener('click', async e => {
    const b = e.target.closest('[data-st]');
    if (!b) return;
    chosen = b.dataset.st;
    $$('.tr-opt', body).forEach(x => x.classList.toggle('on', x === b));
    await patch({ overlays: setJoinTransition(j, chosen) });
    const nj = joins().find(x => Math.abs(x.t - j.t) < 0.01);
    if (nj) { Object.assign(j, nj); previewJoin(nj); }
  });
  $('#tr-all', body).onclick = async () => {
    let ovs = state.p.overlays;
    for (const jj of joins()) {
      ovs = ovs.filter(o => !(jj.tr && o.id === jj.tr.id));
      if (chosen) ovs = [...ovs, { id: uid(), type: 'transition', style: chosen, w0: jj.w0, w1: jj.w0 }];
    }
    await patch({ overlays: ovs });
    $('#dialog').classList.add('hidden');
    toast(chosen ? `${trName(chosen)} em todos os ${joins().length} cortes` : 'Todas as transições removidas');
  };
}

// ------------------------------------------------------------------ fundo (cenário)
let bgList = null;
async function renderScenes() {
  const box = $('#bg-scenes');
  if (!box || !state.p) return;
  if (!bgList) { try { bgList = await api('/api/backgrounds'); } catch { bgList = []; } }
  const cur = state.p.settings.bg_scene || 'none';
  const card = (id, name, desc, img) => `<button class="bg-card${cur === id ? ' on' : ''}" data-scene="${esc(id)}" title="${esc(desc)}">
    ${img ? `<img src="${esc(img)}" loading="lazy" alt="">` : `<span class="bg-ph">${id === 'none' ? '◻' : '＋'}</span>`}<b>${esc(name)}</b></button>`;
  const html = card('none', 'Original', 'O fundo como foi gravado') +
    bgList.map(b => card(b.slug, b.name, b.desc, b.thumb)).join('') +
    (cur.startsWith('file:') ? card(cur, 'Sua imagem', cur.slice(5), assetUrl(cur.slice(5))) : '') +
    card('upload', 'Usar imagem minha', 'Uma foto sua do ambiente (de preferência vertical)', null);
  if (box._h !== html) { box.innerHTML = html; box._h = html; }
}

// carregando EM CIMA do vídeo: bolinha girando + porcentagem + o que está acontecendo
function showBusy(on, title, pct, msg) {
  const el = $('#busy');
  el.classList.toggle('hidden', !on);
  if (!on) return;
  if (title) $('#busy-title').textContent = title;
  const p = Math.max(0, Math.min(1, pct || 0));
  $('#busy-pct').textContent = Math.round(p * 100) + '%';
  $('#busy-arc').style.strokeDashoffset = (119.4 * (1 - p)).toFixed(1);
  $('#busy-msg').textContent = (msg || '').replace(/\s*\d+%$/, '');
}

async function followJob(jobId, title, done) {
  // o aviso de progresso pertence ao vídeo que pediu: trocou de vídeo, ele some (o trabalho continua por trás)
  const pid = state.p?.id, here = () => state.p?.id === pid && !$('#editor').classList.contains('hidden');
  showBusy(true, title, 0, '');
  try {
    await waitJob(jobId, j => { if (here()) showBusy(true, title, j.progress, j.message); else showBusy(false); });
    if (state.p?.id !== pid) return;
    const p = await api(`/api/projects/${pid}`);
    applyServer(p);
    done && done(p);
  } catch (e) { if (here()) toast(e.message, true, 9000); }
  finally { if (here() || state.p?.id !== pid) showBusy(false); }
}
// recorta você do fundo (uma vez por vídeo) — a tela verde aparece recortada já na prévia
async function ensureCutout() {
  if (state.p.cutout) return;
  try {
    const job = await api(`/api/projects/${state.p.id}/cutout`, { method: 'POST' });
    await followJob(job.id, 'Recortando você do fundo…', () => toast('✓ Recorte pronto: a prévia já mostra você recortado no canto'));
  } catch (e) { toast(e.message, true); }
}

async function followBgJob(jobId, scene) {
  const st = $('#bg-status');
  state.bgBusy = true; $('#bg-scenes').classList.add('locked');
  const first = !state.p.bg_ready;
  showBusy(true, scene === 'none' ? 'Voltando ao fundo original…' : 'Trocando o fundo…', 0, '');
  try {
    await waitJob(jobId, j => {
      showBusy(true, null, j.progress, j.message);
      st.textContent = j.message ? '⏳ ' + j.message : '';
    });
    // terminou: mostra o fundo novo SOZINHO (sem precisar clicar de novo)
    const v = $('#video'), t = v.currentTime;
    const p = await api(`/api/projects/${state.p.id}`);
    applyServer(p);
    v.src = mediaUrl(p.preview || p.source.file) + `?t=${Date.now()}`;
    v.addEventListener('loadedmetadata', () => { v.currentTime = t; tick(true); }, { once: true });
    st.textContent = (p.settings.bg_scene || 'none') === 'none' ? 'Fundo original.' : '✓ Cenário aplicado.';
  } catch (e) { st.textContent = ''; toast(e.message, true, 9000); }
  finally { state.bgBusy = false; $('#bg-scenes').classList.remove('locked'); showBusy(false); }
}

async function setScene(scene) {
  if (state.bgBusy) {                     // já processando: só troca a escolha (o mesmo processamento usa ela)
    await api(`/api/projects/${state.p.id}/background`, { method: 'POST', json: { scene } });
    state.p.settings.bg_scene = scene; renderScenes();
    return;
  }
  if (scene === 'none') {                 // voltar ao original é instantâneo
    await api(`/api/projects/${state.p.id}/background`, { method: 'POST', json: { scene } });
    const p = await api(`/api/projects/${state.p.id}`);
    const v = $('#video'), t = v.currentTime;
    applyServer(p);
    v.src = mediaUrl(p.preview || p.source.file) + `?t=${Date.now()}`;
    v.addEventListener('loadedmetadata', () => { v.currentTime = t; tick(true); }, { once: true });
    $('#bg-status').textContent = 'Fundo original.';
    return;
  }
  try {
    const job = await api(`/api/projects/${state.p.id}/background`, { method: 'POST', json: { scene } });
    state.p.settings.bg_scene = scene; renderScenes();
    await followBgJob(job.id, scene);
  } catch (e) { toast(e.message, true, 9000); }
}

// ------------------------------------------------------------------ biblioteca: sons e transições
const LIB_TR = ['leak', 'desfoque', 'escuro', 'branco'];
const libUi = { cat: '', q: '' };

function renderLibrary() {
  const s = state.c.settings, lib = (state.status.sfx || []).filter(x => !x.hidden);
  const hs = $('#set-hook-sfx');
  hs.innerHTML = '<option value="none">Nenhum</option>' + lib.map(x =>
    `<option value="${esc(x.name)}">${esc(x.desc.split(' — ')[0])} · ${esc(x.cat)}</option>`).join('');
  hs.value = s.hook_sfx || 'reverse_expectativa';
  $$('#set-hook-tr button').forEach(b => b.classList.toggle('on', b.dataset.v === (s.hook_transition || 'leak')));
  $('#lib-tr').innerHTML = LIB_TR.map(id => { const t = TR_STYLES.find(x => x.id === id);
    return `<button class="tr-tile" data-tr="${id}"><span class="tr-sw tr-${id}"></span>
      <b>${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`; }).join('');
  const cats = [...new Set(lib.map(x => x.cat))];
  $('#sfx-cats').innerHTML = ['', ...cats].map(c => `<button class="snd-chip ${libUi.cat === c ? 'on' : ''}" data-cat="${esc(c)}">${c ? esc(c) : 'Todos'}</button>`).join('');
  renderSfxList();
}

function renderSfxList() {
  const lib = (state.status.sfx || []).filter(x => !x.hidden), q = libUi.q.trim().toLowerCase();
  const items = lib.filter(x => (!libUi.cat || x.cat === libUi.cat) && (!q || (x.desc + ' ' + x.cat + ' ' + x.name).toLowerCase().includes(q)));
  $('#lib-sfx').innerHTML = items.map(x => {
    const [name, ...rest] = x.desc.split(' — ');
    return `<div class="snd-item" data-play="${esc(x.name)}">
      <span class="snd-play sm">▶</span>
      <div class="snd-lbl">${esc(name)}<small>${rest.length ? esc(rest.join(' — ')) : esc(x.cat)}</small></div>
      <button class="snd-add" data-add="${esc(x.name)}" title="Inserir onde a agulha está">＋</button></div>`;
  }).join('') || '<p class="snd-hint">Nenhum som encontrado.</p>';
}

function setupLibrary() {
  $('#tab-sons').addEventListener('click', e => {
    const add = e.target.closest('[data-add]');
    if (add) { const w = wordAtHead(); playSfx(add.dataset.add); toast('Som inserido na agulha'); return addOverlay({ type: 'sfx', sfx: add.dataset.add, w0: w, w1: w }); }
    const pl = e.target.closest('[data-play]');
    if (pl) {
      playSfx(pl.dataset.play);
      pl.classList.add('playing'); setTimeout(() => pl.classList.remove('playing'), 900);
      return;
    }
    const cat = e.target.closest('[data-cat]');
    if (cat) { libUi.cat = cat.dataset.cat; $$('#sfx-cats .snd-chip').forEach(b => b.classList.toggle('on', b === cat)); return renderSfxList(); }
    const tr = e.target.closest('[data-tr]');
    if (tr) {
      // transição só existe num corte: vai para o corte mais perto da agulha
      const out = toOutput($('#video').currentTime);
      const j = joins().reduce((a, b) => (!a || Math.abs(b.out - out) < Math.abs(a.out - out) ? b : a), null);
      if (!j) return toast('Este vídeo ainda não tem cortes: divida (S) para criar um', true);
      patch({ overlays: setJoinTransition(j, tr.dataset.tr) }).then(() => {
        const nj = joins().find(x => Math.abs(x.t - j.t) < 0.01);
        if (nj) previewJoin(nj);
      });
      toast(`${trName(tr.dataset.tr)} no corte de ${fmt(j.out / (+state.c.settings.speed || 1))}`);
      return;
    }
    const ht = e.target.closest('#set-hook-tr [data-v]');
    if (ht) {
      const v = ht.dataset.v;
      $$('#set-hook-tr button').forEach(b => b.classList.toggle('on', b === ht));
      const ovs = state.p.overlays.filter(o => !(o.type === 'transition' && o.reason === 'pós-hook' && v === 'none'));
      patch({ settings: { hook_transition: v }, overlays: ovs });
    }
  });
  $('#sfx-q').oninput = e => { libUi.q = e.target.value; renderSfxList(); };
  $('#play-hook-sfx').onclick = e => { e.preventDefault(); const v = $('#set-hook-sfx').value; if (v !== 'none') playSfx(v); };
  // muda a escolha e já troca no vídeo aberto (o que o plano automático colocou no pós-hook)
  $('#set-hook-sfx').onchange = e => {
    const v = e.target.value;
    if (v !== 'none') playSfx(v);
    const ovs = state.p.overlays.filter(o => !(o.type === 'sfx' && o.reason === 'expectativa pós-hook' && v === 'none'))
      .map(o => o.type === 'sfx' && o.reason === 'expectativa pós-hook' ? { ...o, sfx: v } : o);
    patch({ settings: { hook_sfx: v }, overlays: ovs });
  };
}

// ------------------------------------------------------------------ cor automática na prévia
async function updateGradePreview() {
  // Prévia de cor só com filtros CSS (acelerados pela placa de vídeo). Filtros SVG sobre o vídeo
  // pesavam tanto (principalmente com zoom) que travavam a reprodução. A cor exata sai na exportação.
  const s = state.c.settings;
  $('#grade-svg')?.remove();
  state.gradeCss = '';
  if (s.grade === 'auto') {
    try {
      const g = await api(`/api/projects/${state.p.id}/grade`);
      if (g.gains) {
        const stretch = 1 / Math.max(0.5, g.white - g.black);
        const bright = 1 + (g.gamma - 1) * 0.45 + g.black * 0.5;
        const contrast = (g.contrast || 1) * (1 + (stretch - 1) * 0.6);
        const warm = Math.max(0, g.gains[0] - g.gains[2]);   // ganho maior no vermelho = aquecer
        state.gradeCss = `brightness(${bright.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${g.saturation})` +
          (warm > 0.01 ? ` sepia(${Math.min(0.2, warm * 1.5).toFixed(3)})` : '');
      }
    } catch {}
  }
  layoutFrame();
}

// ------------------------------------------------------------------ exportação
async function exportVideo() {
  $('#video').pause();
  const pend = state.p.overlays.filter(o => o.type === 'media' && !o.file).length;
  if (pend && !confirm(`${pend} B-roll(s) ainda sem material serão ignorados. Exportar mesmo assim?`)) return;
  $('#modal').classList.remove('hidden');
  $('#modal-title').textContent = 'Exportando…';
  $('#exp-bar').style.width = '0%';
  $('#exp-msg').textContent = '';
  $('#exp-result').innerHTML = '';
  try {
    const job = await api(`/api/projects/${state.p.id}/render`, { method: 'POST' });
    const j = await waitJob(job.id, j => {
      $('#exp-bar').style.width = (j.progress * 100) + '%';
      $('#exp-msg').textContent = `${j.message || ''} ${Math.round(j.progress * 100)}%`;
    });
    $('#modal-title').textContent = 'Pronto! 🎉';
    $('#exp-msg').textContent = j.result.file;
    $('#exp-result').innerHTML = `<video controls src="${j.result.url}"></video>
      <div class="exp-actions"><a class="exp-download" href="${j.result.url}" download="${esc(j.result.file)}">⬇ Baixar MP4</a>
      ${j.result.credits ? `<a class="exp-credits" href="${j.result.credits}" target="_blank">ver créditos dos materiais</a>` : ''}</div>
      ${j.result.drive ? `<p class="exp-drive">✓ Também salvo no Google Drive: <b>${esc(j.result.drive.split('/').slice(-3).join(' / '))}</b></p>` : ''}`;
  } catch (e) {
    $('#modal-title').textContent = 'Erro na exportação';
    $('#exp-msg').textContent = e.message;
  }
}

// ------------------------------------------------------------------ eventos gerais
function setup() {
  setupDrop();
  setupTranscript();
  setupStyle();
  setupTimeline();
  setupCaptionEditing();
  const help = () => dialog(`<h3>Como funciona</h3><div class="help-list">
    <h4>Timeline</h4>
    <div><b>Régua</b> (a faixa fina com os tempos, em cima de tudo): clique ou arraste ali para mover <b>só a agulha</b> — nada é selecionado nem arrastado sem querer.</div>
    <div><b>Arrastar</b> (ou pegar a alça branca no topo) move a agulha.</div>
    <div><b>Clique num trecho verde</b> seleciona; arraste as <b>alças brancas</b> das bordas para estender/encurtar. <kbd>Delete</kbd> corta o trecho.</div>
    <div><kbd>shift</kbd> + arrastar seleciona um intervalo · <kbd>X</kbd> corta · <kbd>R</kbd> restaura · <kbd>I</kbd>/<kbd>O</kbd> marcam início/fim.</div>
    <div><b>Rolar o mouse</b> = zoom no cursor · <kbd>shift</kbd> + rolar = andar · <kbd>V</kbd> liga/desliga “Ver cortes”.</div>
    <h4>Texto e legenda</h4>
    <div>Na transcrição: clique numa palavra para ir até ela · <b>clique duplo</b> (ou ligue <b>✎ Editar texto</b> e dê um clique) para corrigir.</div>
    <div>No vídeo pausado: <b>clique numa palavra da legenda</b> e corrija ali mesmo. <kbd>Enter</kbd> salva, <kbd>Esc</kbd> cancela.</div>
    <div>Selecione palavras na transcrição para cortar, transformar em <b>★ destaque</b> etc. Palavras com sublinhado ondulado = a transcrição ficou em dúvida.</div>
    <h4>Geral</h4>
    <div><kbd>espaço</kbd> toca/pausa · <kbd>⌘Z</kbd> desfaz · ⛶ amplia o vídeo · » recolhe o painel.</div></div>`);
  $('#help-btn').onclick = help;
  $$('[data-help]').forEach(b => b.onclick = help);
  $('#edit-mode').onclick = () => {
    state.editMode = !state.editMode;
    $('#edit-mode').classList.toggle('on', state.editMode);
    $('#transcript').classList.toggle('editing', state.editMode);
    toast(state.editMode ? 'Modo edição: clique numa palavra para corrigir' : 'Modo edição desligado');
  };
  $('#fullscreen').onclick = () => {
    const st = $('.stage');
    if (document.fullscreenElement) document.exitFullscreen(); else st.requestFullscreen?.();
  };
  // tela cheia: voltar/avançar, barra de posição e tocar/pausar (somem sozinhos tocando com o mouse parado)
  $('#fs-back').onclick = () => nudge(-5);
  $('#fs-fwd').onclick = () => nudge(5);
  $('#fs-play').onclick = togglePlay;
  $('#fs-exit').onclick = () => document.exitFullscreen?.();
  $('#fs-seek').oninput = e => {
    const v = $('#video'), x = +e.target.value;
    v.currentTime = state.showCuts ? x : outToSrc(x); tick(true);
  };
  // foco nunca fica preso nos controles (senão o espaço apertaria o botão E tocaria/pausaria)
  $('#fs-seek').addEventListener('pointerdown', () => { tl.fsDrag = true; });
  addEventListener('pointerup', () => { if (tl.fsDrag) { tl.fsDrag = false; $('#fs-seek').blur(); } });
  $$('#fs-bar button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
  let fsIdle = null;
  const fsWake = () => {
    const st = $('.stage'); st.classList.remove('fs-idle'); clearTimeout(fsIdle);
    fsIdle = setTimeout(() => { if (!$('#video').paused && !$('#fs-bar').matches(':hover')) st.classList.add('fs-idle'); }, 2500);
  };
  $('.stage').addEventListener('mousemove', fsWake);
  $('#video').addEventListener('pause', fsWake);
  $('#video').addEventListener('play', fsWake);
  document.addEventListener('fullscreenchange', () => {
    for (const ms of [0, 80, 250]) setTimeout(() => { layoutFrame(); drawTimeline(); tick(true); }, ms);
  });
  const setSide = collapsed => {
    document.body.classList.toggle('side-collapsed', collapsed);
    $('#side-open').classList.toggle('hidden', !collapsed);
    try { localStorage.setItem('sideCollapsed', collapsed ? '1' : ''); } catch {}
    setTimeout(() => { layoutFrame(); drawTimeline(); }, 30);
  };
  $('#side-close').onclick = () => setSide(true);
  $('#side-open').onclick = () => setSide(false);
  // atalho: abre o painel na aba Estilo, direto na seção de fundo
  $('#open-bg').onclick = () => {
    setSide(false);
    document.querySelector('.tabs [data-tab="estilo"]').click();
    setTimeout(() => { const el = $('#bg-scenes'); el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('flash-hint'); setTimeout(() => el.classList.remove('flash-hint'), 1400); }, 120);
  };
  try { if (localStorage.getItem('sideCollapsed')) setSide(true); } catch {}
  $('#vocab').onchange = async e => { await api('/api/vocab', { method: 'PUT', json: { text: e.target.value } }); toast('Vocabulário salvo'); };
  renderSteps();
  setupRefs();
  setupRoteiros();
  $$('.back-home').forEach(b => b.onclick = loadHome);
  $('#fmt-create').onclick = async () => {
    const name = $('#fmt-name').value.trim(); if (!name) return toast('Dê um nome ao formato', true);
    const f = await api('/api/formatos', { method: 'POST', json: { name } });
    $('#fmt-name').value = '';
    await loadFormatos();
    addReferences(f.slug);
  };
  $('#back').onclick = () => { $('#video').pause(); loadHome(); };
  $('#play').onclick = togglePlay;
  $('#show-cuts').onclick = toggleShowCuts;
  $('#frame').addEventListener('click', e => { if (obs.mode || obs.justDrew || e.target.closest('#obs-compose')) { obs.justDrew = false; return; } togglePlay(); });
  $('#undo').onclick = undo;
  $('#redo').onclick = redo;
  $('#export').onclick = exportVideo;
  $('#modal-close').onclick = () => { $('#modal').classList.add('hidden'); $('#exp-result').innerHTML = ''; };
  $('#pname').onchange = e => patch({ name: e.target.value }, false);
  $$('.tabs button[data-tab]').forEach(b => b.onclick = () => {
    $$('.tabs button[data-tab]').forEach(x => x.classList.toggle('on', x === b));
    $$('.tab').forEach(t => t.classList.toggle('hidden', t.id !== 'tab-' + b.dataset.tab));
  });
  $('#btn-autocut').onclick = async () => {
    state.history.push(snapshot());
    applyServer(await api(`/api/projects/${state.p.id}/autocut`, { method: 'POST', json: {} }));
    toast(`Hesitações cortadas · pausas acima de ${state.c.settings.max_pause}s removidas`);
  };
  $('#btn-clean').onclick = e => runJob(e.currentTarget, 'plan', { engine: $('#plan-engine').value }, r => `${r.cuts} trechos cortados (passe o mouse nas palavras roxas para ver o motivo) · plano atualizado`);
  $('#btn-restore-all').onclick = () => patch({ deleted: [], manual: [] });
  $('#btn-reprocess').onclick = e => {
    if (!confirm('Transcrever de novo com o motor mais preciso? Os cortes e destaques serão refeitos (suas correções de texto neste vídeo se perdem).')) return;
    runJob(e.currentTarget, 'reprocess', {}, r => `Transcrição refeita: ${r.words} palavras`);
  };
  $('#btn-plan').onclick = e => runJob(e.currentTarget, 'plan', { engine: $('#plan-engine').value }, r => `Plano pronto: ${r.items} inserções, ${r.cuts} cortes`);
  // Enter num campo de texto do painel (cartões, notas) confirma e fecha a edição, como no resto do editor
  document.addEventListener('keydown', e => {
    const el = e.target;
    if (e.key === 'Enter' && el.matches?.('input[type="text"], input:not([type]), select') && !el.classList.contains('w-edit') &&
        el.closest('.side, #refs')) {
      e.preventDefault();
      if (el.closest('.rf-form')) $('#ref-add').click(); else el.blur();
    }
  });
  setupLibrary();
  $('#bg-scenes').addEventListener('click', e => {
    const b = e.target.closest('[data-scene]'); if (!b) return;
    if (b.dataset.scene === 'upload') return pickAsset(file => setScene('file:' + file), 'image/*');
    setScene(b.dataset.scene);
  });
  setupSeqbar();
  $('#my-files').onclick = e => {
    const b = e.target.closest('[data-file]'); if (!b) return;
    const file = b.dataset.file, isImg = !isVideo(file);
    document.querySelector('.ctx-menu')?.remove();
    const m = document.createElement('div');
    m.className = 'ctx-menu';
    m.innerHTML = `<button data-a="card">▣ Mostrar na agulha (card)</button>
      ${isImg ? '<button data-a="gs">🟩 Tela verde — eu no canto lendo isto</button>' : ''}
      <button data-a="cancel">Cancelar</button>`;
    document.body.appendChild(m);
    placeMenu(m, e.clientX, e.clientY);
    const close = () => { m.remove(); removeEventListener('mousedown', outside, true); };
    const outside = e2 => { if (!m.contains(e2.target)) close(); };
    setTimeout(() => addEventListener('mousedown', outside, true), 0);
    m.onclick = e2 => {
      const a = e2.target.closest('[data-a]')?.dataset.a; if (!a) return;
      close();
      if (a === 'card') insertFileAtHead(file);
      if (a === 'gs') addGreenscreen(file);
    };
  };
  $('#btn-add-file').onclick = () => pickAsset(() => { toast('Arquivo adicionado'); loadMyFiles(); });
  $('#btn-autofill').onclick = e => runJob(e.currentTarget, 'autofill', {}, r => `${r.filled} de ${r.pending} materiais encontrados` + (r.errors.length ? ` · ${r.errors.length} sem resultado` : ''));
  $('#btn-cc').onclick = async () => {
    const r = await api(`/api/projects/${state.p.id}/plan`, { method: 'POST', json: { engine: 'claude_code' } });
    const body = dialog(`<h3>Pedir ao Claude Code (grátis com sua assinatura)</h3>
      <p class="muted">Preparei o roteiro e as instruções em <code>${esc(r.brief)}</code>. Cole este pedido no Claude Code (na pasta do editor):</p>
      <textarea readonly style="width:100%;min-height:90px">${esc(r.prompt)}</textarea>
      <div class="row" style="margin-top:10px"><button class="primary" id="cc-copy">Copiar pedido</button>
      <span class="muted">Quando ele terminar, clique em <b>Carregar plano do Claude Code</b>.</span></div>`);
    $('#cc-copy', body).onclick = () => { navigator.clipboard.writeText(r.prompt); toast('Copiado!'); };
  };
  $('#btn-cc-load').onclick = e => runJob(e.currentTarget, 'plan/load', {}, r => `Plano do Claude Code aplicado: ${r.items} inserções, ${r.cuts} cortes`);
  $('#proj-formato').onchange = async e => {
    state.history.push(snapshot());
    applyServer(await api(`/api/projects/${state.p.id}/formato`, { method: 'POST', json: { slug: e.target.value } }));
    toast('Formato aplicado. Gere o plano de novo para seguir o ritmo dele.');
  };
  $('#src-go').onclick = doSearch;
  $('#src-q').addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });

  document.addEventListener('keydown', e => {
    if ($('#editor').classList.contains('hidden') || !$('#search').classList.contains('hidden')) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.activeElement.isContentEditable) return;
    // atalhos com ⌘/Ctrl primeiro (senão "V" sozinho = ver cortes engoliria o ⌘V)
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') { if (!window.getSelection().toString()) { e.preventDefault(); copySelected(); } return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteAtHead(); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (e.metaKey || e.ctrlKey) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (state.sel && (e.key === 'x' || e.key === 'X')) { e.preventDefault(); setDeleted(state.sel, true); }
    else if ('sSbBxX'.includes(e.key) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); splitAtHead(); }
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); rangeEdit('keep'); }
    else if (e.key === 'v' || e.key === 'V') { e.preventDefault(); toggleShowCuts(); }
    else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); toggleShowObs(); }
    else if (e.key === 'i' || e.key === 'I') { tl.markIn = $('#video').currentTime; tl.sel = null; drawTimeline(); toast('Início marcado — vá até o fim e aperte O'); }
    else if ((e.key === 'o' || e.key === 'O') && tl.markIn != null) { const t = $('#video').currentTime; tl.sel = [Math.min(tl.markIn, t), Math.max(tl.markIn, t)]; tl.markIn = null; drawTimeline(); }
    else if (e.key === '=' || e.key === '+') setZoom(tl.zoom * 1.6);
    else if (e.key === '-') setZoom(tl.zoom / 1.6);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && state.sel) { e.preventDefault(); setDeleted(state.sel, true); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && (tl.sel || tl.seg || state.musicSel)) { e.preventDefault(); deleteSelected(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selItem?.kind === 'overlay') { e.preventDefault(); removeOverlay(state.selItem.id); state.selItem = null; }
    else if (e.key === 'Escape') { tl.seg = null; tl.sel = null; state.musicSel = null; document.querySelector('.ctx-menu')?.remove(); drawTimeline(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-5); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(5); }
  });
  new ResizeObserver(() => { layoutFrame(); drawTimeline(); }).observe($('.stage-col'));
  watchFrames($('#video'));
  loop();
}

function route() {
  const h = location.hash.slice(1);
  if (h === 'formatos') return loadStatus().then(loadFormatos);
  if (h === 'refs') return loadRefs();
  if (h === 'roteiros') return loadRoteiros();
  if (h === 'agenda') return loadAgenda();
  if (h && h !== state.p?.id) return openProject(h).catch(() => loadHome());
  if (!h) return loadHome();
}
setup();
window.addEventListener('hashchange', () => { $('#video').pause(); route(); });
route();
