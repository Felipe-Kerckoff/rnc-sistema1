// =====================================================================
// ABA "MELHORIAS" — sugestões para máquinas fabricadas pela Chapecó Soluções
// Depende das funções/variáveis globais de app.js (state, setState, esc, formatDate...).
// =====================================================================

const MEL_BENEFICIOS = [
  { id: 'seguranca',     label: '🦺 Segurança' },
  { id: 'produtividade', label: '⚙️ Produtividade' },
  { id: 'qualidade',     label: '✅ Qualidade' },
  { id: 'custo',         label: '💰 Redução de custo' },
  { id: 'higienizacao',  label: '🧼 Higienização e limpeza' },
  { id: 'manutencao',    label: '🔧 Manutenção' },
];
const MEL_IMPACTOS = [
  { id: 'baixa', label: 'Baixo' },
  { id: 'media', label: 'Médio' },
  { id: 'alta',  label: 'Alto' },
];
const MEL_STATUS = {
  enviada:     { label: 'Enviada ao setor', color: 'var(--amber)', passo: 0 },
  em_analise:  { label: 'Em avaliação', color: 'var(--blue)',  passo: 1 },
  aprovada:    { label: 'Aprovada',     color: '#B98CE0',      passo: 2 },
  em_execucao: { label: 'Em execução',  color: '#3FA7A0',      passo: 3 },
  concluida:   { label: 'Concluída',    color: 'var(--green)', passo: 4 },
  recusada:    { label: 'Recusada',     color: 'var(--red)',   passo: -1 },
};
const MEL_MAX_FOTOS = 3;
const MEL_MAX_VIDEO_MB = 35;

// Estado próprio da aba (fica fora do `state` global para não mexer no resto do sistema)
let mel = {
  lista: [], total: 0, pagina: 1, totalPaginas: 1,
  porStatus: {}, maquinas: [],
  filtros: { busca: '', status: '', setor: '', maquina: '' },
  mostrarFiltros: false,
  selecionadaId: null,
  aviso: '', erro: '', salvando: false,
};
let melDraft = null;
function melNovoDraft() {
  return {
    titulo: '', maquina: '', setor: '',
    tipo_beneficio: 'produtividade', impacto: 'media',
    situacao_atual: '', proposta: '', beneficio_esperado: '',
    fotos: [], video: null,
  };
}
function melSet(patch) { mel = { ...mel, ...patch }; render(); }

// ---------- API ----------
async function carregarMelhorias() {
  try {
    const p = new URLSearchParams();
    Object.entries(mel.filtros).forEach(([k, v]) => { if (v) p.set(k, v); });
    p.set('pagina', mel.pagina);
    const { ok, data } = await apiGet('listar_melhorias.php?' + p.toString());
    if (!ok) throw new Error(data.erro || 'Falha ao carregar as melhorias.');
    melSet({
      lista: data.melhorias || [], total: data.total || 0, totalPaginas: data.total_paginas || 1,
      porStatus: data.por_status || {}, maquinas: data.maquinas || [], erro: '',
    });
  } catch (e) {
    melSet({ erro: 'Não foi possível carregar as melhorias. ' + e.message });
  }
}

async function enviarMelhoria() {
  const d = melDraft;
  const faltando = [];
  if (!d.titulo.trim()) faltando.push('título');
  if (!d.maquina.trim()) faltando.push('máquina fabricada');
  if (!d.setor.trim()) faltando.push('setor que receberá a sugestão');
  if (!d.situacao_atual.trim()) faltando.push('situação atual');
  if (!d.proposta.trim()) faltando.push('melhoria proposta');
  if (faltando.length) { melSet({ erro: 'Preencha: ' + faltando.join(', ') + '.' }); return; }

  const fd = new FormData();
  ['titulo', 'maquina', 'setor', 'tipo_beneficio', 'impacto', 'situacao_atual', 'proposta', 'beneficio_esperado']
    .forEach(k => fd.append(k, (d[k] || '').toString().trim()));
  d.fotos.forEach(f => fd.append('fotos[]', f, f.name));
  if (d.video) fd.append('video', d.video, d.video.name);

  melSet({ salvando: true, erro: '' });
  try {
    const { ok, data } = await apiPostForm('criar_melhoria.php', fd);
    if (!ok) throw new Error(data.erro || 'Falha ao salvar.');
    const setorDestino = d.setor;
    window.__melStopVideo?.();
    window.__melStopVideo = null;
    melDraft = null;
    const avisoAnexos = Number(data.anexos_rejeitados || 0) > 0
      ? ` ${data.anexos_rejeitados} anexo(s) foram ignorados por formato inválido ou limite de tamanho.` : '';
    mel = { ...mel, salvando: false, aviso: `Sugestão encaminhada diretamente para ${setorDestino}. A equipe desse setor já pode acompanhar e atualizar o andamento.${avisoAnexos}`, pagina: 1 };
    setState({ view: 'melhorias' });
    carregarMelhorias();
  } catch (e) {
    melSet({ salvando: false, erro: 'Não foi possível enviar a sugestão. ' + e.message });
  }
}

async function atualizarMelhoria(payload) {
  melSet({ salvando: true, erro: '' });
  try {
    const { ok, data } = await apiPostJson('atualizar_melhoria.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao atualizar.');
    mel = { ...mel, aviso: 'Sugestão atualizada.' };
    await carregarMelhorias();
    melSet({ salvando: false });
  } catch (e) {
    melSet({ salvando: false, erro: e.message });
  }
}

async function enviarDevolutivaMelhoria(id, mensagem) {
  melSet({ salvando: true, erro: '' });
  try {
    const { ok, data } = await apiPostJson('enviar_devolutiva_melhoria.php', { id, mensagem });
    if (!ok) throw new Error(data.erro || 'Falha ao enviar.');
    await carregarMelhorias();
    melSet({ salvando: false });
  } catch (e) {
    melSet({ salvando: false, erro: e.message });
  }
}

// ---------- Roteador da aba ----------
function renderMelhorias(container, view) {
  if (view === 'melhorias_novo') return renderMelhoriaNova(container);
  if (view === 'melhorias_detalhe') return renderMelhoriaDetalhe(container);
  return renderMelhoriasLista(container);
}

function melBadge(status) {
  const m = MEL_STATUS[status] || MEL_STATUS.enviada;
  return `<span class="badge" style="color:${m.color};background:${m.color}1E;border-color:${m.color}40">${m.label}</span>`;
}
function melBeneficioLabel(id) {
  if (id === 'ergonomia') return 'Ergonomia (registro antigo)';
  return MEL_BENEFICIOS.find(b => b.id === id)?.label || id;
}
function melImpactoLabel(id) { return MEL_IMPACTOS.find(i => i.id === id)?.label || id; }
function melAbrirFoto(src) {
  const box = document.createElement('div'); box.className = 'lightbox';
  box.innerHTML = `<img src="${src}" alt="">`;
  box.addEventListener('click', () => box.remove());
  document.body.appendChild(box);
}
function melErroHtml() {
  return mel.erro ? `<div class="error-box">${esc(mel.erro)}</div>` : '';
}

// ---------- Lista ----------
function renderMelhoriasLista(container) {
  const isAdmin = state.usuario.perfil === 'admin';
  const tituloLista = isAdmin ? 'Melhorias sugeridas' : 'Sugestões enviadas e recebidas pelo setor';
  const f = mel.filtros;

  let html = mel.aviso ? `<div class="success-box">✅ ${esc(mel.aviso)}</div>` : '';
  html += melErroHtml();

  html += `<div class="stat-grid">` + Object.entries(MEL_STATUS).map(([key, m]) => `
    <div class="stat-card" data-status="${key}" style="border-color:${f.status === key ? m.color : 'var(--border)'}">
      <div class="stat-num" style="color:${m.color}">${mel.porStatus[key] || 0}</div>
      <div class="stat-label">${m.label}</div>
    </div>`).join('') + `</div>`;

  html += `
    <div class="list-header">
      <h2>${tituloLista} ${mel.total ? `<span style="color:var(--text-muted);font-weight:400;font-size:0.8125rem;">(${mel.total})</span>` : ''}</h2>
      <div style="display:flex;gap:0.5rem;">
        <button class="btn btn-subtle btn-sm" id="mel-toggle-filtros">🔎 Filtros</button>
        <button class="btn btn-primary btn-sm" id="mel-nova">+ Nova sugestão</button>
      </div>
    </div>`;

  if (mel.mostrarFiltros) {
    html += `
      <div class="filter-panel">
        <div class="filter-row">
          <input class="input" id="mf-busca" placeholder="Buscar por título, máquina fabricada ou proposta" value="${esc(f.busca)}" />
          <select id="mf-setor">
            <option value="">Todos os setores</option>
            ${SETORES.map(s => `<option value="${s}" ${f.setor === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
        <div class="filter-row">
          <select id="mf-maquina">
            <option value="">Todas as máquinas fabricadas</option>
            ${MAQUINAS_FABRICADAS.map(m => `<option value="${esc(m)}" ${f.maquina === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
          </select>
        </div>
        <div style="display:flex;gap:0.5rem;margin-top:0.75rem;">
          <button class="btn btn-primary btn-sm" id="mf-aplicar">Aplicar</button>
          <button class="btn btn-ghost btn-sm" id="mf-limpar">Limpar</button>
        </div>
      </div>`;
  }

  if (!mel.lista.length) {
    html += `<div class="empty-state">${isAdmin
      ? 'Nenhuma sugestão encontrada.'
      : 'Você ainda não enviou sugestões e não há melhorias encaminhadas ao seu setor. Toque em “Nova sugestão” para enviar uma melhoria diretamente ao setor responsável.'}</div>`;
  } else {
    html += `<div class="rnc-list">` + mel.lista.map(m => {
      const foto = (m.anexos || []).find(a => a.tipo === 'foto');
      return `
        <div class="card rnc-card" data-id="${m.id}">
          ${foto ? `<img class="rnc-thumb" src="${esc(foto.caminho_arquivo)}" alt="">` : `<div class="rnc-thumb-empty">💡</div>`}
          <div style="flex:1;min-width:0;">
            <div class="rnc-title-row"><div class="rnc-title">${esc(m.titulo)}</div></div>
            <div class="rnc-sub">${esc(m.numero)} · ${(isAdmin || Number(m.usuario_id) !== Number(state.usuario.id)) ? esc(m.autor_nome) + ' · ' : ''}🏭 ${esc(m.maquina)} · ${formatDate(m.data_abertura)}</div>
            <div class="rnc-sub">Setor destinatário: <strong>${esc(m.setor)}</strong></div>
            ${melBadge(m.status)}
            <span class="badge" style="color:var(--text-muted);background:#8B96A51E;border-color:#8B96A540;margin-left:0.375rem;">${esc(melBeneficioLabel(m.tipo_beneficio))}</span>
            ${(m.devolutivas || []).length ? `<span class="badge" style="color:var(--green);background:#4E9E771E;border-color:#4E9E7740;margin-left:0.375rem;">💬 ${m.devolutivas.length}</span>` : ''}
          </div>
        </div>`;
    }).join('') + `</div>`;
  }

  if (mel.totalPaginas > 1) {
    html += `
      <div class="pagination">
        <button class="btn btn-subtle btn-sm" id="mel-ant" ${mel.pagina <= 1 ? 'disabled' : ''}>← Anterior</button>
        <span>Página ${mel.pagina} de ${mel.totalPaginas}</span>
        <button class="btn btn-subtle btn-sm" id="mel-prox" ${mel.pagina >= mel.totalPaginas ? 'disabled' : ''}>Próxima →</button>
      </div>`;
  }
  container.innerHTML = html;

  const $ = id => document.getElementById(id);
  $('mel-nova').addEventListener('click', () => { melDraft = melNovoDraft(); mel = { ...mel, aviso: '', erro: '' }; setState({ view: 'melhorias_novo' }); });
  $('mel-toggle-filtros').addEventListener('click', () => melSet({ mostrarFiltros: !mel.mostrarFiltros }));
  container.querySelectorAll('.stat-card').forEach(el => el.addEventListener('click', () => {
    const s = el.dataset.status;
    mel = { ...mel, filtros: { ...f, status: f.status === s ? '' : s }, pagina: 1 };
    carregarMelhorias();
  }));
  container.querySelectorAll('.rnc-card').forEach(el => el.addEventListener('click', () => {
    mel = { ...mel, selecionadaId: parseInt(el.dataset.id, 10), aviso: '', erro: '' };
    setState({ view: 'melhorias_detalhe' });
  }));
  $('mf-aplicar')?.addEventListener('click', () => {
    mel = { ...mel, pagina: 1, filtros: { ...f, busca: $('mf-busca').value.trim(), setor: $('mf-setor').value, maquina: $('mf-maquina').value } };
    carregarMelhorias();
  });
  $('mf-limpar')?.addEventListener('click', () => {
    mel = { ...mel, pagina: 1, filtros: { busca: '', status: '', setor: '', maquina: '' } };
    carregarMelhorias();
  });
  $('mel-ant')?.addEventListener('click', () => { mel = { ...mel, pagina: mel.pagina - 1 }; carregarMelhorias(); });
  $('mel-prox')?.addEventListener('click', () => { mel = { ...mel, pagina: mel.pagina + 1 }; carregarMelhorias(); });
}

// ---------- Nova sugestão ----------
function renderMelhoriaNova(container) {
  if (!melDraft) melDraft = melNovoDraft();
  const d = melDraft;

  container.innerHTML = `
    <button class="back-link" id="mn-voltar">← Cancelar</button>
    <h2 style="font-size:1.1875rem;font-weight:700;margin:0 0 0.25rem;">Sugerir melhoria para uma máquina fabricada</h2>
    <p style="font-size:0.8125rem;color:var(--text-muted);margin:0 0 1.125rem;">Use esta área para sugerir melhorias nas máquinas que a Chapecó Soluções fabrica. Não registre aqui melhorias de máquinas ou equipamentos de uso interno. Isto <strong>não</strong> é uma não conformidade.</p>
    ${melErroHtml()}

    <div class="field">
      <span class="field-label">Título da sugestão<span class="req"> *</span></span>
      <input class="input" id="mn-titulo" placeholder="Ex: Trocar o sensor de fim de curso da dobradeira" value="${esc(d.titulo)}" />
    </div>

    <div class="form-row">
      <div class="field">
        <span class="field-label">Modelo ou identificação da máquina fabricada<span class="req"> *</span></span>
        <select id="mn-maquina" required>
          <option value="">Selecione a máquina fabricada</option>
          ${MAQUINAS_FABRICADAS.map(m => `<option value="${esc(m)}" ${d.maquina === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <span class="field-label">Setor que receberá a sugestão<span class="req"> *</span></span>
        <select id="mn-setor" required><option value="">Selecione o setor responsável</option>${SETORES.map(s => `<option value="${esc(s)}" ${d.setor === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      </div>
    </div>

    <span class="field-label">O que a melhoria traz?<span class="req"> *</span></span>
    <div class="pill-grid" id="mn-benef-grid" style="grid-template-columns:repeat(3,1fr);">
      ${MEL_BENEFICIOS.map(b => `<div class="pill ${d.tipo_beneficio === b.id ? 'active' : ''}" data-v="${b.id}">${b.label}</div>`).join('')}
    </div>

    <span class="field-label">Impacto esperado</span>
    <div class="pill-grid" id="mn-impacto-grid">
      ${MEL_IMPACTOS.map(i => `<div class="pill ${d.impacto === i.id ? 'active' : ''}" data-v="${i.id}">${i.label}</div>`).join('')}
    </div>

    <div class="field">
      <span class="field-label">Situação atual<span class="req"> *</span></span>
      <textarea id="mn-situacao" placeholder="Como a máquina que fabricamos funciona hoje e qual é a oportunidade de melhoria...">${esc(d.situacao_atual)}</textarea>
    </div>
    <div class="field">
      <span class="field-label">Melhoria proposta<span class="req"> *</span></span>
      <textarea id="mn-proposta" placeholder="O que você sugere mudar, instalar, trocar ou ajustar...">${esc(d.proposta)}</textarea>
    </div>
    <div class="field">
      <span class="field-label">Benefício esperado (opcional)</span>
      <textarea id="mn-beneficio" style="min-height:4.0625rem;" placeholder="Ex: reduz o tempo de setup em ~15 min, evita parada por quebra do sensor...">${esc(d.beneficio_esperado)}</textarea>
    </div>

    <span class="field-label">Fotos (até ${MEL_MAX_FOTOS}) — opcional</span>
    <div class="photo-actions">
      <button type="button" class="media-action" id="mn-btn-camera">📷 <span>Tirar foto</span></button>
      <button type="button" class="media-action" id="mn-btn-arquivo">📁 <span>Escolher foto</span></button>
    </div>
    <input type="file" id="mn-in-camera" accept="image/*" capture="environment" class="hidden" />
    <input type="file" id="mn-in-arquivo" accept="image/*" multiple class="hidden" />
    <div class="mel-fotos" id="mn-fotos"></div>

    <span class="field-label" style="margin-top:0.875rem;">Vídeo — opcional</span>
    <div class="photo-actions">
      <button type="button" class="media-action" id="mn-btn-gravar">⏺ <span>Gravar vídeo</span></button>
      <button type="button" class="media-action" id="mn-btn-video">🎥 <span>Escolher vídeo</span></button>
    </div>
    <input type="file" id="mn-in-video" accept="video/*" class="hidden" />
    <input type="file" id="mn-in-video-camera" accept="video/*" capture="environment" class="hidden" />
    <div id="mn-video-info" class="hint"></div>

    <div id="mn-video-modal" class="camera-modal hidden" aria-hidden="true">
      <div class="camera-card">
        <div class="camera-header"><div><strong>Gravar vídeo da máquina</strong><small>Duração máxima: 1 min 30 s</small></div><button type="button" class="camera-close" id="mn-video-fechar" aria-label="Fechar">✕</button></div>
        <div class="camera-preview-wrap">
          <video id="mn-video-live" class="camera-video" autoplay playsinline muted></video>
          <video id="mn-video-review" class="camera-video hidden" controls playsinline></video>
          <div id="mn-video-rec" class="rec-badge hidden"><span class="rec-dot"></span><span id="mn-video-timer">00:00</span></div>
          <div id="mn-video-status" class="camera-status">Solicitando acesso à câmera...</div>
        </div>
        <div class="camera-controls">
          <button type="button" class="btn btn-primary" id="mn-video-iniciar" disabled>⏺ Iniciar gravação</button>
          <button type="button" class="btn btn-rec full hidden" id="mn-video-parar">⏹ Parar gravação</button>
          <button type="button" class="btn btn-primary hidden" id="mn-video-usar">✔ Usar este vídeo</button>
          <button type="button" class="btn btn-secondary hidden" id="mn-video-refazer">↻ Gravar novamente</button>
          <button type="button" class="btn btn-secondary" id="mn-video-alternativa">📱 Abrir câmera do dispositivo</button>
        </div>
        <p class="hint">Permita o acesso à câmera e ao microfone. A gravação ao vivo requer HTTPS ou localhost.</p>
      </div>
    </div>

    <button class="btn btn-primary btn-block btn-lg" id="mn-enviar" style="margin-top:1.125rem;" ${mel.salvando ? 'disabled' : ''}>
      ${mel.salvando ? '⏳ Enviando...' : '💡 Enviar sugestão'}
    </button>
  `;

  const $ = id => document.getElementById(id);
  // guarda o que for digitado para não perder se a tela for redesenhada
  const bind = (id, key) => $(id).addEventListener('input', e => { d[key] = e.target.value; });
  bind('mn-titulo', 'titulo'); bind('mn-maquina', 'maquina'); bind('mn-situacao', 'situacao_atual');
  bind('mn-proposta', 'proposta'); bind('mn-beneficio', 'beneficio_esperado');
  $('mn-setor').addEventListener('change', e => { d.setor = e.target.value; });

  const pills = (gridId, key) => container.querySelectorAll(`#${gridId} .pill`).forEach(el => el.addEventListener('click', () => {
    d[key] = el.dataset.v;
    container.querySelectorAll(`#${gridId} .pill`).forEach(p => p.classList.remove('active'));
    el.classList.add('active');
  }));
  pills('mn-benef-grid', 'tipo_beneficio'); pills('mn-impacto-grid', 'impacto');

  function desenharFotos() {
    const box = $('mn-fotos');
    box.innerHTML = d.fotos.map((f, i) => `
      <div class="mel-foto">
        <img src="${URL.createObjectURL(f)}" alt="">
        <button type="button" class="mel-foto-rm" data-i="${i}" aria-label="Remover foto">✕</button>
      </div>`).join('');
    box.querySelectorAll('.mel-foto-rm').forEach(b => b.addEventListener('click', () => {
      d.fotos.splice(parseInt(b.dataset.i, 10), 1); desenharFotos();
    }));
  }
  function addFotos(files) {
    for (const f of files) {
      if (d.fotos.length >= MEL_MAX_FOTOS) { melAvisoForm('Limite de ' + MEL_MAX_FOTOS + ' fotos.'); break; }
      d.fotos.push(f);
    }
    desenharFotos();
  }
  function melAvisoForm(t) { $('mn-video-info').textContent = t; setTimeout(() => { if ($('mn-video-info')) atualizarVideoInfo(); }, 2500); }
  function aceitarVideo(f) {
    if (!f) return;
    if (f.size > MEL_MAX_VIDEO_MB * 1048576) { melAvisoForm(`O vídeo passa de ${MEL_MAX_VIDEO_MB} MB. Escolha ou grave um vídeo menor.`); return; }
    d.video = f;
    atualizarVideoInfo();
  }
  function atualizarVideoInfo() {
    $('mn-video-info').innerHTML = d.video
      ? `🎥 ${esc(d.video.name)} (${(d.video.size / 1048576).toFixed(1)} MB) <button type="button" class="link-btn" id="mn-video-rm">remover</button>`
      : '';
    $('mn-video-rm')?.addEventListener('click', () => { d.video = null; atualizarVideoInfo(); });
  }
  $('mn-btn-camera').addEventListener('click', () => $('mn-in-camera').click());
  $('mn-btn-arquivo').addEventListener('click', () => $('mn-in-arquivo').click());
  $('mn-in-camera').addEventListener('change', e => { addFotos([...e.target.files]); e.target.value = ''; });
  $('mn-in-arquivo').addEventListener('change', e => { addFotos([...e.target.files]); e.target.value = ''; });
  // Vídeo: escolher um arquivo, gravar ao vivo ou usar a câmera nativa do celular.
  $('mn-btn-video').addEventListener('click', () => $('mn-in-video').click());
  $('mn-in-video').addEventListener('change', e => { aceitarVideo(e.target.files[0]); e.target.value = ''; });
  $('mn-in-video-camera').addEventListener('change', e => { aceitarVideo(e.target.files[0]); e.target.value = ''; });

  const modal = $('mn-video-modal'), live = $('mn-video-live'), review = $('mn-video-review');
  const status = $('mn-video-status'), startBtn = $('mn-video-iniciar'), stopBtn = $('mn-video-parar');
  const useBtn = $('mn-video-usar'), retryBtn = $('mn-video-refazer'), nativeBtn = $('mn-video-alternativa');
  let stream = null, recorder = null, chunks = [], timerId = null, reviewUrl = null, discardRecording = false, startedAt = 0;
  const MAX_RECORD_SECONDS = 90;
  function recorderView(view) {
    live.classList.toggle('hidden', view === 'review');
    review.classList.toggle('hidden', view !== 'review');
    $('mn-video-rec').classList.toggle('hidden', view !== 'recording');
    status.classList.toggle('hidden', view === 'review');
    startBtn.classList.toggle('hidden', view !== 'live');
    stopBtn.classList.toggle('hidden', view !== 'recording');
    useBtn.classList.toggle('hidden', view !== 'review');
    retryBtn.classList.toggle('hidden', view !== 'review');
    nativeBtn.classList.toggle('hidden', view !== 'live');
  }
  function liberarCamera() {
    if (stream) { stream.getTracks().forEach(track => track.stop()); stream = null; }
    live.srcObject = null;
  }
  function limparRevisao() {
    review.pause(); review.removeAttribute('src'); review.load();
    if (reviewUrl) { URL.revokeObjectURL(reviewUrl); reviewUrl = null; }
  }
  function fecharGravador() {
    discardRecording = true; clearInterval(timerId);
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch (_) {} }
    recorder = null; window.__melRecordedFile = null; liberarCamera(); limparRevisao();
    modal.classList.add('hidden'); modal.setAttribute('aria-hidden', 'true');
    status.classList.remove('error');
  }
  window.__melStopVideo = fecharGravador;
  async function abrirGravador() {
    modal.classList.remove('hidden'); modal.setAttribute('aria-hidden', 'false');
    recorderView('live'); startBtn.disabled = true; status.classList.remove('error');
    status.textContent = 'Solicitando acesso à câmera e ao microfone...'; discardRecording = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Câmera ao vivo indisponível neste navegador.');
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: true }); }
      catch (_) { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false }); }
      live.srcObject = stream; await live.play(); startBtn.disabled = false;
      status.textContent = 'Câmera pronta. Clique em Iniciar gravação.';
    } catch (err) {
      status.textContent = `${err.message || 'Não foi possível acessar a câmera.'} Verifique a permissão ou use a câmera do dispositivo.`;
      status.classList.add('error');
    }
  }
  function iniciarGravacao() {
    if (!stream) return;
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t)) || '';
    chunks = []; discardRecording = false;
    try { recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 1500000 }); }
    catch (_) { recorder = new MediaRecorder(stream); }
    recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    recorder.onstop = () => {
      clearInterval(timerId);
      if (discardRecording) return;
      const blob = new Blob(chunks, { type: (recorder?.mimeType || 'video/webm').split(';')[0] });
      if (!blob.size) { status.textContent = 'A gravação ficou vazia. Tente novamente.'; status.classList.add('error'); recorderView('live'); return; }
      if (blob.size > MEL_MAX_VIDEO_MB * 1048576) { status.textContent = `O vídeo ultrapassou ${MEL_MAX_VIDEO_MB} MB. Grave por menos tempo e tente novamente.`; status.classList.add('error'); recorderView('live'); return; }
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      const file = new File([blob], `melhoria-video-${Date.now()}.${ext}`, { type: blob.type });
      if (reviewUrl) URL.revokeObjectURL(reviewUrl);
      reviewUrl = URL.createObjectURL(blob); review.src = reviewUrl;
      modal.dataset.recordedFile = file.name;
      window.__melRecordedFile = file;
      recorderView('review');
    };
    recorder.start(1000); startedAt = Date.now();
    $('mn-video-timer').textContent = '00:00'; recorderView('recording');
    timerId = setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      $('mn-video-timer').textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} / 01:30`;
      if (sec >= MAX_RECORD_SECONDS) pararGravacao();
    }, 250);
  }
  function pararGravacao() { clearInterval(timerId); if (recorder && recorder.state !== 'inactive') recorder.stop(); }
  $('mn-btn-gravar').addEventListener('click', abrirGravador);
  $('mn-video-fechar').addEventListener('click', fecharGravador);
  modal.addEventListener('click', e => { if (e.target === modal) fecharGravador(); });
  startBtn.addEventListener('click', iniciarGravacao);
  stopBtn.addEventListener('click', pararGravacao);
  useBtn.addEventListener('click', () => { if (window.__melRecordedFile) aceitarVideo(window.__melRecordedFile); window.__melRecordedFile = null; fecharGravador(); });
  retryBtn.addEventListener('click', () => { limparRevisao(); window.__melRecordedFile = null; recorder = null; status.classList.remove('error'); status.textContent = 'Câmera pronta. Clique em Iniciar gravação.'; recorderView('live'); });
  nativeBtn.addEventListener('click', () => { fecharGravador(); $('mn-in-video-camera').click(); });
  desenharFotos(); atualizarVideoInfo();

  $('mn-voltar').addEventListener('click', () => { fecharGravador(); window.__melStopVideo = null; melDraft = null; setState({ view: 'melhorias' }); });
  $('mn-enviar').addEventListener('click', enviarMelhoria);
}

// ---------- Detalhe ----------
function renderMelhoriaDetalhe(container) {
  const m = mel.lista.find(x => x.id === mel.selecionadaId);
  if (!m) {
    container.innerHTML = `<button class="back-link" id="md-voltar">← Voltar</button><div class="empty-state">Sugestão não encontrada.</div>`;
    document.getElementById('md-voltar').addEventListener('click', () => setState({ view: 'melhorias' }));
    return;
  }
  const isAdmin = state.usuario.perfil === 'admin';
  const isDestinatario = !isAdmin && state.usuario.setor === m.setor;
  const podeGerenciar = isAdmin || isDestinatario;
  const eAutor = Number(state.usuario.id) === Number(m.usuario_id);
  const fotos = (m.anexos || []).filter(a => a.tipo === 'foto');
  const video = (m.anexos || []).find(a => a.tipo === 'video');
  const devs = m.devolutivas || [];
  const hist = (m.historico || []).slice().reverse();
  const encerrada = ['concluida', 'recusada'].includes(m.status);
  const meta = MEL_STATUS[m.status];

  // trilha de progresso
  const trilha = ['enviada', 'em_analise', 'aprovada', 'em_execucao', 'concluida'];
  const passoAtual = m.status === 'recusada' ? -1 : meta.passo;
  const trilhaHtml = trilha.map((k, i) => {
    const feito = passoAtual >= i;
    return `<div class="mel-passo ${feito ? 'feito' : ''} ${passoAtual === i ? 'atual' : ''}"><span>${i + 1}</span><small>${MEL_STATUS[k].label}</small></div>`;
  }).join('<div class="mel-passo-linha"></div>');

  container.innerHTML = `
    <div class="detail-topbar">
      <button class="back-link" id="md-voltar">← Voltar</button>
      <span class="detail-number">${esc(m.numero)}</span>
    </div>
    ${mel.aviso ? `<div class="success-box">✅ ${esc(mel.aviso)}</div>` : ''}
    ${melErroHtml()}

    <div class="detail-hero-main" style="margin-bottom:1rem;">
      <div class="detail-badges">${melBadge(m.status)}
        <span class="badge" style="color:var(--text-muted);background:#8B96A51E;border-color:#8B96A540;">${esc(melBeneficioLabel(m.tipo_beneficio))}</span>
        <span class="badge" style="color:var(--text-muted);background:#8B96A51E;border-color:#8B96A540;">Impacto ${esc(melImpactoLabel(m.impacto))}</span>
      </div>
      <h2 style="margin:0 0 0.5rem;font-size:1.4375rem;line-height:1.25;">${esc(m.titulo)}</h2>
      <div class="detail-meta-line">Sugerida por <strong>${esc(m.autor_nome)}</strong> em ${formatDate(m.data_abertura)}</div>
      ${m.status === 'recusada'
        ? `<div class="rejection-box" style="margin-top:0.875rem;"><strong>✕ Sugestão recusada</strong>${m.parecer ? `<p>${esc(m.parecer)}</p>` : ''}</div>`
        : `<div class="mel-trilha">${trilhaHtml}</div>`}
    </div>

    <div class="detail-layout">
      <main class="detail-main">
        <section class="detail-section">
          <div class="section-heading"><div><span class="section-kicker">SUGESTÃO</span><h3>Detalhes</h3></div></div>
          <div class="detail-info-grid">
            <div><span>Máquina fabricada · modelo ou identificação</span><strong>${esc(m.maquina)}</strong></div>
          <div><span>Setor destinatário</span><strong>${esc(m.setor)}</strong></div>
          </div>
          <div class="detail-text-block"><span>Situação atual</span><p>${esc(m.situacao_atual)}</p></div>
          <div class="detail-text-block"><span>Melhoria proposta</span><p>${esc(m.proposta)}</p></div>
          ${m.beneficio_esperado ? `<div class="detail-text-block"><span>Benefício esperado</span><p>${esc(m.beneficio_esperado)}</p></div>` : ''}
        </section>

        ${fotos.length || video ? `
        <section class="detail-section">
          <div class="section-heading"><div><span class="section-kicker">EVIDÊNCIAS</span><h3>Fotos e vídeo</h3></div></div>
          <div class="detail-attachments">
            ${fotos.map(f => `<img src="${esc(f.caminho_arquivo)}" alt="" class="detail-foto" data-src="${esc(f.caminho_arquivo)}">`).join('')}
          </div>
          ${video ? `<video controls preload="metadata" src="${esc(video.caminho_arquivo)}" style="width:100%;max-width:32rem;border-radius:0.75rem;margin-top:0.625rem;"></video>` : ''}
        </section>` : ''}

        ${m.parecer && m.status !== 'recusada' ? `
        <section class="detail-section completed-section">
          <div class="section-heading"><div><span class="section-kicker">RETORNO</span><h3>Parecer do setor responsável</h3></div></div>
          <div class="detail-text-block compact"><p>${esc(m.parecer)}</p></div>
          ${m.data_avaliacao ? `<small class="detail-date">Atualizado em ${formatDate(m.data_avaliacao)}</small>` : ''}
        </section>` : ''}

        <section class="detail-section">
          <div class="section-heading"><div><span class="section-kicker">COMUNICAÇÕES</span><h3>Devolutivas</h3></div><span class="section-count">${devs.length}</span></div>
          ${devs.length
            ? `<div class="communication-list">${devs.map(d => `<div class="communication"><div class="communication-avatar">💬</div><div><p>${esc(d.mensagem)}</p><small>${esc(d.autor_nome)} · ${formatDate(d.data)}</small></div></div>`).join('')}</div>`
            : `<div class="empty-state" style="padding:1.375rem;">Nenhuma devolutiva ainda.</div>`}
          <div class="action-form secondary">
            <strong>Enviar mensagem</strong>
            <p>${podeGerenciar ? 'Converse com a pessoa que enviou a sugestão.' : `Converse diretamente com o setor ${esc(m.setor)}.`} A mensagem não muda o status.</p>
            <textarea id="md-msg" placeholder="Escreva a mensagem..."></textarea>
            <button class="btn btn-primary" id="md-enviar-msg" ${mel.salvando ? 'disabled' : ''}>💬 Enviar</button>
          </div>
        </section>
      </main>

      <aside class="detail-side">
        <section class="side-card">
          <div class="section-kicker">ACOMPANHAMENTO</div>
          <div class="side-person"><span>Responsável pela execução</span><strong>${esc(m.responsavel || 'Ainda não definido')}</strong></div>
          <div class="side-person"><span>Prazo</span><strong>${m.prazo ? formatDay(m.prazo) : 'Não definido'}</strong></div>
        </section>

        ${podeGerenciar && !encerrada ? `
        <section class="side-card action-card">
          <span class="section-kicker">SETOR DESTINATÁRIO</span>
          <h3>Atualizar andamento</h3>
          <div class="field"><span class="field-label">Status</span>
            <select id="ma-status">${Object.entries(MEL_STATUS).map(([k, s]) => `<option value="${k}" ${m.status === k ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
          </div>
          <div class="field"><span class="field-label">Responsável pela execução</span>
            <input class="input" id="ma-resp" placeholder="Nome" value="${esc(m.responsavel || '')}" /></div>
          <div class="field"><span class="field-label">Prazo</span>
            <input class="input" type="date" id="ma-prazo" value="${esc(m.prazo || '')}" /></div>
          <div class="field"><span class="field-label" id="ma-parecer-label">Retorno ou orientação (opcional)</span>
            <textarea id="ma-parecer" style="min-height:4.6875rem;" placeholder="Registre a avaliação, as orientações e os próximos passos...">${esc(m.parecer || '')}</textarea></div>
          <div class="error-box hidden" id="ma-erro"></div>
          <button class="btn btn-primary btn-block" id="ma-salvar" ${mel.salvando ? 'disabled' : ''}>${mel.salvando ? '⏳' : '✔'} Salvar atualização</button>
        </section>` : ''}

        <section class="side-card history-card">
          <div class="section-heading side-heading"><div><span class="section-kicker">AUDITORIA</span><h3>Histórico</h3></div></div>
          ${hist.length ? `<div class="detail-timeline">${hist.map(h => `<div class="timeline-item"><div class="timeline-dot"></div><div><div class="timeline-action">${esc(h.acao)}</div>${h.comentario ? `<div class="timeline-comment">${esc(h.comentario)}</div>` : ''}<div class="timeline-date">${esc(h.autor)} · ${formatDate(h.data)}</div></div></div>`).join('')}</div>` : `<div class="side-muted">Nenhum evento registrado.</div>`}
        </section>
      </aside>
    </div>
  `;

  const $ = id => document.getElementById(id);
  $('md-voltar').addEventListener('click', () => setState({ view: 'melhorias' }));
  container.querySelectorAll('.detail-foto').forEach(img => img.addEventListener('click', () => melAbrirFoto(img.dataset.src)));
  $('md-enviar-msg').addEventListener('click', () => {
    const msg = $('md-msg').value.trim();
    if (msg) enviarDevolutivaMelhoria(m.id, msg);
  });
  if ($('ma-salvar')) {
    $('ma-status').addEventListener('change', e => {
      $('ma-parecer-label').textContent = e.target.value === 'recusada' ? 'Motivo da recusa *' : 'Retorno ou orientação (opcional)';
    });
    $('ma-salvar').addEventListener('click', () => {
      const status = $('ma-status').value, parecer = $('ma-parecer').value.trim();
      if (status === 'recusada' && !parecer) {
        const e = $('ma-erro'); e.textContent = 'Explique o motivo da recusa.'; e.classList.remove('hidden'); return;
      }
      atualizarMelhoria({ id: m.id, status, parecer, responsavel: $('ma-resp').value.trim(), prazo: $('ma-prazo').value });
    });
  }
}
