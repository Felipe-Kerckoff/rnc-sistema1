// ---------- Configuração ----------
const API = 'api/';
let csrfToken = '';

//Seleciona Setores de origem
const SETORES = ['Almoxarifado', 'Assistência', 'Compras', 'Corte', 'Dobra','Engenharia', 'Fábrica', 'Montagem Final', 'Usinagem', 'Logistica'];
//Classificação etapa 2 - Categoria
const CATEGORIAS = ['Produto', 'Processo', 'Fornecedor', 'Segurança', 'Meio Ambiente', 'Documentação', 'Equipamento'];
const MAQUINAS_FABRICADAS = [
  'Batedeira de Manteiga', 'Central CIP', 'Cheesematic', 'Cutter Mixer',
  'Dreno Prensa Parcial', 'Dreno Prensa Total', 'Elevador e Alimentador',
  'Extrusora', 'Filadeira', 'Filtro Estático', 'Formadora de Blocos',
  'Fracionador', 'Hidrovia Aberta', 'Hidrovia Fechada', 'Lavadora de Caixas',
  'Seladora', 'Tanque de Encolhimento', 'Tanque de Fermentação', 'Triblender',
  'Túnel de Secagem',
];
const ORIGENS = [
//Origem da não conformidade  
  { id: 'interna', label: 'Interna' },
  { id: 'fornecedor', label: 'Fornecedor' },
  { id: 'cliente', label: 'Cliente' },
];
//Severidade da RNC
const SEVERIDADES = [
  { id: 'baixa', label: 'Baixa', color: 'var(--blue)' },
  { id: 'media', label: 'Média', color: 'var(--amber)' },
  { id: 'alta', label: 'Alta', color: 'var(--red)' },
];
// Cada status representa a ETAPA em que a RNC está agora:
// aberta = Etapa 2 (Classificação, com a Qualidade) | classificada = Etapa 3 (Tratamento, com o setor)
// aguardando_verificacao = Etapa 4 (Verificação, com a Qualidade) | concluida = Etapa 5
const STATUS_META = {
  aberta: { label: 'Classificação', etapa: 2, color: 'var(--amber)' },
  classificada: { label: 'Tratamento', etapa: 3, color: 'var(--blue)' },
  aguardando_verificacao: { label: 'Verificação', etapa: 4, color: '#B98CE0' },
  concluida: { label: 'Concluída', etapa: 5, color: 'var(--green)' },
  bloqueada: { label: 'Bloqueada', etapa: 3, color: 'var(--red)' },
};

// ---------- Estado ----------
let state = {
  aviso: '',
  usuario: null,        // {id, nome, login, perfil, setor}
  carregandoSessao: true,
  rncs: [],
  totalRncs: 0,
  totalPaginas: 1,
  pagina: 1,
  usuarios: [],
  estatisticas: null,
  view: 'lista',         // lista | novo | detalhe | usuarios | dashboard
  telaAuth: 'login',      // login | cadastro (só importa quando não há usuário logado)
  selectedId: null,
  saving: false,
  error: '',
  loginError: '',
  cadastroErro: '',
  cadastroMsg: '',
  loginPrefill: '',
  filtros: { busca: '', setor: '', categoria: '', severidade: '', status: '', origem: '', data_inicio: '', data_fim: '', atrasadas: false },
  mostrarFiltros: false,
};

const DASH_FILTERS_DEFAULT = { periodo: '365', data_inicio: '', data_fim: '', maquina_fabricada: '', setor_origem: '', setor_responsavel: '', categoria: '', severidade: '', status: '', origem: '', responsavel_tratamento: '', reincidente: '', reaberta: '', atrasadas: '' };
let dashboardFilters = { ...DASH_FILTERS_DEFAULT };
let dashboardRequestId = 0;
let dashboardError = '';

const app = document.getElementById('app');

// Rascunho do formulário de "Nova RNC" — vive fora de `state` de propósito,
// para sobreviver a re-renders (ex: ao salvar) sem perder o que já foi digitado.
let formDraft = null;
let novoStep = 1;
let cameraStream = null;
let tourGuiado = null;
let editandoRegistroId = null;   // RNC cujo Registro está em edição (somente Qualidade)
let mostrarAddEvidencia = false;  // formulário de novas evidências aberto (somente Qualidade)
function novoFormDraft() {
  return {
    titulo: '', descricao: '', acao_imediata: '',
    origem: 'interna', nome_fornecedor_cliente: '',
    setor: SETORES.includes(state.usuario?.setor) ? state.usuario.setor : SETORES[0], local: '',
    codigo_produto: '', descricao_produto: '', op_lote: '', maquina_fabricada: '',
    reincidente: 0, rnc_anterior: '',
    severidade: 'media',
    fotos: [], video: null, arquivos: [],
  };
}

function setState(patch) {
  state = { ...state, ...patch };
  render();
}

// ---------- API ----------
async function apiGet(path) {
  const res = await fetch(API + path, { credentials: 'same-origin' });
  return { ok: res.ok, status: res.status, data: await res.json() };
}
async function apiPostJson(path, body) {
  const res = await fetch(API + path, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, data: await res.json() };
}
async function apiPostForm(path, formData) {
  const res = await fetch(API + path, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrfToken }, body: formData });
  const texto = await res.text();
  let data;
  try { data = JSON.parse(texto); }
  catch (_) {
    const resumo = texto.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
    data = { erro: resumo || 'O servidor retornou uma resposta inválida. Consulte o log de erros do PHP.' };
  }
  return { ok: res.ok, status: res.status, data };
}

async function verificarSessao() {
  try {
    const { data } = await apiGet('sessao.php');
    csrfToken = data.csrf_token || '';
    if (data.logado) {
      await apiPostJson('atualizar_prazos.php', {});
      setState({ usuario: data.usuario, carregandoSessao: false });
      carregarRncs();
    } else {
      setState({ usuario: null, carregandoSessao: false });
    }
  } catch (e) {
    setState({ usuario: null, carregandoSessao: false });
  }
}

async function fazerLogin(login, senha) {
  setState({ loginError: '', saving: true });
  try {
    const { ok, data } = await apiPostJson('login.php', { login, senha });
    if (!ok) throw new Error(data.erro || 'Falha no login.');
    csrfToken = data.csrf_token || csrfToken;
    await apiPostJson('atualizar_prazos.php', {});
    setState({ usuario: data.usuario, saving: false, view: 'lista', cadastroMsg: '', loginPrefill: '' });
    carregarRncs();
  } catch (e) {
    setState({ loginError: e.message, saving: false });
  }
}

async function registrarConta(payload) {
  setState({ cadastroErro: '', saving: true });
  try {
    const { ok, data } = await apiPostJson('registrar.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao criar conta.');
    setState({
      saving: false, telaAuth: 'login',
      cadastroMsg: 'Conta criada com sucesso! Faça login para continuar.',
      loginPrefill: payload.login,
    });
  } catch (e) {
    setState({ saving: false, cadastroErro: e.message });
  }
}

async function fazerLogout() {
  const { data } = await apiPostJson('logout.php', {});
  csrfToken = data.csrf_token || '';
  setState({
    usuario: null, rncs: [], estatisticas: null, view: 'lista', telaAuth: 'login', error: '',
    loginError: '', loginPrefill: '', cadastroMsg: 'Você saiu do sistema com segurança.',
  });
}

async function carregarRncs() {
  try {
    const params = new URLSearchParams();
    Object.entries(state.filtros).forEach(([k, v]) => {
      if (v !== '' && v !== false) params.set(k, v === true ? '1' : v);
    });
    params.set('pagina', state.pagina);
    const { ok, data } = await apiGet('listar_rncs.php?' + params.toString());
    if (!ok) throw new Error(data.erro || 'Falha ao carregar.');
    setState({ rncs: data.rncs || [], totalRncs: data.total || 0, totalPaginas: data.total_paginas || 1 });
    if (state.usuario?.perfil === 'admin') carregarEstatisticas();
  } catch (e) {
    if (e.message.includes('Sessão')) { setState({ usuario: null }); return; }
    setState({ error: 'Não foi possível conectar à API. Verifique se o Apache e o MySQL estão rodando no XAMPP.' });
  }
}

async function criarRnc(formData) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostForm('criar_rnc.php', formData);
    if (!ok) throw new Error(data.erro || 'Falha ao salvar');
    const fotosEsperadas = Number(formData.get('fotos_esperadas') || 0);
    const fotosSalvas = Number(data.fotos_salvas || 0);
    await carregarRncs();
    formDraft = null;
    const avisoEmail = data.email_aviso ? ` ${data.email_aviso}` : '';
    const avisoFotos = fotosSalvas < fotosEsperadas ? ` Atenção: ${fotosEsperadas - fotosSalvas} foto(s) não foi(ram) anexada(s). Verifique o formato e tente adicioná-la(s) na RNC.` : '';
    setState({ view: 'lista', saving: false, aviso: `RNC registrada e enviada para a Qualidade (Etapa 2 · Classificação).${avisoEmail}${avisoFotos}` });
  } catch (e) {
    setState({ saving: false, error: 'Não foi possível salvar a RNC. ' + e.message });
  }
}

async function classificarRnc(payload) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostJson('classificar_rnc.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao classificar');
    await carregarRncs();
    setState({ saving: false, aviso: data.email_aviso ? `RNC encaminhada. ${data.email_aviso}` : 'RNC encaminhada e e-mail enviado ao responsável.' });
  } catch (e) {
    setState({ saving: false, error: 'Não foi possível classificar. ' + e.message });
  }
}

async function registrarPlanoAcao(payload) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostJson('registrar_plano_acao.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao registrar plano de ação');
    await carregarRncs();
    setState({ saving: false });
  } catch (e) {
    setState({ saving: false, error: e.message });
  }
}

async function verificarEficacia(payload) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostJson('verificar_eficacia.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao registrar verificação');
    await carregarRncs();
    setState({ saving: false });
  } catch (e) {
    setState({ saving: false, error: e.message });
  }
}

async function carregarEstatisticas() {
  const requestId = ++dashboardRequestId;
  const params = new URLSearchParams();
  Object.entries(dashboardFilters).forEach(([key, value]) => { if (value !== '') params.set(key, value); });
  setState({ dashboardLoading: true });
  try {
    const { ok, data } = await apiGet('estatisticas.php?' + params.toString());
    if (requestId !== dashboardRequestId) return;
    if (!ok) throw new Error(data.erro || 'Não foi possível carregar os indicadores.');
    dashboardError = '';
    setState({ estatisticas: data, dashboardLoading: false });
  } catch (e) {
    if (requestId !== dashboardRequestId) return;
    dashboardError = e.message;
    setState({ dashboardLoading: false });
  }
}

async function enviarDevolutiva(id, mensagem) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostJson('enviar_devolutiva.php', { id, mensagem });
    if (!ok) throw new Error(data.erro || 'Falha ao enviar devolutiva');
    await carregarRncs();
    setState({ saving: false });
  } catch (e) {
    setState({ saving: false, error: 'Não foi possível enviar a devolutiva. ' + e.message });
  }
}

async function desbloquearRnc(payload) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostJson('desbloquear_rnc.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao desbloquear');
    await carregarRncs();
    setState({ saving: false });
  } catch (e) {
    setState({ saving: false, error: 'Não foi possível desbloquear. ' + e.message });
  }
}

async function carregarUsuarios() {
  try {
    const { ok, data } = await apiGet('listar_usuarios.php');
    if (ok && Array.isArray(data)) setState({ usuarios: data, error: '' });
    else setState({ error: data.erro || 'Não foi possível carregar a lista de usuários.' });
  } catch (e) { setState({ error: 'Não foi possível carregar os usuários. ' + e.message }); }
}

async function salvarEmailUsuario(id, email) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostJson('atualizar_usuario_email.php', { id, email });
    if (!ok) throw new Error(data.erro || 'Falha ao salvar o e-mail.');
    await carregarUsuarios();
    setState({ saving: false, aviso: 'E-mail do usuário salvo.' });
  } catch (e) {
    setState({ saving: false, error: 'Não foi possível salvar o e-mail. ' + e.message });
  }
}

async function criarUsuario(payload) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostJson('criar_usuario.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao criar usuário');
    await carregarUsuarios();
    setState({ saving: false });
    return true;
  } catch (e) {
    setState({ saving: false, error: e.message });
    return false;
  }
}

async function atualizarUsuario(payload) {
  setState({ saving: true, error: '', aviso: '' });
  try {
    const { ok, data } = await apiPostJson('atualizar_usuario.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao atualizar usuário.');
    const { ok: listaOk, data: usuarios } = await apiGet('listar_usuarios.php');
    setState({ saving: false, usuarios: listaOk ? usuarios : state.usuarios, aviso: 'Dados do usuário atualizados.' });
  } catch (e) {
    setState({ saving: false, error: 'Não foi possível atualizar o usuário. ' + e.message });
  }
}

async function alterarStatusUsuario(id, ativo) {
  try {
    const { ok, data } = await apiPostJson('alterar_usuario_status.php', { id, ativo });
    if (!ok) throw new Error(data.erro || 'Falha ao atualizar usuário');
    await carregarUsuarios();
  } catch (e) {
    setState({ error: e.message });
  }
}

async function excluirUsuario(id) {
  const usuario = state.usuarios.find(u => Number(u.id) === Number(id));
  if (!usuario) return;
  const confirma = window.confirm(`Excluir permanentemente a conta de ${usuario.nome}?\n\nA exclusão só é possível quando não existem RNCs, melhorias ou histórico vinculados.`);
  if (!confirma) return;
  setState({ saving: true, error: '', aviso: '' });
  try {
    const { ok, data } = await apiPostJson('excluir_usuario.php', { id });
    if (!ok) throw new Error(data.erro || 'Falha ao excluir usuário.');
    const { ok: listaOk, data: usuarios } = await apiGet('listar_usuarios.php');
    setState({ saving: false, usuarios: listaOk ? usuarios : state.usuarios, aviso: 'Usuário excluído.' });
  } catch (e) {
    setState({ saving: false, error: e.message });
  }
}

// ---------- Utils ----------
async function editarRnc(payload) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostJson('editar_rnc.php', payload);
    if (!ok) throw new Error(data.erro || 'Falha ao salvar.');
    editandoRegistroId = null;
    await carregarRncs();
    setState({ saving: false, aviso: data.alterados ? 'Registro atualizado.' : 'Nenhuma alteração foi feita.' });
  } catch (e) {
    setState({ saving: false, error: 'Não foi possível salvar as alterações. ' + e.message });
  }
}

async function adicionarEvidencias(formData) {
  setState({ saving: true, error: '' });
  try {
    const { ok, data } = await apiPostForm('adicionar_evidencias.php', formData);
    if (!ok) throw new Error(data.erro || 'Falha ao enviar.');
    mostrarAddEvidencia = false;
    await carregarRncs();
    setState({ saving: false, aviso: `${data.salvos} evidência(s) adicionada(s).` });
  } catch (e) {
    setState({ saving: false, error: 'Não foi possível adicionar as evidências. ' + e.message });
  }
}

// Ícone do arquivo pela extensão
function iconeArquivo(nome) {
  const ext = String(nome || '').split('.').pop().toLowerCase();
  if (ext === 'pdf') return '📕';
  if (['doc', 'docx', 'odt'].includes(ext)) return '📝';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return '📊';
  if (['ppt', 'pptx'].includes(ext)) return '📙';
  return '📄';
}

// Galeria de fotos em tela cheia (setas, teclado e clique fora para fechar)
function abrirGaleria(srcs, inicio) {
  let i = inicio;
  const box = document.createElement('div');
  box.className = 'lightbox gallery';
  const fechar = () => { box.remove(); document.removeEventListener('keydown', tecla); };
  const tecla = (e) => {
    if (e.key === 'Escape') fechar();
    if (e.key === 'ArrowRight') ir(1);
    if (e.key === 'ArrowLeft') ir(-1);
  };
  const ir = (n) => { i = (i + n + srcs.length) % srcs.length; box.querySelector('img').src = srcs[i]; box.querySelector('.gallery-count').textContent = `${i + 1} / ${srcs.length}`; };
  box.innerHTML = `
    <button type="button" class="gallery-close" aria-label="Fechar">✕</button>
    ${srcs.length > 1 ? '<button type="button" class="gallery-nav prev" aria-label="Anterior">‹</button><button type="button" class="gallery-nav next" aria-label="Próxima">›</button>' : ''}
    <img src="${esc(srcs[i])}" alt="">
    <div class="gallery-count">${i + 1} / ${srcs.length}</div>`;
  box.addEventListener('click', (e) => { if (e.target === box || e.target.classList.contains('gallery-close')) fechar(); });
  box.querySelector('.prev')?.addEventListener('click', () => ir(-1));
  box.querySelector('.next')?.addEventListener('click', () => ir(1));
  document.addEventListener('keydown', tecla);
  document.body.appendChild(box);
}

// Resolve caminhos relativos à pasta da aplicação, inclusive quando instalada em subpasta.
function urlAnexo(caminho) {
  const relativo = String(caminho || '').replace(/\\/g, '/').replace(/^\.\//, '');
  return new URL(relativo, document.baseURI).href;
}

function abrirVisualizadorEvidencia(anexo, tipo) {
  const url = urlAnexo(anexo.caminho_arquivo);
  const nome = esc(anexo.nome_original || 'Evidência');
  const ext = String(anexo.nome_original || '').split('.').pop().toLowerCase();
  const visualizavel = tipo === 'video' || ext === 'pdf' || ['txt', 'csv'].includes(ext);
  const box = document.createElement('div');
  box.className = 'lightbox evidencia-viewer';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', `Visualizar ${nome}`);
  box.innerHTML = `<button type="button" class="gallery-close" aria-label="Fechar">✕</button>
    <div class="evidencia-viewer-content"><strong>${nome}</strong>
      ${visualizavel
        ? (tipo === 'video' ? `<video controls playsinline src="${esc(url)}"></video>` : `<iframe title="${nome}" src="${esc(url)}"></iframe>`)
        : `<p>Este formato não possui pré-visualização nativa neste navegador. Baixe o arquivo para abrir.</p>`}
      <a class="btn btn-primary" href="${esc(url)}" download="${nome}">Baixar arquivo</a>
    </div>`;
  const fechar = () => { box.remove(); document.removeEventListener('keydown', tecla); };
  const tecla = e => { if (e.key === 'Escape') fechar(); };
  box.addEventListener('click', e => { if (e.target === box || e.target.closest('.gallery-close')) fechar(); });
  document.addEventListener('keydown', tecla);
  document.body.appendChild(box);
}

function formatDate(iso) {
  const d = new Date(iso.replace(' ', 'T'));
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
function formatDay(iso) {
  return new Date(iso + 'T00:00').toLocaleDateString('pt-BR');
}
function esc(str) {
  const d = document.createElement('div');
  d.innerText = str ?? '';
  return d.innerHTML;
}

// ---------- Render raiz ----------
function render() {
  if (state.carregandoSessao) {
    app.innerHTML = `<div style="display:flex;justify-content:center;padding:3.75rem;color:var(--text-muted);">⏳</div>`;
    return;
  }
  if (!state.usuario) {
    if (state.telaAuth === 'cadastro') renderCadastro();
    else renderLogin();
    return;
  }
  renderShell();
}

function authHeroHtml() {
  const etapas = [
    ['Abertura', 'Qualquer setor registra a não conformidade.'],
    ['Classificação', 'A Qualidade avalia e define o setor responsável.'],
    ['Tratamento', 'O setor informa causa raiz e ação corretiva.'],
    ['Verificação', 'A Qualidade confirma se o tratamento foi eficaz.'],
    ['Concluída', 'A não conformidade é encerrada.'],
  ];
  return `
    <aside class="auth-hero">
      <div class="auth-hero-brand">
        <div class="header-icon">⚠️</div>
        <div><div class="header-title">Sistema de RNC</div><div class="header-sub">Chapecó Soluções Industriais</div></div>
      </div>
      <div class="auth-hero-body">
        <h2>Da ocorrência à solução em 5 etapas</h2>
        <p>Abertura e acompanhamento de Relatórios de Não Conformidade, do chão de fábrica até a gestão da qualidade.</p>
        <ol class="auth-flow">
          ${etapas.map((e, i) => `<li><span class="auth-flow-num">${i + 1}</span><div><strong>${e[0]}</strong><small>${e[1]}</small></div></li>`).join('')}
        </ol>
      </div>
      <div class="auth-hero-foot">Gestão da Qualidade · REG.QUEST-074</div>
    </aside>`;
}

function renderLogin() {
  app.innerHTML = `
    <div class="auth-split">
      ${authHeroHtml()}
      <main class="auth-panel">
        <div class="login-box">
          <div class="auth-mobile-brand"><div class="header-icon">⚠️</div><div><div class="header-title">Sistema de RNC</div><div class="header-sub">Chapecó Soluções Industriais</div></div></div>
          <h1>Bem-vindo de volta</h1>
          <p>Entre com seu usuário e senha para abrir ou acompanhar as RNCs.</p>

          ${state.cadastroMsg ? `<div class="success-box">${esc(state.cadastroMsg)}</div>` : ''}
          ${state.loginError ? `<div class="error-box">${esc(state.loginError)}</div>` : ''}

          <div class="field">
            <span class="field-label">Usuário<span class="req"> *</span></span>
            <input class="input input-lg" id="input-login" placeholder="Seu usuário de acesso" autocomplete="username" value="${esc(state.loginPrefill)}" />
          </div>
          <div class="field">
            <span class="field-label">Senha<span class="req"> *</span></span>
            <input class="input input-lg" id="input-senha" type="password" placeholder="Sua senha" autocomplete="current-password" />
          </div>

          <button class="btn btn-primary btn-block btn-lg" id="btn-entrar" ${state.saving ? 'disabled' : ''}>
            ${state.saving ? '⏳ Entrando...' : 'Entrar'}
          </button>
          <div class="auth-switch">Ainda não tem conta? <button class="link-btn" id="btn-ir-cadastro">Cadastre-se</button></div>
        </div>
      </main>
    </div>
  `;

  const inputLogin = document.getElementById('input-login');
  const inputSenha = document.getElementById('input-senha');
  const btnEntrar = document.getElementById('btn-entrar');

  function tentarLogin() {
    if (!inputLogin.value.trim() || !inputSenha.value) return;
    fazerLogin(inputLogin.value.trim(), inputSenha.value);
  }
  btnEntrar.addEventListener('click', tentarLogin);
  inputSenha.addEventListener('keydown', (e) => { if (e.key === 'Enter') tentarLogin(); });
  document.getElementById('btn-ir-cadastro').addEventListener('click', () => {
    setState({ telaAuth: 'cadastro', cadastroErro: '', cadastroMsg: '' });
  });
}

function renderCadastro() {
  app.innerHTML = `
    <div class="auth-split">
      ${authHeroHtml()}
      <main class="auth-panel">
      <div class="login-box">
        <div class="auth-mobile-brand"><div class="header-icon">⚠️</div><div><div class="header-title">Sistema de RNC</div><div class="header-sub">Chapecó Soluções Industriais</div></div></div>
        <h1>Criar conta</h1>
        <p>Crie seu acesso informando o setor em que você trabalha. O perfil de usuário é definido automaticamente.</p>

        ${state.cadastroErro ? `<div class="error-box">${esc(state.cadastroErro)}</div>` : ''}

        <div class="field">
          <span class="field-label">Nome completo<span class="req"> *</span></span>
          <input class="input" id="c-nome" placeholder="Ex: Carlos Silva" />
        </div>
        <div class="field">
          <span class="field-label">E-mail<span class="req"> *</span></span>
          <input class="input" id="c-email" type="email" placeholder="nome@empresa.com.br" autocomplete="email" />
        </div>
        <div class="field">
          <span class="field-label">Usuário (login)<span class="req"> *</span></span>
          <input class="input" id="c-login" placeholder="Ex: carlos.silva" autocomplete="username" />
        </div>
        <div class="form-row">
          <div class="field">
            <span class="field-label">Senha<span class="req"> *</span></span>
            <input class="input" id="c-senha" type="password" placeholder="mín. 4 caracteres" autocomplete="new-password" />
          </div>
          <div class="field">
            <span class="field-label">Confirmar senha<span class="req"> *</span></span>
            <input class="input" id="c-senha2" type="password" placeholder="repita a senha" autocomplete="new-password" />
          </div>
        </div>

        <div class="field">
          <span class="field-label">Setor<span class="req"> *</span></span>
          <select class="input" id="c-setor">
            <option value="">Selecione seu setor</option>
            ${SETORES.map(s => `<option value="${s}">${s}</option>`).join('')}
          </select>
          <div class="hint">Seu setor será associado ao seu usuário e usado como padrão nas RNCs.</div>
        </div>

        <button class="btn btn-primary btn-block" id="btn-cadastrar" ${state.saving ? 'disabled' : ''}>
          ${state.saving ? '⏳ Criando...' : 'Criar conta'}
        </button>
        <div class="auth-switch">Já tem conta? <button class="link-btn" id="btn-ir-login">Entrar</button></div>
      </div>
      </main>
    </div>
  `;

  document.getElementById('btn-ir-login').addEventListener('click', () => {
    setState({ telaAuth: 'login', cadastroErro: '', cadastroMsg: '' });
  });

  document.getElementById('btn-cadastrar').addEventListener('click', () => {
    const nome = document.getElementById('c-nome').value.trim();
    const email = document.getElementById('c-email').value.trim();
    const login = document.getElementById('c-login').value.trim();
    const senha = document.getElementById('c-senha').value;
    const senha2 = document.getElementById('c-senha2').value;
    const setor = document.getElementById('c-setor').value;

    if (!nome || !email || !login || !senha || !setor) {
      setState({ cadastroErro: 'Preencha todos os campos obrigatórios, incluindo o setor.' });
      return;
    }
    if (!document.getElementById('c-email').checkValidity()) { document.getElementById('c-email').reportValidity(); return; }
    if (senha !== senha2) {
      setState({ cadastroErro: 'As senhas não conferem.' });
      return;
    }
    registrarConta({ nome, email, login, senha, setor });
  });
}

function renderShell() {
  const isAdmin = state.usuario.perfil === 'admin';

  // Navegação organizada por tarefa, mantendo Melhorias separada do fluxo de RNC.
  const navGroups = [
    { titulo: 'Acompanhar', itens: [
      { view: 'lista', icon: '📋', label: 'RNCs' },
      { view: 'melhorias', icon: '💡', label: 'Melhorias' },
    ]},
    { titulo: 'Abrir solicitação', itens: [
      { view: 'novo', icon: '➕', label: 'Nova RNC' },
      { view: 'melhorias_novo', icon: '🛠️', label: 'Nova sugestão' },
    ]},
    { titulo: 'Análise', itens: [
      { view: 'dashboard', icon: '📊', label: 'Indicadores', show: isAdmin },
    ]},
    { titulo: 'Administração', itens: [
      { view: 'usuarios', icon: '👥', label: 'Usuários', show: isAdmin },
      { view: 'emails_usuarios', icon: '✉️', label: 'E-mails dos usuários', show: isAdmin },
    ]},
    { titulo: 'Ajuda', itens: [
      { view: 'tutorial', icon: '📖', label: 'Tutorial' },
    ]},
  ].map(g => ({ ...g, itens: g.itens.filter(i => i.show !== false) })).filter(g => g.itens.length);

  const navAtivo = v => state.view === v ||
    (v === 'melhorias' && state.view === 'melhorias_detalhe') ||
    (v === 'lista' && state.view === 'detalhe');
  const navBtn = i => `
    <button type="button" class="nav-item ${navAtivo(i.view) ? 'active' : ''}" data-view="${i.view}" ${navAtivo(i.view) ? 'aria-current="page"' : ''}>
      <span class="nav-icon" aria-hidden="true">${i.icon}</span><span class="nav-label">${i.label}</span>
    </button>`;
  const emMelhorias = state.view.startsWith('melhorias');
  const maisAtivo = ['dashboard', 'usuarios', 'emails_usuarios', 'tutorial'].includes(state.view);
  const mobileNav = [
    { view: 'lista', icon: '📋', label: 'RNCs', active: navAtivo('lista') },
    { view: 'melhorias', icon: '💡', label: 'Melhorias', active: navAtivo('melhorias') },
    { action: 'novo', icon: '＋', label: 'Novo', active: ['novo', 'melhorias_novo'].includes(state.view) },
    { action: 'mais', icon: '•••', label: 'Mais', active: maisAtivo },
  ];

  const iniciais = (state.usuario.nome || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();

  const navHtml = navGroups.map(g => `
    <div class="sidebar-group-title">${g.titulo}</div>
    ${g.itens.map(navBtn).join('')}`).join('');
  const bottomNavHtml = mobileNav.map(i => i.view
    ? navBtn(i)
    : `<button type="button" class="nav-item nav-action ${i.active ? 'active' : ''}" data-action="${i.action}" ${i.active ? 'aria-current="page"' : ''}><span class="nav-icon" aria-hidden="true">${i.icon}</span><span class="nav-label">${i.label}</span></button>`
  ).join('');

  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="sidebar-brand">
          <div class="header-icon">⚠️</div>
          <div>
            <div class="header-title">Chapecó Soluções</div>
            <div class="header-sub">Qualidade e Melhorias</div>
          </div>
        </div>
        <nav class="sidebar-nav" aria-label="Menu principal">${navHtml}</nav>
        <div class="sidebar-footer">
          <div class="sidebar-user">
            <div class="user-avatar">${esc(iniciais)}</div>
            <div class="user-info">
              <div class="header-profile-name">${esc(state.usuario.nome)}</div>
              <div class="user-role">${isAdmin ? 'Gestor da Qualidade' : 'Setor ' + esc(state.usuario.setor || '—')}</div>
            </div>
          </div>
          <button type="button" class="btn-logout" id="btn-sair-sidebar"><span>🚪</span> Sair do sistema</button>
        </div>
      </aside>
      <div class="main-wrap">
        <div class="topbar">
          <div class="header-brand">
            <div class="header-icon">${emMelhorias ? '💡' : '⚠️'}</div>
            <div>
              <div class="header-title">${emMelhorias ? 'Melhorias' : 'RNC'}</div>
              <div class="header-sub">${emMelhorias ? 'Máquinas fabricadas pela Chapecó Soluções' : 'Não Conformidades'}</div>
            </div>
          </div>
          <button type="button" class="header-profile" id="btn-sair-mobile">
            <div class="header-profile-name">${esc(state.usuario.nome)}</div>
            <div>Sair</div>
          </button>
        </div>
        <div class="content" id="content"></div>
        <nav class="bottom-nav" aria-label="Navegação principal">${bottomNavHtml}</nav>
      </div>
    </div>
  `;

  const navegar = view => {
    if (state.view === 'dashboard' && view !== 'dashboard') destruirGraficos();
    if (state.view === 'melhorias_novo' && view !== 'melhorias_novo' && window.__melStopVideo) {
      window.__melStopVideo();
      window.__melStopVideo = null;
    }
    if (view === 'usuarios' || view === 'emails_usuarios') carregarUsuarios();
    if (view === 'dashboard') carregarEstatisticas();
    if (view === 'melhorias_novo') { melDraft = melNovoDraft(); mel = { ...mel, aviso: '', erro: '' }; carregarMelhorias(); }
    if (view === 'melhorias') { mel = { ...mel, aviso: '', erro: '', pagina: 1 }; carregarMelhorias(); }
    if (view === 'novo') { formDraft = novoFormDraft(); novoStep = 1; }
    setState({ view, aviso: '' });
  };
  app.querySelectorAll('.nav-item[data-view]').forEach(btn => btn.addEventListener('click', () => navegar(btn.dataset.view)));

  const abrirMenuMobile = tipo => {
    const secoes = tipo === 'novo'
      ? [{ titulo: 'Criar novo registro', itens: [
          { view: 'novo', icon: '➕', label: 'Abrir uma RNC' },
          { view: 'melhorias_novo', icon: '🛠️', label: 'Enviar uma sugestão de melhoria' },
        ] }]
      : [
          ...(isAdmin ? [{ titulo: 'Gestão', itens: [
            { view: 'dashboard', icon: '📊', label: 'Indicadores' },
            { view: 'usuarios', icon: '👥', label: 'Usuários' },
            { view: 'emails_usuarios', icon: '✉️', label: 'E-mails dos usuários' },
          ] }] : []),
          { titulo: 'Ajuda', itens: [{ view: 'tutorial', icon: '📖', label: 'Tutorial do sistema' }] },
        ];
    const overlay = document.createElement('div');
    overlay.className = 'mobile-menu-overlay';
    overlay.innerHTML = `<section class="mobile-menu-sheet" role="dialog" aria-modal="true" aria-label="${tipo === 'novo' ? 'Criar novo registro' : 'Mais opções'}">
      <div class="mobile-menu-grabber" aria-hidden="true"></div>
      <div class="mobile-menu-heading"><div><span>${tipo === 'novo' ? 'ATALHOS' : 'MENU'}</span><h2>${tipo === 'novo' ? 'O que deseja abrir?' : 'Mais opções'}</h2></div><button type="button" class="mobile-menu-close" aria-label="Fechar menu">×</button></div>
      ${secoes.map(s => `<div class="mobile-menu-section"><div class="mobile-menu-section-title">${s.titulo}</div>${s.itens.map(i => `<button type="button" class="mobile-menu-link" data-view="${i.view}"><span class="mobile-menu-link-icon" aria-hidden="true">${i.icon}</span><span>${i.label}</span><span class="mobile-menu-chevron" aria-hidden="true">›</span></button>`).join('')}</div>`).join('')}
    </section>`;
    app.appendChild(overlay);
    const fechar = () => { document.removeEventListener('keydown', tecla); overlay.remove(); };
    const tecla = e => { if (e.key === 'Escape') fechar(); };
    overlay.addEventListener('click', e => { if (e.target === overlay) fechar(); });
    overlay.querySelector('.mobile-menu-close').addEventListener('click', fechar);
    overlay.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => { const view = btn.dataset.view; fechar(); navegar(view); }));
    document.addEventListener('keydown', tecla);
    overlay.querySelector('.mobile-menu-close').focus();
  };
  app.querySelectorAll('.bottom-nav [data-action]').forEach(btn => btn.addEventListener('click', () => abrirMenuMobile(btn.dataset.action)));
  document.getElementById('btn-sair-sidebar').addEventListener('click', fazerLogout);
  document.getElementById('btn-sair-mobile').addEventListener('click', fazerLogout);

  const content = document.getElementById('content');
  if (state.error) {
    content.innerHTML = `<div class="error-box">${esc(state.error)}</div>`;
  }

  const wrap = document.createElement('div');
  wrap.className = `view-${state.view}`;
  content.appendChild(wrap);

  if (state.view === 'lista') renderLista(wrap);
  else if (state.view === 'novo') renderNovo(wrap);
  else if (state.view === 'detalhe') renderDetalhe(wrap);
  else if (state.view === 'usuarios') renderUsuarios(wrap);
  else if (state.view === 'emails_usuarios') renderEmailsUsuarios(wrap);
  else if (state.view === 'dashboard') renderDashboard(wrap);
  else if (state.view === 'tutorial') renderTutorial(wrap);
  else if (state.view.startsWith('melhorias')) renderMelhorias(wrap, state.view);

  renderTourGuiado();
}

// ---------- Tutorial por nível de acesso ----------
function renderTutorial(container) {
  const isAdmin = state.usuario.perfil === 'admin';
  const setor = state.usuario.setor || 'seu setor';
  const html = `
    <section class="tutorial-intro">
      <span class="tutorial-kicker">CENTRAL DE AJUDA</span>
      <h2>Como usar o Sistema de RNC</h2>
      <p>Um guia rápido para encontrar suas tarefas e acompanhar cada não conformidade até a conclusão.</p>
      <div class="tutorial-role"><span>${isAdmin ? '📊' : '🏭'}</span><div><small>SEU PERFIL DE ACESSO</small><strong>${isAdmin ? 'Gestor da Qualidade' : `Usuário de campo · ${esc(setor)}`}</strong></div></div>
      <button type="button" class="btn btn-primary tutorial-start" id="btn-iniciar-tour">✨ Fazer tour guiado</button>
    </section>

    <section class="tutorial-section">
      <div class="tutorial-section-title"><span>01</span><div><h3>Orientações para todos</h3><p>Use estes passos em qualquer RNC.</p></div></div>
      <div class="tutorial-cards">
        <article class="tutorial-card"><span class="tutorial-icon">💡</span><div><h4>Sugerir melhoria para uma máquina fabricada</h4><p>A aba <strong>Melhorias</strong> é para sugestões sobre máquinas que a Chapecó Soluções fabrica. Informe o modelo ou identificação da máquina e descreva a oportunidade de melhoria. Não use esta área para equipamentos de uso interno da empresa.</p></div></article>
        <article class="tutorial-card"><span class="tutorial-icon">📋</span><div><h4>Encontrar e acompanhar uma RNC</h4><ol><li>Abra <strong>RNCs</strong> no menu.</li><li>Use <strong>Filtros</strong> para procurar por título, descrição, setor, categoria, severidade, período ou atraso.</li><li>Selecione uma RNC para ver os dados, a etapa atual, os prazos, as devolutivas e o histórico.</li></ol></div></article>
        <article class="tutorial-card"><span class="tutorial-icon">🧭</span><div><h4>Entender as etapas</h4><p><strong>Abertura → Classificação → Tratamento → Verificação → Concluída.</strong> O indicador no detalhe mostra onde a RNC está. A área <strong>Próxima ação</strong> informa quem deve agir.</p><p class="tutorial-note">Se uma RNC estiver bloqueada ou reprovada, leia a orientação no detalhe antes de continuar.</p></div></article>
        <article class="tutorial-card"><span class="tutorial-icon">💬</span><div><h4>Usar devolutivas</h4><p>As devolutivas são mensagens entre o setor e a Qualidade. Elas ficam registradas no detalhe e ajudam a esclarecer o tratamento; enviar uma mensagem não altera a etapa da RNC.</p></div></article>
      </div>
    </section>

    ${isAdmin ? `
      <section class="tutorial-section">
        <div class="tutorial-section-title"><span>02</span><div><h3>Gestor da Qualidade</h3><p>Você acompanha e conduz as RNCs de todos os setores.</p></div></div>
        <div class="tutorial-cards">
          <article class="tutorial-card"><span class="tutorial-icon">🎯</span><div><h4>Classificar e encaminhar</h4><ol><li>Em <strong>RNCs</strong>, abra uma ocorrência com status <strong>Aberta</strong>.</li><li>Revise os dados e escolha a categoria, o setor responsável, o responsável pelo tratamento, a prioridade e os prazos.</li><li>Registre a orientação ao setor e clique para classificar. A RNC segue para tratamento.</li></ol></div></article>
          <article class="tutorial-card"><span class="tutorial-icon">✅</span><div><h4>Verificar o tratamento</h4><ol><li>Abra as RNCs em <strong>Aguardando verificação</strong> e confira as ações registradas.</li><li>Marque se a ação foi eficaz e registre suas evidências ou comentários.</li><li>Se eficaz, a RNC é concluída. Se não, informe o motivo e um novo prazo para o setor refazer o tratamento.</li></ol></div></article>
          <article class="tutorial-card"><span class="tutorial-icon">✏️</span><div><h4>Abrir e editar RNCs</h4><p>Você também pode abrir uma RNC em <strong>Nova RNC</strong>. No detalhe, use <strong>Editar registro</strong> para corrigir as informações da ocorrência e <strong>Adicionar evidências</strong> para anexar fotos, vídeos e arquivos. Tudo fica no histórico.</p></div></article>
          <article class="tutorial-card"><span class="tutorial-icon">🔓</span><div><h4>Desbloquear uma RNC</h4><p>Quando o prazo do setor vence, a RNC fica bloqueada. Abra o detalhe, informe um novo prazo e, se necessário, o motivo. Só a Qualidade pode liberar a continuação.</p></div></article>
          <article class="tutorial-card"><span class="tutorial-icon">📈</span><div><h4>Dashboard e usuários</h4><p><strong>Dashboard</strong> apresenta indicadores e filtros gerenciais. Em <strong>Usuários</strong>, você pode criar contas, escolher o perfil e o setor, e ativar ou desativar acessos.</p><p class="tutorial-note">O cadastro público cria usuário de campo. Contas de Gestor da Qualidade são criadas por esta área.</p></div></article>
        </div>
      </section>
    ` : `
      <section class="tutorial-section">
        <div class="tutorial-section-title"><span>02</span><div><h3>Usuário de campo</h3><p>Registre ocorrências e trate as RNCs encaminhadas ao seu setor.</p></div></div>
        <div class="tutorial-cards">
          <article class="tutorial-card"><span class="tutorial-icon">➕</span><div><h4>Abrir uma RNC</h4><ol><li>Selecione <strong>Nova RNC</strong> e preencha o título, a origem, o setor e o local.</li><li>Informe os dados do produto e reincidência, se souber.</li><li>Descreva o problema, a severidade percebida e a ação imediata já tomada.</li><li>Anexe fotos ou vídeo, revise e envie para a Qualidade.</li></ol><p class="tutorial-note">Os campos com asterisco são obrigatórios. Após o envio, anote o número da RNC para acompanhar.</p></div></article>
          <article class="tutorial-card"><span class="tutorial-icon">🛠️</span><div><h4>Tratar uma RNC do seu setor</h4><ol><li>Abra a RNC encaminhada ao seu setor e confira a orientação e os prazos.</li><li>Na etapa <strong>Tratamento</strong>, registre a correção imediata, a causa raiz e a ação corretiva.</li><li>Informe os responsáveis e os prazos solicitados.</li><li>Envie o tratamento para a Qualidade verificar.</li></ol><p class="tutorial-note">Se a Qualidade reprovar a eficácia, leia o motivo, ajuste o tratamento e envie novamente. Se o prazo vencer, peça à Qualidade o desbloqueio.</p></div></article>
        </div>
      </section>
    `}

    <section class="tutorial-help"><strong>Precisa de ajuda?</strong><span>Abra o detalhe da RNC e consulte a seção <em>Próxima ação</em>, os prazos e o histórico. Eles mostram o que falta e quem deve agir.</span></section>
  `;
  container.innerHTML = html;
  document.getElementById('btn-iniciar-tour')?.addEventListener('click', iniciarTourGuiado);
}

// ---------- Tour guiado por perfil ----------
function passosTour() {
  const comuns = [
    { view: 'tutorial', selector: '.nav-item[data-view="lista"]', title: 'Acompanhe as RNCs', text: 'Aqui você consulta as ocorrências, confere a etapa atual e abre os detalhes de cada registro.' },
    { view: 'lista', selector: '#btn-toggle-filtros', title: 'Encontre o que precisa', text: 'Use os filtros para localizar uma RNC por setor, categoria, severidade, período ou atraso.' },
  ];
  if (state.usuario.perfil === 'admin') return [...comuns,
    { view: 'lista', selector: '.stat-grid', title: 'Veja a fila por etapa', text: 'Estes indicadores resumem quantas RNCs estão em cada etapa. Clique em um deles para filtrar a fila.' },
    { view: 'lista', selector: '.nav-item[data-view="dashboard"]', title: 'Analise os indicadores', text: 'No Dashboard você acompanha os números e tendências gerais da Qualidade.' },
    { view: 'dashboard', selector: '.nav-item[data-view="usuarios"]', title: 'Gerencie os acessos', text: 'Abra Usuários para criar contas, definir perfil e setor e controlar os acessos.' },
    { view: 'usuarios', selector: '.view-usuarios h2', title: 'Contas e permissões', text: 'Aqui você administra os usuários do sistema. O conteúdo disponível depende do seu perfil de acesso.' },
  ];
  return [...comuns,
    { view: 'lista', selector: '.nav-item[data-view="novo"]', title: 'Registre uma ocorrência', text: 'Toque em Nova RNC para preencher os dados do problema e enviar para a Qualidade.' },
    { view: 'novo', selector: '#stepper', title: 'Preencha por etapas', text: 'O formulário orienta o preenchimento em etapas, permite anexar evidências e revisar antes do envio.' },
    { view: 'novo', selector: '.wizard-progress', title: 'Acompanhe o andamento', text: 'Depois do envio, volte à lista para consultar atualizações, prazos e orientações da Qualidade.' },
  ];
}

function iniciarTourGuiado() {
  tourGuiado = { index: 0, steps: passosTour() };
  irParaPassoTour();
}

function irParaPassoTour() {
  if (!tourGuiado) return;
  const step = tourGuiado.steps[tourGuiado.index];
  if (step.view !== state.view) { prepararViewTour(step.view); return; }
  renderTourGuiado();
}

function prepararViewTour(view) {
  if (view === 'usuarios') carregarUsuarios();
  if (view === 'dashboard') carregarEstatisticas();
  if (view === 'novo') { formDraft = novoFormDraft(); novoStep = 1; }
  setState({ view, aviso: '' });
}

function renderTourGuiado() {
  document.querySelector('.tour-backdrop')?.remove();
  if (!tourGuiado || !state.usuario) return;
  const step = tourGuiado.steps[tourGuiado.index];
  const target = [...document.querySelectorAll(step.selector)].find(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0) || document.querySelector('.content');
  if (!target) return;
  target.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
  const rect = target.getBoundingClientRect();
  const tipWidth = Math.min(360, window.innerWidth - 32);
  const left = Math.max(16, Math.min(rect.left, window.innerWidth - tipWidth - 16));
  const tipHeight = 190;
  let top = rect.bottom + 14;
  if (top + tipHeight > window.innerHeight - 12) top = Math.max(12, rect.top - tipHeight - 14);
  const final = tourGuiado.index === tourGuiado.steps.length - 1;
  const layer = document.createElement('div');
  layer.className = 'tour-backdrop';
  layer.innerHTML = `<div class="tour-spotlight" style="left:${Math.max(4, rect.left - 6)}px;top:${Math.max(4, rect.top - 6)}px;width:${rect.width + 12}px;height:${rect.height + 12}px"></div>
    <section class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" style="left:${left}px;top:${top}px;width:${tipWidth}px">
      <div class="tour-card-top"><span>TOUR GUIADO</span><button type="button" class="tour-close" aria-label="Fechar tour">×</button></div>
      <div class="tour-progress">Etapa ${tourGuiado.index + 1} de ${tourGuiado.steps.length}</div><h3 id="tour-title">${step.title}</h3><p>${step.text}</p>
      <div class="tour-actions"><button type="button" class="tour-skip">Encerrar</button><button type="button" class="btn btn-primary tour-next">${final ? 'Concluir' : 'Próximo →'}</button></div>
    </section>`;
  document.body.appendChild(layer);
  const fechar = () => { tourGuiado = null; layer.remove(); };
  layer.querySelector('.tour-close').addEventListener('click', fechar);
  layer.querySelector('.tour-skip').addEventListener('click', fechar);
  layer.querySelector('.tour-next').addEventListener('click', () => {
    if (final) { fechar(); return; }
    const next = tourGuiado.steps[tourGuiado.index + 1];
    tourGuiado.index++;
    if (next.view !== state.view) prepararViewTour(next.view);
    else renderTourGuiado();
  });
}

// ---------- Lista ----------
function renderLista(container) {
  const isAdmin = state.usuario.perfil === 'admin';

  const counts = {};
  Object.keys(STATUS_META).forEach(k => { counts[k] = state.estatisticas ? (state.estatisticas.por_status[k] || 0) : 0; });
  if (!state.estatisticas) {
    state.rncs.forEach(r => { if (counts[r.status] !== undefined) counts[r.status]++; });
  }

  let html = state.aviso ? `<div class="success-box">✅ ${esc(state.aviso)}</div>` : '';
  if (isAdmin) {
    html += `<div class="stat-grid">`;
    Object.entries(STATUS_META).forEach(([key, meta]) => {
      html += `
        <div class="stat-card" data-filtro="${key}" style="border-color:${state.filtros.status === key ? meta.color : 'var(--border)'}">
          <div class="stat-num" style="color:${meta.color}">${counts[key]}</div>
          <div class="stat-label">${meta.label}</div>
        </div>`;
    });
    html += `</div>`;
  }

  html += `
    <div class="list-header">
      <h2>${isAdmin ? 'Todas as RNCs' : 'Minhas RNCs e do meu setor'} ${state.totalRncs ? `<span style="color:var(--text-muted);font-weight:400;font-size:0.8125rem;">(${state.totalRncs})</span>` : ''}</h2>
      <div style="display:flex;gap:0.5rem;">
        <button class="btn btn-subtle btn-sm" id="btn-toggle-filtros">🔎 Filtros</button>
        <button class="btn btn-primary btn-sm" id="btn-nova">+ Nova RNC</button>
      </div>
    </div>`;

  if (state.mostrarFiltros) {
    html += `
      <div class="filter-panel">
        <div class="filter-row">
          <input class="input" id="fl-busca" placeholder="Buscar por título/descrição" value="${esc(state.filtros.busca)}" />
          <select id="fl-setor">
            <option value="">Todos os setores</option>
            ${SETORES.map(s => `<option value="${s}" ${state.filtros.setor === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
        <div class="filter-row">
          <select id="fl-categoria">
            <option value="">Todas as categorias</option>
            ${CATEGORIAS.map(c => `<option value="${c}" ${state.filtros.categoria === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
          <select id="fl-severidade">
            <option value="">Qualquer severidade</option>
            ${SEVERIDADES.map(s => `<option value="${s.id}" ${state.filtros.severidade === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}
          </select>
        </div>
        <div class="filter-row">
          <select id="fl-origem">
            <option value="">Qualquer origem</option>
            ${ORIGENS.map(o => `<option value="${o.id}" ${state.filtros.origem === o.id ? 'selected' : ''}>${o.label}</option>`).join('')}
          </select>
        </div>
        <div class="filter-row">
          <div>
            <span class="field-label" style="margin-bottom:0.25rem;">De</span>
            <input class="input" type="date" id="fl-data-ini" value="${esc(state.filtros.data_inicio)}" />
          </div>
          <div>
            <span class="field-label" style="margin-bottom:0.25rem;">Até</span>
            <input class="input" type="date" id="fl-data-fim" value="${esc(state.filtros.data_fim)}" />
          </div>
        </div>
        <label class="filter-check">
          <input type="checkbox" id="fl-atrasadas" ${state.filtros.atrasadas ? 'checked' : ''} /> Mostrar apenas atrasadas
        </label>
        <div style="display:flex;gap:0.5rem;margin-top:0.75rem;">
          <button class="btn btn-primary btn-sm" id="btn-aplicar-filtros">Aplicar</button>
          <button class="btn btn-ghost btn-sm" id="btn-limpar-filtros">Limpar</button>
        </div>
      </div>`;
  }

  if (state.rncs.length === 0) {
    html += `
      <div class="empty-state">
        ${isAdmin ? 'Nenhuma RNC encontrada com esses filtros.' : 'Nenhuma RNC aberta ainda. Toque em "Nova RNC" para registrar uma ocorrência.'}
      </div>`;
  } else {
    html += `<div class="rnc-list">`;
    state.rncs.forEach(rnc => { html += rncCardHtml(rnc); });
    html += `</div>`;
  }

  if (state.totalPaginas > 1) {
    html += `
      <div class="pagination">
        <button class="btn btn-subtle btn-sm" id="btn-pag-ant" ${state.pagina <= 1 ? 'disabled' : ''}>← Anterior</button>
        <span>Página ${state.pagina} de ${state.totalPaginas}</span>
        <button class="btn btn-subtle btn-sm" id="btn-pag-prox" ${state.pagina >= state.totalPaginas ? 'disabled' : ''}>Próxima →</button>
      </div>`;
  }

  container.innerHTML = html;

  if (!isAdmin) {
    document.getElementById('btn-nova')?.addEventListener('click', () => { formDraft = novoFormDraft(); novoStep = 1; setState({ view: 'novo', aviso: '' }); });
  }
  document.getElementById('btn-toggle-filtros').addEventListener('click', () => setState({ mostrarFiltros: !state.mostrarFiltros }));
  container.querySelectorAll('.stat-card').forEach(el => {
    el.addEventListener('click', () => {
      const key = el.dataset.filtro;
      const novoStatus = state.filtros.status === key ? '' : key;
      setState({ filtros: { ...state.filtros, status: novoStatus }, pagina: 1 });
      carregarRncs();
    });
  });
  container.querySelectorAll('.rnc-card').forEach(el => {
    el.addEventListener('click', () => setState({ view: 'detalhe', selectedId: parseInt(el.dataset.id, 10), aviso: '' }));
  });
  document.getElementById('btn-aplicar-filtros')?.addEventListener('click', () => {
    const filtros = {
      busca: document.getElementById('fl-busca').value.trim(),
      setor: document.getElementById('fl-setor').value,
      categoria: document.getElementById('fl-categoria').value,
      severidade: document.getElementById('fl-severidade').value,
      origem: document.getElementById('fl-origem').value,
      status: state.filtros.status,
      data_inicio: document.getElementById('fl-data-ini').value,
      data_fim: document.getElementById('fl-data-fim').value,
      atrasadas: document.getElementById('fl-atrasadas').checked,
    };
    setState({ filtros, pagina: 1 });
    carregarRncs();
  });
  document.getElementById('btn-limpar-filtros')?.addEventListener('click', () => {
    setState({ filtros: { busca: '', setor: '', categoria: '', severidade: '', status: '', origem: '', data_inicio: '', data_fim: '', atrasadas: false }, pagina: 1 });
    carregarRncs();
  });
  document.getElementById('btn-pag-ant')?.addEventListener('click', () => { setState({ pagina: state.pagina - 1 }); carregarRncs(); });
  document.getElementById('btn-pag-prox')?.addEventListener('click', () => { setState({ pagina: state.pagina + 1 }); carregarRncs(); });
}

function rncCardHtml(rnc) {
  const meta = STATUS_META[rnc.status];
  const sev = SEVERIDADES.find(s => s.id === rnc.severidade);
  const primeiraFoto = (rnc.anexos || []).find(a => a.tipo === 'foto');
  const naoLidas = (rnc.devolutivas || []).length;
  return `
    <div class="card rnc-card" data-id="${rnc.id}">
      ${primeiraFoto
        ? `<img class="rnc-thumb" src="${esc(primeiraFoto.caminho_arquivo)}" alt="">`
        : `<div class="rnc-thumb-empty">🖼️</div>`}
      <div style="flex:1; min-width:0;">
        <div class="rnc-title-row">
          <div class="rnc-title">${esc(rnc.titulo)}</div>
          ${sev ? `<span style="width:0.5rem;height:0.5rem;border-radius:0.25rem;background:${sev.color};flex-shrink:0;margin-top:0.3125rem;"></span>` : ''}
        </div>
        <div class="rnc-sub">${esc(rnc.numero_rnc)} · ${state.usuario.perfil === 'admin' ? esc(rnc.autor_nome) + ' · ' : ''}${esc(rnc.setor_origem)} · ${formatDate(rnc.data_abertura)}</div>
        <span class="badge" style="color:${meta.color};background:${meta.color}1E;border-color:${meta.color}40">${meta.label}</span>
        ${rnc.atrasada ? `<span class="badge badge-atrasada" style="margin-left:0.375rem;">⏰ Atrasada</span>` : ''}
        ${rnc.setor_responsavel ? `<span class="badge" style="color:var(--text-muted);background:#8B96A51E;border-color:#8B96A540;margin-left:0.375rem;">→ ${esc(rnc.setor_responsavel)}</span>` : ''}
        ${naoLidas > 0 ? `<span class="badge" style="color:var(--green);background:#4E9E771E;border-color:#4E9E7740;margin-left:0.375rem;">💬 ${naoLidas}</span>` : ''}
      </div>
    </div>`;
}

// ---------- Nova RNC ----------
const WIZARD_STEPS = [
  { label: 'Ocorrência' },
  { label: 'Produto' },
  { label: 'Descrição' },
  { label: 'Evidências' },
];

function renderNovo(container) {
  if (window.__rncStopVideo) window.__rncStopVideo(); // desliga a câmera de uma tela anterior
  if (!formDraft) formDraft = novoFormDraft();
  const d = formDraft;
  if (!novoStep) novoStep = 1;

  const stepperHtml = WIZARD_STEPS.map((s, i) => {
    const n = i + 1;
    const line = i < WIZARD_STEPS.length - 1 ? '<span class="step-line"></span>' : '';
    return `<div class="step-dot" data-step="${n}"><span class="step-circle">${n}</span><span class="step-label">${s.label}</span></div>${line}`;
  }).join('');

  container.innerHTML = `
    <button class="back-link" id="btn-voltar">← Cancelar</button>
    <h2 style="font-size:1.1875rem;font-weight:700;margin:0 0 0.25rem;">Abrir RNC</h2>
    <p style="font-size:0.8125rem;color:var(--text-muted);margin:0 0 1.125rem;">Registre a ocorrência com o máximo de detalhes — isso agiliza a análise da qualidade.</p>

    <div class="wizard-progress">
      <div class="wizard-progress-text">Etapa <strong id="wiz-step-num">1</strong> de ${WIZARD_STEPS.length} · <span id="wiz-step-title">${WIZARD_STEPS[0].label}</span></div>
      <div class="wizard-progress-bar"><div class="wizard-progress-fill" id="wiz-fill"></div></div>
      <div class="stepper" id="stepper">${stepperHtml}</div>
    </div>

    <div id="wiz-erro" class="error-box hidden"></div>

    <div class="wizard-step" data-step="1">
      <div class="field">
        <span class="field-label">Título da ocorrência<span class="req"> *</span></span>
        <input class="input" id="f-titulo" placeholder="Ex: Vazamento na linha 3" value="${esc(d.titulo)}" />
      </div>

      <span class="field-label">Origem da não conformidade<span class="req"> *</span></span>
      <div class="pill-grid" id="f-origem-grid" style="grid-template-columns:1fr 1fr 1fr;">
        ${ORIGENS.map(o => `<div class="pill ${d.origem === o.id ? 'active' : ''}" data-origem="${o.id}">${o.label}</div>`).join('')}
      </div>

      <div id="f-fornecedor-wrap" class="field ${d.origem === 'interna' ? 'hidden' : ''}">
        <span class="field-label">Nome do Fornecedor/Cliente</span>
        <input class="input" id="f-fornecedor" placeholder="Nome da empresa" value="${esc(d.nome_fornecedor_cliente)}" />
      </div>

      <div class="form-row">
        <div class="field">
          <span class="field-label">Setor de origem<span class="req"> *</span></span>
          <select id="f-setor">${SETORES.map(s => `<option value="${s}" ${d.setor === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        </div>
        <div class="field">
          <span class="field-label">Local exato<span class="req"> *</span></span>
          <input class="input" id="f-local" placeholder="Ex: Galpão B, máquina 4" value="${esc(d.local)}" />
        </div>
      </div>
    </div>

    <div class="wizard-step hidden" data-step="2">
      <p class="hint" style="margin:0 0 1rem;">Informe a máquina fabricada relacionada, se aplicável, e os dados de rastreabilidade do produto.</p>
      <div class="field">
        <span class="field-label">Máquina fabricada relacionada (opcional)</span>
        <select id="f-maquina-fabricada"><option value="">Não se aplica / selecione</option>${MAQUINAS_FABRICADAS.map(m => `<option value="${esc(m)}" ${d.maquina_fabricada === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
      </div>
      <div class="form-row">
        <div class="field">
          <span class="field-label">Código do produto</span>
          <input class="input" id="f-cod-produto" placeholder="Ex: 25358" value="${esc(d.codigo_produto)}" />
        </div>
        <div class="field">
          <span class="field-label">OP/Lote</span>
          <input class="input" id="f-op-lote" placeholder="Ex: OP 3500" value="${esc(d.op_lote)}" />
        </div>
      </div>
      <div class="field">
        <span class="field-label">Descrição do produto</span>
        <input class="input" id="f-desc-produto" placeholder="Ex: Porca SMS circular 2&quot; inox 304" value="${esc(d.descricao_produto)}" />
      </div>

      <span class="field-label">Reincidente?</span>
      <div class="pill-grid" id="f-reincidente-grid" style="grid-template-columns:1fr 1fr;">
        <div class="pill ${!d.reincidente ? 'active' : ''}" data-reinc="0">Não</div>
        <div class="pill ${d.reincidente ? 'active' : ''}" data-reinc="1">Sim</div>
      </div>
      <div id="f-rnc-anterior-wrap" class="field ${!d.reincidente ? 'hidden' : ''}">
        <span class="field-label">Nº da RNC anterior</span>
        <input class="input" id="f-rnc-anterior" placeholder="Ex: 2026-388" value="${esc(d.rnc_anterior)}" />
      </div>
    </div>

    <div class="wizard-step hidden" data-step="3">
      <div class="field">
        <span class="field-label">Descrição do problema<span class="req"> *</span></span>
        <textarea id="f-descricao" placeholder="O que aconteceu, quando foi percebido, possíveis causas...">${esc(d.descricao)}</textarea>
      </div>

      <div class="field">
        <span class="field-label">Ação imediata tomada (contenção)</span>
        <textarea id="f-acao-imediata" placeholder="O que você já fez no momento, antes de a qualidade avaliar (ex: isolou a área, parou a máquina)...">${esc(d.acao_imediata)}</textarea>
      </div>

      <span class="field-label">Severidade percebida</span>
      <div class="pill-grid" id="f-severidade-grid">
        ${SEVERIDADES.map(s => `<div class="pill ${d.severidade === s.id ? 'active' : ''}" data-sev="${s.id}">${s.label}</div>`).join('')}
      </div>
    </div>

    <div class="wizard-step hidden" data-step="4">
      <span class="field-label">Evidências fotográficas (até 3)</span>
      <div class="photo-actions">
        <button type="button" class="media-action" id="btn-camera-foto">📷 <span>Usar câmera</span></button>
        <button type="button" class="media-action" id="btn-arquivo-foto">🖼️ <span>Escolher da galeria</span></button>
      </div>
      <p class="photo-guidance">Até 3 fotos. Você pode selecionar várias imagens da galeria de uma vez.</p>
      <p class="photo-feedback hidden" id="foto-feedback" role="status" aria-live="polite"></p>
      <div class="photo-count-row"><span>Fotos adicionadas</span><strong id="photo-count">0 de 3</strong></div>
      <div class="photo-grid" id="photo-grid"></div>
      <input type="file" id="input-foto" accept="image/*" multiple class="mobile-file-input" aria-label="Selecionar fotos da galeria" />
      <input type="file" id="input-foto-camera" accept="image/*" capture="environment" class="mobile-file-input" aria-label="Tirar uma foto com a câmera" />
      <p class="hint" style="margin-bottom:1rem;">As fotos são ajustadas para envio e mantêm boa qualidade para análise.</p>

      <span class="field-label">Vídeo (opcional)</span>
      <div class="photo-actions">
        <button type="button" class="media-action" id="btn-camera-video">🎥 <span>Gravar vídeo</span></button>
        <button type="button" class="media-action" id="btn-arquivo-video">📁 <span>Escolher vídeo</span></button>
      </div>
      <div id="video-area"></div>
      <input type="file" id="input-video" accept="video/*" class="hidden" />
      <input type="file" id="input-video-nativo" accept="video/*" capture="environment" class="hidden" />
      <p class="hint" style="margin-bottom:0.25rem;">Grave na hora (até 1min30) ou selecione um vídeo já existente (até 35 MB). Ele fica guardado junto com a RNC.</p>

      <span class="field-label" style="display:block;margin-top:1rem;">Arquivos (opcional)</span>
      <div class="photo-actions">
        <button type="button" class="media-action" id="btn-arquivo-doc">📎 <span>Anexar arquivo</span></button>
      </div>
      <div id="arquivo-area"></div>
      <input type="file" id="input-arquivo" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.odt,.ods" multiple class="hidden" />
      <p class="hint" style="margin-bottom:0.25rem;">PDF, Word, Excel, PowerPoint ou texto (até 20 MB cada).</p>
    </div>

    <div id="camera-modal" class="camera-modal hidden" aria-hidden="true">
      <div class="camera-card">
        <div class="camera-header">
          <div><strong>Registrar evidência</strong><small>Aponte a câmera para a não conformidade</small></div>
          <button type="button" class="camera-close" id="btn-camera-fechar">✕</button>
        </div>
        <div class="camera-preview-wrap">
          <video id="camera-video" class="camera-video" autoplay playsinline muted></video>
          <div id="camera-status" class="camera-status">Solicitando acesso à câmera...</div>
        </div>
        <canvas id="camera-canvas" class="hidden"></canvas>
        <div class="camera-controls">
          <button type="button" class="btn btn-primary" id="btn-camera-capturar">📸 Capturar foto</button>
          <button type="button" class="btn btn-secondary" id="btn-camera-alternativa">📱 Abrir câmera do dispositivo</button>
        </div>
        <p class="hint">No computador, o navegador precisa permitir acesso à webcam. No celular, a opção alternativa abre a câmera nativa.</p>
      </div>
    </div>

    <div id="video-modal" class="camera-modal hidden" aria-hidden="true">
      <div class="camera-card">
        <div class="camera-header">
          <div><strong>Gravar vídeo da ocorrência</strong><small>Duração máxima: 1 min 30 s</small></div>
          <button type="button" class="camera-close" id="btn-video-fechar">✕</button>
        </div>
        <div class="camera-preview-wrap">
          <video id="video-live" class="camera-video" autoplay playsinline muted></video>
          <video id="video-review" class="camera-video hidden" controls playsinline></video>
          <div id="video-rec-badge" class="rec-badge hidden"><span class="rec-dot"></span><span id="video-timer">00:00</span></div>
          <div id="video-status" class="camera-status">Solicitando acesso à câmera...</div>
        </div>
        <div class="camera-controls">
          <button type="button" class="btn btn-primary" id="btn-video-gravar">⏺ Iniciar gravação</button>
          <button type="button" class="btn btn-rec full hidden" id="btn-video-parar">⏹ Parar gravação</button>
          <button type="button" class="btn btn-primary hidden" id="btn-video-usar">✔ Usar este vídeo</button>
          <button type="button" class="btn btn-secondary hidden" id="btn-video-refazer">↺ Gravar novamente</button>
          <button type="button" class="btn btn-secondary" id="btn-video-alternativa">📱 Abrir câmera do dispositivo</button>
        </div>
        <p class="hint">O navegador vai pedir permissão para usar a câmera e o microfone. Funciona em localhost ou em endereço https.</p>
      </div>
    </div>

    <div class="wizard-nav">
      <button class="btn btn-ghost hidden" id="btn-wiz-voltar">← Anterior</button>
      <button class="btn btn-primary" id="btn-wiz-proximo">Próximo →</button>
      <button class="btn btn-primary hidden" id="btn-enviar" disabled>
        ${state.saving ? '⏳' : '📤'} Enviar para a Qualidade
      </button>
    </div>
  `;

  document.getElementById('btn-voltar').addEventListener('click', () => { formDraft = null; novoStep = 1; setState({ view: 'lista' }); });

  // ---- Navegação entre etapas ----
  function validarEtapa(n) {
    if (n === 1) {
      if (!d.titulo.trim()) return { ok: false, msg: 'Informe o título da ocorrência.', focus: 'f-titulo' };
      if (!d.local.trim()) return { ok: false, msg: 'Informe o local exato da ocorrência.', focus: 'f-local' };
    }
    if (n === 3) {
      if (!d.descricao.trim()) return { ok: false, msg: 'Descreva o que aconteceu.', focus: 'f-descricao' };
    }
    return { ok: true };
  }

  function irParaEtapa(n) {
    n = Math.max(1, Math.min(WIZARD_STEPS.length, n));
    novoStep = n;
    container.querySelectorAll('.wizard-step').forEach(el => {
      el.classList.toggle('hidden', parseInt(el.dataset.step, 10) !== n);
    });
    container.querySelectorAll('.step-dot').forEach(el => {
      const s = parseInt(el.dataset.step, 10);
      el.classList.toggle('active', s === n);
      el.classList.toggle('done', s < n);
    });
    document.getElementById('wiz-step-num').textContent = n;
    document.getElementById('wiz-step-title').textContent = WIZARD_STEPS[n - 1].label;
    document.getElementById('wiz-fill').style.width = (n / WIZARD_STEPS.length * 100) + '%';
    document.getElementById('btn-wiz-voltar').classList.toggle('hidden', n === 1);
    document.getElementById('btn-wiz-proximo').classList.toggle('hidden', n === WIZARD_STEPS.length);
    document.getElementById('btn-enviar').classList.toggle('hidden', n !== WIZARD_STEPS.length);
    document.getElementById('wiz-erro').classList.add('hidden');
    atualizarBotaoEnviar();
    container.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  document.getElementById('btn-wiz-proximo').addEventListener('click', () => {
    const v = validarEtapa(novoStep);
    const erroBox = document.getElementById('wiz-erro');
    if (!v.ok) {
      erroBox.textContent = v.msg;
      erroBox.classList.remove('hidden');
      document.getElementById(v.focus)?.focus();
      return;
    }
    irParaEtapa(novoStep + 1);
  });
  document.getElementById('btn-wiz-voltar').addEventListener('click', () => irParaEtapa(novoStep - 1));
  container.querySelectorAll('.step-dot').forEach(el => {
    el.addEventListener('click', () => {
      const s = parseInt(el.dataset.step, 10);
      if (s <= novoStep) irParaEtapa(s);
    });
  });

  // Campos de texto simples: gravam direto no rascunho, sem re-render (preserva o foco/digitação)
  const bind = (id, campo) => document.getElementById(id).addEventListener('input', (e) => { d[campo] = e.target.value; atualizarBotaoEnviar(); });
  bind('f-titulo', 'titulo');
  bind('f-fornecedor', 'nome_fornecedor_cliente');
  bind('f-local', 'local');
  document.getElementById('f-maquina-fabricada').addEventListener('change', e => { d.maquina_fabricada = e.target.value; });
  bind('f-cod-produto', 'codigo_produto');
  bind('f-op-lote', 'op_lote');
  bind('f-desc-produto', 'descricao_produto');
  bind('f-rnc-anterior', 'rnc_anterior');
  bind('f-descricao', 'descricao');
  bind('f-acao-imediata', 'acao_imediata');
  document.getElementById('f-setor').addEventListener('change', (e) => { d.setor = e.target.value; });

  // Origem
  const origemWrap = document.getElementById('f-fornecedor-wrap');
  container.querySelectorAll('#f-origem-grid .pill').forEach(el => {
    el.addEventListener('click', () => {
      d.origem = el.dataset.origem;
      container.querySelectorAll('#f-origem-grid .pill').forEach(p => p.classList.remove('active'));
      el.classList.add('active');
      origemWrap.classList.toggle('hidden', d.origem === 'interna');
    });
  });

  // Reincidente
  const rncAnteriorWrap = document.getElementById('f-rnc-anterior-wrap');
  container.querySelectorAll('#f-reincidente-grid .pill').forEach(el => {
    el.addEventListener('click', () => {
      d.reincidente = parseInt(el.dataset.reinc, 10);
      container.querySelectorAll('#f-reincidente-grid .pill').forEach(p => p.classList.remove('active'));
      el.classList.add('active');
      rncAnteriorWrap.classList.toggle('hidden', !d.reincidente);
    });
  });

  // Severidade
  container.querySelectorAll('#f-severidade-grid .pill').forEach(el => {
    el.addEventListener('click', () => {
      d.severidade = el.dataset.sev;
      container.querySelectorAll('#f-severidade-grid .pill').forEach(p => p.classList.remove('active'));
      el.classList.add('active');
    });
  });

  const inputFoto = document.getElementById('input-foto');
  const inputFotoCamera = document.getElementById('input-foto-camera');
  const btnCameraFoto = document.getElementById('btn-camera-foto');
  const btnArquivoFoto = document.getElementById('btn-arquivo-foto');
  const cameraModal = document.getElementById('camera-modal');
  const cameraVideo = document.getElementById('camera-video');
  const cameraCanvas = document.getElementById('camera-canvas');
  const cameraStatus = document.getElementById('camera-status');

  let fotosProcessando = false;
  const fotoFeedback = document.getElementById('foto-feedback');
  function mostrarFotoFeedback(message, isError = false) {
    fotoFeedback.textContent = message;
    fotoFeedback.classList.toggle('hidden', !message);
    fotoFeedback.classList.toggle('error', isError);
  }

  async function comprimirFoto(file) {
    if (!file.type.startsWith('image/')) throw new Error(`${file.name}: selecione um arquivo de imagem.`);
    if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name}: a foto excede 25 MB.`);
    let source, width, height, cleanup = () => {};
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        source = bitmap; width = bitmap.width; height = bitmap.height;
        cleanup = () => bitmap.close?.();
      } catch { /* tenta decodificar com o elemento Image em navegadores móveis */ }
    }
    if (!source) {
      const objectUrl = URL.createObjectURL(file);
      cleanup = () => URL.revokeObjectURL(objectUrl);
      try {
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = () => reject(new Error(`${file.name}: o celular não conseguiu abrir este formato de imagem.`));
          image.src = objectUrl;
        });
        source = image; width = image.naturalWidth; height = image.naturalHeight;
      } catch (error) { cleanup(); throw error; }
    }
    try {
      const scale = Math.min(1, 1800 / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error(`${file.name}: não foi possível preparar a foto.`);
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.84));
      if (!blob) throw new Error(`${file.name}: não foi possível comprimir a foto.`);
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'evidencia-rnc';
      const compressedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error(`${file.name}: não foi possível gerar a prévia.`));
        reader.readAsDataURL(blob);
      });
      return { file: compressedFile, dataUrl };
    } finally { cleanup(); }
  }

  async function processarFotos(input) {
    const selected = Array.from(input.files || []);
    input.value = '';
    if (!selected.length) return;
    const remaining = Math.max(0, 3 - d.fotos.length);
    if (!remaining) { mostrarFotoFeedback('O limite de 3 fotos foi atingido. Remova uma foto para adicionar outra.', true); return; }
    const files = selected.slice(0, remaining);
    const omitted = selected.length - files.length;
    fotosProcessando = true;
    btnArquivoFoto.disabled = true; btnCameraFoto.disabled = true;
    atualizarBotaoEnviar();
    const processed = [], errors = [];
    for (let index = 0; index < files.length; index++) {
      mostrarFotoFeedback(`Preparando foto ${index + 1} de ${files.length} para envio…`);
      try { processed.push(await comprimirFoto(files[index])); }
      catch (error) { errors.push(error.message); }
    }
    d.fotos.push(...processed);
    fotosProcessando = false;
    btnArquivoFoto.disabled = d.fotos.length >= 3; btnCameraFoto.disabled = d.fotos.length >= 3;
    renderFotoGrid(); atualizarBotaoEnviar();
    if (errors.length) mostrarFotoFeedback(errors.join(' '), true);
    else if (omitted) mostrarFotoFeedback(`Foram adicionadas ${processed.length} foto(s). ${omitted} não foi(ram) incluída(s), pois o limite é 3.`);
    else if (processed.length) mostrarFotoFeedback(`${processed.length} foto(s) preparada(s) para envio.`);
  }

  btnArquivoFoto.addEventListener('click', () => inputFoto.click());
  inputFoto.addEventListener('change', () => processarFotos(inputFoto));
  inputFotoCamera.addEventListener('change', () => processarFotos(inputFotoCamera));

  btnCameraFoto.addEventListener('click', () => {
    if (d.fotos.length >= 3 || fotosProcessando) return;
    const mobile = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (mobile || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) inputFotoCamera.click();
    else abrirCamera();
  });
  document.getElementById('btn-camera-fechar').addEventListener('click', fecharCamera);
  document.getElementById('btn-camera-capturar').addEventListener('click', capturarFoto);
  document.getElementById('btn-camera-alternativa').addEventListener('click', () => inputFotoCamera.click());

  async function abrirCamera() {
    if (d.fotos.length >= 3) return;
    cameraModal.classList.remove('hidden');
    cameraModal.setAttribute('aria-hidden', 'false');
    cameraStatus.textContent = 'Solicitando acesso à câmera...';
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('A câmera ao vivo não está disponível neste endereço.');
      }
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      });
      cameraVideo.srcObject = cameraStream;
      await cameraVideo.play();
      cameraStatus.textContent = 'Câmera pronta. Enquadre a ocorrência e capture a foto.';
    } catch (err) {
      cameraStatus.textContent = 'Não foi possível acessar a webcam. Verifique a permissão do navegador ou use “Abrir câmera do dispositivo”.';
      cameraStatus.classList.add('error');
    }
  }

  function fecharCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      cameraStream = null;
    }
    if (cameraVideo) cameraVideo.srcObject = null;
    cameraModal.classList.add('hidden');
    cameraModal.setAttribute('aria-hidden', 'true');
    cameraStatus.classList.remove('error');
  }

  function capturarFoto() {
    if (!cameraStream || !cameraVideo.videoWidth) {
      cameraStatus.textContent = 'A câmera ainda não está pronta.';
      return;
    }
    if (d.fotos.length >= 3) { fecharCamera(); return; }

    cameraCanvas.width = cameraVideo.videoWidth;
    cameraCanvas.height = cameraVideo.videoHeight;
    const ctx = cameraCanvas.getContext('2d');
    ctx.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);
    cameraCanvas.toBlob(blob => {
      if (!blob) return;
      const file = new File([blob], `rnc-foto-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const dataUrl = cameraCanvas.toDataURL('image/jpeg', 0.9);
      d.fotos.push({ file, dataUrl });
      renderFotoGrid();
      atualizarBotaoEnviar();
      if (d.fotos.length >= 3) fecharCamera();
      else cameraStatus.textContent = `Foto registrada. ${3 - d.fotos.length} restante(s).`;
    }, 'image/jpeg', 0.9);
  }

  // ---------- Vídeo: gravar pela câmera ou escolher arquivo ----------
  const MAX_VIDEO_SEG = 90;
  const MAX_VIDEO_MB = 35;
  const inputVideo = document.getElementById('input-video');
  const inputVideoNativo = document.getElementById('input-video-nativo');
  const videoModal = document.getElementById('video-modal');
  const videoLive = document.getElementById('video-live');
  const videoReview = document.getElementById('video-review');
  const videoStatus = document.getElementById('video-status');
  const videoBadge = document.getElementById('video-rec-badge');
  const videoTimer = document.getElementById('video-timer');
  const btnVGravar = document.getElementById('btn-video-gravar');
  const btnVParar = document.getElementById('btn-video-parar');
  const btnVUsar = document.getElementById('btn-video-usar');
  const btnVRefazer = document.getElementById('btn-video-refazer');
  const btnVAlt = document.getElementById('btn-video-alternativa');
  let vStream = null, vRecorder = null, vChunks = [], vTimerId = null, vInicio = 0;
  let vBlob = null, vReviewUrl = null, vDescartar = false, videoMsg = '', videoPreviewUrl = null;

  function aceitarVideo(file) {
    if (!file) return;
    if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
      videoMsg = `O vídeo tem ${(file.size / 1048576).toFixed(0)} MB e o limite é ${MAX_VIDEO_MB} MB. Grave um vídeo mais curto ou escolha outro arquivo.`;
    } else {
      videoMsg = '';
      d.video = file;
    }
    renderVideoArea();
  }
  window.__rncStopVideo = fecharVideo;
  inputVideo.addEventListener('change', (e) => { aceitarVideo(e.target.files?.[0]); inputVideo.value = ''; });
  inputVideoNativo.addEventListener('change', (e) => { aceitarVideo(e.target.files?.[0]); inputVideoNativo.value = ''; });
  document.getElementById('btn-arquivo-video').addEventListener('click', () => inputVideo.click());
  document.getElementById('btn-camera-video').addEventListener('click', abrirVideo);
  document.getElementById('btn-video-fechar').addEventListener('click', fecharVideo);
  btnVAlt.addEventListener('click', () => { fecharVideo(); inputVideoNativo.click(); });
  btnVGravar.addEventListener('click', iniciarGravacao);
  btnVParar.addEventListener('click', pararGravacao);
  btnVRefazer.addEventListener('click', refazerVideo);
  btnVUsar.addEventListener('click', usarVideo);

  // estado da janela: 'live' (prévia) | 'rec' (gravando) | 'review' (assistir antes de usar)
  function videoEstado(estado) {
    videoLive.classList.toggle('hidden', estado === 'review');
    videoReview.classList.toggle('hidden', estado !== 'review');
    videoBadge.classList.toggle('hidden', estado !== 'rec');
    videoStatus.classList.toggle('hidden', estado === 'review');
    btnVGravar.classList.toggle('hidden', estado !== 'live');
    btnVParar.classList.toggle('hidden', estado !== 'rec');
    btnVUsar.classList.toggle('hidden', estado !== 'review');
    btnVRefazer.classList.toggle('hidden', estado !== 'review');
    btnVAlt.classList.toggle('hidden', estado !== 'live');
  }

  function pararStreamVideo() {
    if (vStream) { vStream.getTracks().forEach(t => t.stop()); vStream = null; }
    videoLive.srcObject = null;
  }

  async function abrirVideo() {
    videoModal.classList.remove('hidden');
    videoModal.setAttribute('aria-hidden', 'false');
    videoEstado('live');
    btnVGravar.disabled = true;
    videoStatus.classList.remove('error');
    videoStatus.textContent = 'Solicitando acesso à câmera e ao microfone...';
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('indisponivel');
      const video = { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };
      let semAudio = false;
      try {
        vStream = await navigator.mediaDevices.getUserMedia({ video, audio: true });
      } catch (e) {
        vStream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        semAudio = true;
      }
      videoLive.srcObject = vStream;
      await videoLive.play();
      btnVGravar.disabled = false;
      videoStatus.textContent = semAudio
        ? 'Câmera pronta, mas sem microfone: o vídeo ficará sem áudio. Clique em Iniciar gravação.'
        : 'Câmera e microfone prontos. Clique em Iniciar gravação.';
    } catch (err) {
      videoStatus.textContent = 'Não foi possível acessar a câmera. Verifique a permissão do navegador (e se o endereço é localhost ou https) ou use “Abrir câmera do dispositivo”.';
      videoStatus.classList.add('error');
    }
  }

  function formatarTempo(seg) {
    const m = String(Math.floor(seg / 60)).padStart(2, '0');
    const sc = String(Math.floor(seg % 60)).padStart(2, '0');
    return `${m}:${sc}`;
  }

  function iniciarGravacao() {
    if (!vStream) return;
    const tipos = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const mime = tipos.find(t => MediaRecorder.isTypeSupported(t)) || '';
    vChunks = [];
    vDescartar = false;
    try {
      vRecorder = new MediaRecorder(vStream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 1500000 });
    } catch (e) {
      vRecorder = new MediaRecorder(vStream);
    }
    vRecorder.ondataavailable = (e) => { if (e.data && e.data.size) vChunks.push(e.data); };
    vRecorder.onstop = finalizarGravacao;
    vRecorder.start(1000);
    vInicio = Date.now();
    videoTimer.textContent = '00:00';
    vTimerId = setInterval(() => {
      const seg = (Date.now() - vInicio) / 1000;
      videoTimer.textContent = formatarTempo(seg) + ' / ' + formatarTempo(MAX_VIDEO_SEG);
      if (seg >= MAX_VIDEO_SEG) pararGravacao();
    }, 250);
    videoEstado('rec');
    videoStatus.textContent = 'Gravando... clique em Parar quando terminar.';
  }

  function pararGravacao() {
    clearInterval(vTimerId);
    if (vRecorder && vRecorder.state !== 'inactive') vRecorder.stop();
  }

  function finalizarGravacao() {
    clearInterval(vTimerId);
    if (vDescartar) return;
    const tipo = ((vRecorder && vRecorder.mimeType) || 'video/webm').split(';')[0] || 'video/webm';
    vBlob = new Blob(vChunks, { type: tipo });
    if (!vBlob.size) {
      videoEstado('live');
      videoStatus.textContent = 'A gravação ficou vazia. Tente gravar novamente.';
      videoStatus.classList.add('error');
      return;
    }
    if (vReviewUrl) URL.revokeObjectURL(vReviewUrl);
    vReviewUrl = URL.createObjectURL(vBlob);
    videoReview.src = vReviewUrl;
    videoEstado('review');
  }

  function limparRevisao() {
    videoReview.pause();
    videoReview.removeAttribute('src');
    videoReview.load();
    if (vReviewUrl) { URL.revokeObjectURL(vReviewUrl); vReviewUrl = null; }
  }

  function refazerVideo() {
    limparRevisao();
    vBlob = null;
    videoStatus.classList.remove('error');
    videoStatus.textContent = 'Câmera pronta. Clique em Iniciar gravação.';
    videoEstado('live');
  }

  function usarVideo() {
    if (!vBlob) return;
    const ext = vBlob.type.includes('mp4') ? 'mp4' : 'webm';
    const file = new File([vBlob], `rnc-video-${Date.now()}.${ext}`, { type: vBlob.type });
    fecharVideo();
    aceitarVideo(file);
  }

  function fecharVideo() {
    vDescartar = true;
    clearInterval(vTimerId);
    if (vRecorder && vRecorder.state !== 'inactive') { try { vRecorder.stop(); } catch (e) {} }
    vRecorder = null;
    pararStreamVideo();
    limparRevisao();
    vBlob = null;
    videoStatus.classList.remove('error');
    videoModal.classList.add('hidden');
    videoModal.setAttribute('aria-hidden', 'true');
  }

  // ---- Arquivos (PDF, Word, Excel...) ----
  d.arquivos = d.arquivos || [];
  const inputArquivo = document.getElementById('input-arquivo');
  document.getElementById('btn-arquivo-doc').addEventListener('click', () => inputArquivo.click());
  inputArquivo.addEventListener('change', (e) => {
    const MAX = 20 * 1048576;
    const novos = Array.from(e.target.files || []);
    const grandes = novos.filter(f => f.size > MAX);
    d.arquivos.push(...novos.filter(f => f.size <= MAX));
    inputArquivo.value = '';
    renderArquivoArea(grandes.length ? `${grandes.map(f => f.name).join(', ')}: acima de 20 MB, não foi anexado.` : '');
  });
  function renderArquivoArea(msg = '') {
    const area = document.getElementById('arquivo-area');
    area.innerHTML = (msg ? `<div class="error-box">${esc(msg)}</div>` : '') + d.arquivos.map((f, i) => `
      <div class="video-attached">
        <span>${iconeArquivo(f.name)} ${esc(f.name)}</span><small>${(f.size / 1048576).toFixed(1)} MB</small>
        <button type="button" class="video-remove" data-i="${i}" title="Remover arquivo">✕</button>
      </div>`).join('');
    area.querySelectorAll('.video-remove').forEach(btn => btn.addEventListener('click', () => {
      d.arquivos = d.arquivos.filter((_, idx) => idx !== parseInt(btn.dataset.i, 10));
      renderArquivoArea();
    }));
  }

  renderFotoGrid();
  renderVideoArea();
  renderArquivoArea();
  atualizarBotaoEnviar();
  irParaEtapa(novoStep);

  function renderFotoGrid() {
    const grid = document.getElementById('photo-grid');
    document.getElementById('photo-count').textContent = `${d.fotos.length} de 3`;
    btnArquivoFoto.disabled = fotosProcessando || d.fotos.length >= 3;
    btnCameraFoto.disabled = fotosProcessando || d.fotos.length >= 3;
    let html = '';
    d.fotos.forEach((f, i) => {
      html += `
        <div class="photo-thumb">
          <img src="${f.dataUrl}" alt="" />
          <button type="button" class="photo-remove" data-i="${i}">✕</button>
        </div>`;
    });
    grid.innerHTML = html;
    grid.querySelectorAll('.photo-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        d.fotos = d.fotos.filter((_, idx) => idx !== parseInt(btn.dataset.i, 10));
        renderFotoGrid();
      });
    });
  }

  function renderVideoArea() {
    const area = document.getElementById('video-area');
    if (videoPreviewUrl) { URL.revokeObjectURL(videoPreviewUrl); videoPreviewUrl = null; }
    let html = videoMsg ? `<div class="error-box">${esc(videoMsg)}</div>` : '';
    if (d.video) {
      videoPreviewUrl = URL.createObjectURL(d.video);
      html += `
        <div class="video-attached">
          <video class="video-thumb" src="${videoPreviewUrl}" controls playsinline preload="metadata"></video>
          <div class="video-meta"><span>🎥 ${esc(d.video.name)}</span><small>${(d.video.size / 1048576).toFixed(1)} MB</small></div>
          <button type="button" id="btn-rm-video" class="video-remove" title="Remover vídeo">✕</button>
        </div>`;
    }
    area.innerHTML = html;
    document.getElementById('btn-rm-video')?.addEventListener('click', () => { d.video = null; videoMsg = ''; renderVideoArea(); });
  }

  function atualizarBotaoEnviar() {
    const btn = document.getElementById('btn-enviar');
    if (!btn) return;
    btn.disabled = !(d.titulo.trim() && d.descricao.trim() && d.local.trim()) || state.saving || fotosProcessando;
  }

  document.getElementById('btn-enviar').addEventListener('click', () => {
    const formData = new FormData();
    formData.append('titulo', d.titulo.trim());
    formData.append('descricao', d.descricao.trim());
    formData.append('acao_imediata', d.acao_imediata.trim());
    formData.append('origem', d.origem);
    formData.append('nome_fornecedor_cliente', d.nome_fornecedor_cliente.trim());
    formData.append('setor_origem', d.setor);
    formData.append('local', d.local.trim());
    formData.append('codigo_produto', d.codigo_produto.trim());
    formData.append('maquina_fabricada', d.maquina_fabricada || '');
    formData.append('descricao_produto', d.descricao_produto.trim());
    formData.append('op_lote', d.op_lote.trim());
    formData.append('reincidente', d.reincidente ? '1' : '0');
    formData.append('rnc_anterior', d.rnc_anterior.trim());
    formData.append('severidade', d.severidade);
    d.fotos.forEach(f => formData.append('fotos[]', f.file));
    formData.append('fotos_esperadas', String(d.fotos.length));
    if (d.video) formData.append('video', d.video);
    (d.arquivos || []).forEach(f => formData.append('arquivos[]', f));
    criarRnc(formData);
  });
}

// ---------- Detalhe ----------
function renderDetalhe(container) {
  const rnc = state.rncs.find(r => r.id === state.selectedId);
  if (!rnc) {
    container.innerHTML = `<button class="back-link" id="btn-voltar">← Voltar</button>`;
    document.getElementById('btn-voltar').addEventListener('click', () => setState({ view: 'lista' }));
    return;
  }

  const isAdmin = state.usuario.perfil === 'admin';
  if (isAdmin && rnc.status === 'aberta' && state.usuarios.length === 0) carregarUsuarios();
  const meta = STATUS_META[rnc.status] || STATUS_META.aberta;
  const sev = SEVERIDADES.find(s => s.id === rnc.severidade);
  const fotos = (rnc.anexos || []).filter(a => a.tipo === 'foto');
  const video = (rnc.anexos || []).find(a => a.tipo === 'video');
  const devolutivas = rnc.devolutivas || [];
  const historico = (rnc.historico || []).slice().reverse();

  // As 5 etapas do fluxo. A Abertura acontece na hora de registrar; a RNC já segue para a Qualidade (Etapa 2).
  const steps = [
    { id: 'abertura', label: 'Abertura', icon: '1' },
    { id: 'classificacao', label: 'Classificação', icon: '2' },
    { id: 'tratamento', label: 'Tratamento', icon: '3' },
    { id: 'verificacao', label: 'Verificação', icon: '4' },
    { id: 'concluida', label: 'Concluída', icon: '5' },
  ];
  const stepIndex = { aberta: 1, classificada: 2, em_tratamento: 2, bloqueada: 2, aguardando_verificacao: 3, concluida: 4 }[rnc.status] ?? 1;
  const setorDoUsuario = !!(rnc.setor_responsavel && rnc.setor_responsavel === state.usuario.setor);
  const reprovada = Number(rnc.reaberturas) > 0 && Number(rnc.verificacao_eficaz) === 0;
  const today = new Date(); today.setHours(0,0,0,0);
  function prazoInfo(date) {
    if (!date) return null;
    const d = new Date(date + 'T00:00');
    const diff = Math.ceil((d - today) / 86400000);
    return { diff, label: d.toLocaleDateString('pt-BR') };
  }
  const prazoDev = prazoInfo(rnc.prazo_devolutiva);
  const prazoTrat = prazoInfo(rnc.prazo_tratamento);
  const prazoAcao = prazoInfo(rnc.prazo_acao);

  let current = {
    icon: '📌',
    title: 'Acompanhar RNC',
    text: 'Consulte as informações e o histórico desta não conformidade.',
    tone: 'blue'
  };
  if (rnc.status === 'aberta') {
    current = isAdmin
      ? { icon: '🎯', title: 'Etapa 2 · Classificar e encaminhar', text: 'Esta RNC chegou para a Qualidade. Defina a categoria, o setor responsável e o prazo para o setor tratar.', tone: 'amber' }
      : { icon: '⏳', title: 'RNC enviada para a Qualidade', text: 'A RNC foi registrada e já está com o gestor da Qualidade, que vai classificá-la e encaminhá-la ao setor responsável.', tone: 'amber' };
  } else if (rnc.status === 'classificada') {
    current = !isAdmin && setorDoUsuario
      ? { icon: '🛠️', title: 'Etapa 3 · Sua vez: tratar a não conformidade', text: reprovada ? 'A Qualidade reprovou o tratamento anterior. Veja o motivo abaixo, refaça e envie novamente.' : 'Preencha a contenção, a causa raiz e a ação corretiva. Ao enviar, a RNC segue automaticamente para a verificação da Qualidade.', tone: 'blue' }
      : { icon: '🛠️', title: `Em tratamento no setor ${rnc.setor_responsavel || ''}`.trim(), text: 'O setor responsável está preenchendo o tratamento. Quando enviar, a RNC volta para a Qualidade verificar.', tone: 'blue' };
  } else if (rnc.status === 'aguardando_verificacao') {
    current = isAdmin
      ? { icon: '✅', title: 'Etapa 4 · Verificar eficácia', text: 'O setor enviou o tratamento. Avalie se a ação foi eficaz: se sim, a RNC é concluída; se não, volta para o setor.', tone: 'purple' }
      : { icon: '⏳', title: 'Aguardando verificação da Qualidade', text: 'O tratamento foi enviado e está com a Qualidade para validar a eficácia.', tone: 'purple' };
  } else if (rnc.status === 'bloqueada') {
    current = isAdmin
      ? { icon: '🔓', title: 'Desbloquear RNC', text: 'O prazo para o setor enviar o tratamento expirou. Defina um novo prazo para liberar.', tone: 'red' }
      : { icon: '🔒', title: 'RNC bloqueada', text: 'O prazo para enviar o tratamento expirou. A Qualidade precisa desbloquear a RNC.', tone: 'red' };
  } else if (rnc.status === 'concluida') {
    current = { icon: '🎉', title: 'Etapa 5 · RNC concluída', text: 'A Qualidade validou a eficácia do tratamento e a não conformidade foi encerrada.', tone: 'green' };
  }

  function prazoHtml(p, label) {
    if (!p) return '';
    let cls = p.diff < 0 ? 'rnc-deadline overdue' : (p.diff <= 2 ? 'rnc-deadline warning' : 'rnc-deadline');
    let txt = p.diff < 0 ? `Atrasado há ${Math.abs(p.diff)} dia(s)` : (p.diff === 0 ? 'Vence hoje' : `Faltam ${p.diff} dia(s)`);
    return `<div class="${cls}"><div><strong>${label}</strong><span>${p.label}</span></div><small>${txt}</small></div>`;
  }


  // ---------- REGISTRO (com edição pela Qualidade) ----------
  const podeEditar = isAdmin && rnc.status !== 'concluida';
  if (editandoRegistroId !== null && editandoRegistroId !== rnc.id) editandoRegistroId = null;
  function registroHtml() {
    if (podeEditar && editandoRegistroId === rnc.id) {
      const setores = SETORES.includes(rnc.setor_origem) || !rnc.setor_origem ? SETORES : [rnc.setor_origem, ...SETORES];
      const opt = (lista, atual) => lista.map(o => `<option value="${esc(o.id ?? o)}" ${(o.id ?? o) === atual ? 'selected' : ''}>${esc(o.label ?? o)}</option>`).join('');
      return `<section class="detail-section active-stage">
        <div class="section-heading"><div><span class="section-kicker">REGISTRO · EDIÇÃO</span><h3>Editar informações da ocorrência</h3></div></div>
        <div class="detail-step-hint">Você está editando os dados da RNC como Qualidade. As alterações ficam registradas no histórico.</div>
        <div class="field"><span class="field-label">Título da ocorrência<span class="req"> *</span></span><input class="input" id="e-titulo" value="${esc(rnc.titulo)}" /></div>
        <div class="form-row">
          <div class="field"><span class="field-label">Origem</span><select id="e-origem">${opt(ORIGENS, rnc.origem)}</select></div>
          <div class="field ${rnc.origem === 'interna' ? 'hidden' : ''}" id="e-fornecedor-wrap"><span class="field-label">Fornecedor/Cliente</span><input class="input" id="e-fornecedor" value="${esc(rnc.nome_fornecedor_cliente || '')}" /></div>
        </div>
        <div class="form-row">
          <div class="field"><span class="field-label">Setor de origem</span><select id="e-setor">${opt(setores, rnc.setor_origem)}</select></div>
          <div class="field"><span class="field-label">Local exato<span class="req"> *</span></span><input class="input" id="e-local" value="${esc(rnc.local_ocorrencia || '')}" /></div>
        </div>
        <div class="form-row">
          <div class="field"><span class="field-label">Código do produto</span><input class="input" id="e-cod" value="${esc(rnc.codigo_produto || '')}" /></div>
          <div class="field"><span class="field-label">OP / Lote</span><input class="input" id="e-op" value="${esc(rnc.op_lote || '')}" /></div>
        </div>
        <div class="field"><span class="field-label">Máquina fabricada relacionada</span><select id="e-maquina-fabricada"><option value="">Não se aplica / selecione</option>${MAQUINAS_FABRICADAS.map(m => `<option value="${esc(m)}" ${rnc.maquina_fabricada === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
        <div class="field"><span class="field-label">Descrição do produto</span><input class="input" id="e-desc-produto" value="${esc(rnc.descricao_produto || '')}" /></div>
        <div class="form-row">
          <div class="field"><span class="field-label">Reincidente?</span><select id="e-reincidente"><option value="0" ${Number(rnc.reincidente) ? '' : 'selected'}>Não</option><option value="1" ${Number(rnc.reincidente) ? 'selected' : ''}>Sim</option></select></div>
          <div class="field ${Number(rnc.reincidente) ? '' : 'hidden'}" id="e-anterior-wrap"><span class="field-label">Nº da RNC anterior</span><input class="input" id="e-anterior" value="${esc(rnc.rnc_anterior || '')}" /></div>
        </div>
        <div class="field"><span class="field-label">Severidade</span><select id="e-severidade">${opt(SEVERIDADES, rnc.severidade)}</select></div>
        <div class="field"><span class="field-label">Descrição da não conformidade<span class="req"> *</span></span><textarea id="e-descricao" style="min-height:6.5rem;">${esc(rnc.descricao || '')}</textarea></div>
        <div class="field"><span class="field-label">Ação imediata / contenção</span><textarea id="e-acao" style="min-height:4.6875rem;">${esc(rnc.acao_imediata || '')}</textarea></div>
        <div class="error-box hidden" id="e-erro"></div>
        <div class="edit-actions">
          <button type="button" class="btn btn-ghost" id="btn-cancelar-edicao">Cancelar</button>
          <button type="button" class="btn btn-primary" id="btn-salvar-registro" ${state.saving ? 'disabled' : ''}>${state.saving ? '⏳' : '💾'} Salvar alterações</button>
        </div>
      </section>`;
    }
    return `<section class="detail-section">
      <div class="section-heading"><div><span class="section-kicker">REGISTRO</span><h3>Informações da ocorrência</h3></div>${podeEditar ? '<button type="button" class="btn btn-subtle btn-sm" id="btn-editar-registro">✏️ Editar registro</button>' : ''}</div>
      <div class="detail-info-grid">
        <div><span>Origem</span><strong>${ORIGENS.find(o => o.id === rnc.origem)?.label || rnc.origem}${rnc.nome_fornecedor_cliente ? ` — ${esc(rnc.nome_fornecedor_cliente)}` : ''}</strong></div>
        <div><span>Local da ocorrência</span><strong>${esc(rnc.local_ocorrencia || '—')}</strong></div>
        <div><span>Produto</span><strong>${esc(rnc.codigo_produto || '—')}${rnc.descricao_produto ? ` — ${esc(rnc.descricao_produto)}` : ''}</strong></div>
        <div><span>Máquina fabricada relacionada</span><strong>${esc(rnc.maquina_fabricada || '—')}</strong></div>
        <div><span>OP / Lote</span><strong>${esc(rnc.op_lote || '—')}</strong></div>
        <div><span>Reincidente</span><strong>${Number(rnc.reincidente) === 1 ? `Sim${rnc.rnc_anterior ? ` · anterior: ${esc(rnc.rnc_anterior)}` : ''}` : 'Não'}</strong></div>
        <div><span>Setor de origem</span><strong>${esc(rnc.setor_origem || '—')}</strong></div>
      </div>
      <div class="detail-text-block"><span>Descrição da não conformidade</span><p>${esc(rnc.descricao)}</p></div>
      ${rnc.acao_imediata ? `<div class="detail-text-block"><span>Ação imediata / contenção</span><p>${esc(rnc.acao_imediata)}</p></div>` : ''}
    </section>`;
  }

  // ---------- EVIDÊNCIAS (fotos, vídeos e arquivos) ----------
  const videos = (rnc.anexos || []).filter(a => a.tipo === 'video');
  const arquivos = (rnc.anexos || []).filter(a => a.tipo === 'arquivo');
  if (!podeEditar) mostrarAddEvidencia = false;
  function evidenciasHtml() {
    const total = fotos.length + videos.length + arquivos.length;
    const contagem = [`${fotos.length} foto(s)`, `${videos.length} vídeo(s)`, `${arquivos.length} arquivo(s)`].join(' · ');
    const grupo = (titulo, corpo) => corpo ? `<div class="evid-group"><div class="evid-group-title">${titulo}</div>${corpo}</div>` : '';
    return `<section class="detail-section">
      <div class="section-heading"><div><span class="section-kicker">EVIDÊNCIAS</span><h3>Fotos, vídeos e arquivos</h3></div><span class="section-count">${contagem}</span></div>
      ${total ? '' : '<div class="empty-state" style="padding:1.375rem;">Nenhuma evidência anexada a esta RNC.</div>'}
      ${grupo('📷 Fotos', fotos.length ? `<div class="detail-attachments">${fotos.map((f, i) => `<img src="${esc(urlAnexo(f.caminho_arquivo))}" alt="Foto ${i + 1}" class="detail-foto" data-idx="${i}" title="Clique para ampliar" onerror="this.alt='Foto indisponível';this.classList.add('evidencia-indisponivel')">`).join('')}</div>` : '')}
      ${grupo('🎥 Vídeos', videos.length ? `<div class="evid-videos">${videos.map((v, i) => `<div class="evid-video"><video controls playsinline preload="metadata" src="${esc(urlAnexo(v.caminho_arquivo))}" onerror="this.insertAdjacentHTML('afterend','<p class=\'evidencia-erro\'>Não foi possível carregar este vídeo.</p>')"></video><div class="evid-video-meta"><span>${esc(v.nome_original)}</span><button type="button" class="btn btn-subtle btn-sm btn-ver-evidencia" data-tipo="video" data-idx="${i}">Ampliar</button><a href="${esc(urlAnexo(v.caminho_arquivo))}" download="${esc(v.nome_original)}">⬇ Baixar</a></div></div>`).join('')}</div>` : '')}
      ${grupo('📎 Arquivos', arquivos.length ? `<div class="evid-files">${arquivos.map((a, i) => `<div class="evid-file"><span class="evid-file-icon">${iconeArquivo(a.nome_original)}</span><span class="evid-file-name">${esc(a.nome_original)}</span><button type="button" class="btn btn-subtle btn-sm btn-ver-evidencia" data-tipo="arquivo" data-idx="${i}">Visualizar</button><a class="btn btn-ghost btn-sm" href="${esc(urlAnexo(a.caminho_arquivo))}" download="${esc(a.nome_original)}">⬇ Baixar</a></div>`).join('')}</div>` : '')}
      ${podeEditar ? (mostrarAddEvidencia ? `
        <div class="action-form secondary evid-add">
          <strong>Adicionar evidências</strong>
          <p>Fotos, vídeos (até 35 MB) e arquivos PDF, Word, Excel, PowerPoint ou texto (até 20 MB cada).</p>
          <div class="field"><span class="field-label">Fotos</span><input type="file" id="ev-fotos" accept="image/*" multiple /></div>
          <div class="field"><span class="field-label">Vídeos</span><input type="file" id="ev-videos" accept="video/*" multiple /></div>
          <div class="field"><span class="field-label">Arquivos</span><input type="file" id="ev-arquivos" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.odt,.ods" multiple /></div>
          <div class="error-box hidden" id="ev-erro"></div>
          <div class="edit-actions">
            <button type="button" class="btn btn-ghost" id="btn-cancelar-evid">Cancelar</button>
            <button type="button" class="btn btn-primary" id="btn-enviar-evid" ${state.saving ? 'disabled' : ''}>${state.saving ? '⏳' : '📤'} Enviar evidências</button>
          </div>
        </div>` : '<div class="evid-add-bar"><button type="button" class="btn btn-subtle btn-sm" id="btn-add-evid">➕ Adicionar evidências</button></div>') : ''}
    </section>`;
  }

  let html = `
    ${state.aviso ? `<div class="success-box">✅ ${esc(state.aviso)}</div>` : ''}
    <div class="detail-topbar">
      <button class="back-link" id="btn-voltar">← Voltar para RNCs</button>
      <div class="detail-number">RNC nº ${esc(rnc.numero_rnc || rnc.id)}</div>
    </div>

    <div class="detail-hero">
      <div class="detail-hero-main">
        <div class="detail-badges">
          <span class="badge" style="color:${meta.color};background:${meta.color}1E;border-color:${meta.color}40">${meta.label}</span>
          ${sev ? `<span class="badge" style="color:${sev.color};background:${sev.color}1E;border-color:${sev.color}40">Severidade ${sev.label.toLowerCase()}</span>` : ''}
          ${rnc.atrasada ? `<span class="badge badge-atrasada">⏰ Atrasada</span>` : ''}
          ${rnc.reaberturas > 0 ? `<span class="badge" style="color:var(--red);background:#DD5B4F1E;border-color:#DD5B4F40;">↻ Reaberta ${rnc.reaberturas}x</span>` : ''}
        </div>
        <h2>${esc(rnc.titulo)}</h2>
        <div class="detail-meta-line">👤 ${esc(rnc.autor_nome)} · aberta em ${formatDate(rnc.data_abertura)} · 🏭 ${esc(rnc.setor_origem)}</div>
      </div>
      <div class="detail-current ${current.tone}">
        <div class="detail-current-icon">${current.icon}</div>
        <div><div class="detail-current-label">PRÓXIMA AÇÃO</div><strong>${current.title}</strong><p>${current.text}</p></div>
      </div>
    </div>

    <div class="rnc-progress">
      ${steps.map((s, i) => {
        const done = i < stepIndex || rnc.status === 'concluida';
        const active = i === stepIndex && rnc.status !== 'concluida';
        return `<div class="progress-step ${done ? 'done' : ''} ${active ? 'active' : ''} ${active && rnc.status === 'bloqueada' ? 'blocked' : ''}"><div class="progress-dot">${done ? '✓' : s.icon}</div><span>${s.label}</span></div>${i < steps.length - 1 ? `<div class="progress-line ${i < stepIndex ? 'done' : ''}"></div>` : ''}`;
      }).join('')}
    </div>

    ${rnc.status === 'bloqueada' ? `<div class="detail-alert red"><strong>🔒 RNC bloqueada</strong><span>O prazo para o setor enviar o tratamento expirou. A Qualidade precisa desbloquear para o setor continuar.</span></div>` : ''}

    <div class="detail-layout">
      <main class="detail-main">
        ${registroHtml()}

        ${evidenciasHtml()}

        <!--ACTIVE-->
        ${rnc.categoria ? `<section class="detail-section completed-section"><div class="section-heading"><div><span class="section-kicker">ETAPA 2</span><h3>Classificação e encaminhamento</h3></div><span class="stage-check">✓ Concluída</span></div><div class="detail-info-grid"><div><span>Categoria</span><strong>${esc(rnc.categoria)}</strong></div><div><span>Setor responsável</span><strong>${esc(rnc.setor_responsavel || '—')}</strong></div><div><span>Responsável</span><strong>${esc(rnc.responsavel_tratamento || '—')}</strong></div><div><span>Prioridade</span><strong>${esc(SEVERIDADES.find(s => s.id === rnc.prioridade)?.label || '—')}</strong></div></div>${rnc.comentario_classificacao ? `<div class="detail-text-block compact"><span>Orientação da Qualidade</span><p>${esc(rnc.comentario_classificacao)}</p></div>` : ''}<small class="detail-date">Classificada em ${formatDate(rnc.data_classificacao)}</small></section>` : ''}

        ${rnc.causa_raiz ? `<section class="detail-section completed-section"><div class="section-heading"><div><span class="section-kicker">ETAPA 3</span><h3>${reprovada && rnc.status === 'classificada' ? 'Tratamento anterior (reprovado)' : 'Tratamento e ação corretiva'}</h3></div><span class="stage-check ${reprovada && rnc.status === 'classificada' ? 'bad' : ''}">${reprovada && rnc.status === 'classificada' ? '✕ Reprovado' : '✓ Enviado à Qualidade'}</span></div><div class="treatment-grid"><div class="treatment-box"><span>Ação de correção imediata</span><p>${esc(rnc.acao_correcao || '—')}</p>${rnc.responsavel_correcao ? `<small>Responsável: ${esc(rnc.responsavel_correcao)}</small>` : ''}${rnc.prazo_correcao ? `<small>Prazo: ${new Date(rnc.prazo_correcao + 'T00:00').toLocaleDateString('pt-BR')}</small>` : ''}</div><div class="treatment-box"><span>Causa raiz</span><p>${esc(rnc.causa_raiz)}</p></div><div class="treatment-box full"><span>Ação corretiva / plano de ação</span><p>${esc(rnc.plano_acao)}</p>${rnc.responsavel_acao ? `<small>Responsável: ${esc(rnc.responsavel_acao)}</small>` : ''}${rnc.prazo_acao ? `<small>Prazo: ${new Date(rnc.prazo_acao + 'T00:00').toLocaleDateString('pt-BR')}</small>` : ''}</div></div><small class="detail-date">Registrado em ${formatDate(rnc.data_plano_acao)}</small></section>` : ''}

        ${rnc.verificacao_eficaz !== null && rnc.verificacao_eficaz !== undefined ? (() => { const ok = Number(rnc.verificacao_eficaz) === 1; return `<section class="detail-section completed-section"><div class="section-heading"><div><span class="section-kicker">ETAPA 4</span><h3>Verificação de eficácia</h3></div><span class="stage-check ${ok ? '' : 'bad'}">${ok ? '✓ Eficaz' : '✕ Não eficaz'}</span></div><div class="verification-result ${ok ? 'ok' : 'bad'}"><strong>${ok ? 'Ação corretiva considerada eficaz.' : 'Ação considerada não eficaz — RNC devolvida ao Tratamento.'}</strong>${rnc.verificacao_comentario ? `<p>${esc(rnc.verificacao_comentario)}</p>` : ''}</div><small class="detail-date">Verificada em ${formatDate(rnc.data_verificacao)}</small></section>`; })() : ''}

        <section class="detail-section">
          <div class="section-heading"><div><span class="section-kicker">COMUNICAÇÕES</span><h3>Devolutivas</h3></div><span class="section-count">${devolutivas.length}</span></div>
          ${devolutivas.length ? `<div class="communication-list">${devolutivas.map(d => `<div class="communication"><div class="communication-avatar">💬</div><div><p>${esc(d.mensagem)}</p><small>${esc(d.autor_nome)} · ${formatDate(d.data)}</small></div></div>`).join('')}</div>` : `<div class="empty-state" style="padding:1.375rem;">Nenhuma devolutiva enviada ainda.</div>`}
          ${(() => { const podeResponder = (isAdmin || setorDoUsuario) && !['bloqueada', 'concluida'].includes(rnc.status); return podeResponder ? `<div class="action-form secondary"><strong>Enviar devolutiva</strong><p>Mensagem entre a Qualidade e o setor responsável. Ela não muda a etapa da RNC.</p><textarea id="d-mensagem" placeholder="Escreva a mensagem..."></textarea><button class="btn btn-primary" id="btn-devolutiva" ${state.saving ? 'disabled' : ''}>💬 Enviar devolutiva</button></div>` : ''; })()}
        </section>
      </main>

      <aside class="detail-side">
        <section class="side-card"><div class="section-kicker">PRAZOS</div>${prazoHtml(prazoDev, 'Envio do tratamento')}${prazoHtml(prazoTrat, 'Tratamento')}${prazoHtml(prazoAcao, 'Plano de ação')}${!prazoDev && !prazoTrat && !prazoAcao ? `<div class="side-muted">Nenhum prazo definido.</div>` : ''}</section>
        <section class="side-card"><div class="section-kicker">RESPONSÁVEIS</div><div class="side-person"><span>Setor responsável</span><strong>${esc(rnc.setor_responsavel || 'Ainda não definido')}</strong></div><div class="side-person"><span>Responsável pelo tratamento</span><strong>${esc(rnc.responsavel_tratamento || 'Ainda não definido')}</strong></div></section>

        ${isAdmin && rnc.status === 'bloqueada' ? `<section class="side-card action-card red"><span class="section-kicker">LIBERAÇÃO</span><h3>🔓 Desbloquear RNC</h3><p>Defina um novo prazo para o setor enviar o tratamento.</p><div class="field"><span class="field-label">Novo prazo</span><input class="input" type="date" id="u-prazo-devolutiva" /></div><div class="field"><span class="field-label">Motivo (opcional)</span><textarea id="u-comentario" style="min-height:4.0625rem;" placeholder="Motivo da liberação..."></textarea></div><button class="btn btn-primary btn-block" id="btn-desbloquear" ${state.saving ? 'disabled' : ''}>🔓 Desbloquear</button></section>` : ''}

        <section class="side-card history-card"><div class="section-heading side-heading"><div><span class="section-kicker">AUDITORIA</span><h3>Histórico</h3></div></div>${historico.length ? `<div class="detail-timeline">${historico.map(h => `<div class="timeline-item"><div class="timeline-dot"></div><div><div class="timeline-action">${esc(h.acao)}</div>${h.comentario ? `<div class="timeline-comment">${esc(h.comentario)}</div>` : ''}<div class="timeline-date">${esc(h.autor)} · ${formatDate(h.data)}</div></div></div>`).join('')}</div>` : `<div class="side-muted">Nenhum evento registrado.</div>`}</section>
      </aside>
    </div>
  `;

  // Ações da etapa atual ficam sempre no centro do fluxo, não escondidas no final da página.
  if (isAdmin && rnc.status === 'aberta') {
    html = html.replace('<!--ACTIVE-->', `<section class="detail-section active-stage"><div class="section-heading"><div><span class="section-kicker">ETAPA 2 · CLASSIFICAÇÃO</span><h3>Classificar e encaminhar ao setor</h3></div><span class="stage-number">02</span></div><div class="form-row"><div class="field"><span class="field-label">Categoria</span><select id="c-categoria">${CATEGORIAS.map(c => `<option>${c}</option>`).join('')}</select></div><div class="field"><span class="field-label">Setor responsável</span><select id="c-setor">${SETORES.map(s => `<option>${s}</option>`).join('')}</select></div></div><div class="form-row"><div class="field"><span class="field-label">Responsável pelo tratamento</span><select id="c-responsavel" required><option value="">Selecione a pessoa do setor</option></select></div><div class="field"><span class="field-label">Prazo para o setor enviar o tratamento *</span><input class="input" type="date" id="c-prazo-devolutiva" required /></div></div><div class="field"><span class="field-label">E-mail de quem receberá o encaminhamento *</span><input class="input" type="email" id="c-responsavel-email" placeholder="E-mail do cadastro" readonly required /></div><div class="field"><span class="field-label">Prioridade</span><div class="pill-grid" id="c-prioridade-grid">${SEVERIDADES.map(s => `<div class="pill ${s.id === 'media' ? 'active' : ''}" data-sev="${s.id}">${s.label}</div>`).join('')}</div></div><div class="field"><span class="field-label">Orientação para o setor (opcional)</span><textarea id="c-comentario" style="min-height:4.6875rem;" placeholder="Instruções ou contexto adicional..."></textarea></div><button class="btn btn-primary btn-block" id="btn-classificar" ${state.saving ? 'disabled' : ''}>${state.saving ? '⏳' : '✔'} Confirmar classificação e encaminhar</button></section>`);
  }

  const setorPodeTratar = !isAdmin && rnc.setor_responsavel && rnc.setor_responsavel === state.usuario.setor;
  const podeAbrirEtapa02 = setorPodeTratar && rnc.status === 'classificada';
  if (podeAbrirEtapa02) {
    html = html.replace('<!--ACTIVE-->', `<section class="detail-section active-stage"><div class="section-heading"><div><span class="section-kicker">ETAPA 3 · TRATAMENTO</span><h3>Tratamento da não conformidade</h3></div><span class="stage-number">03</span></div><div class="detail-step-hint">A Qualidade encaminhou esta RNC para o setor <strong>${esc(rnc.setor_responsavel)}</strong>. Preencha o tratamento abaixo. <strong>Ao enviar, a RNC segue automaticamente para a verificação da Qualidade.</strong></div>${reprovada && rnc.verificacao_comentario ? `<div class="rejection-box"><strong>✕ Tratamento anterior reprovado pela Qualidade</strong><p>${esc(rnc.verificacao_comentario)}</p></div>` : ''}<div class="deadline-grid"><div><span>Enviar tratamento até</span><strong>${rnc.prazo_devolutiva ? formatDay(rnc.prazo_devolutiva) : 'Não definido'}</strong></div><div><span>Tratamento</span><strong>${rnc.prazo_tratamento ? formatDay(rnc.prazo_tratamento) : 'Não definido'}</strong></div><div><span>Correção</span><strong>${rnc.prazo_correcao ? formatDay(rnc.prazo_correcao) : 'Não definido'}</strong></div><div><span>Ação corretiva</span><strong>${rnc.prazo_acao ? formatDay(rnc.prazo_acao) : 'Não definido'}</strong></div></div><div class="field"><span class="field-label">Ação de correção imediata</span><textarea id="p-acao-correcao" style="min-height:4.6875rem;" placeholder="O que será feito de imediato para conter o problema?">${esc(rnc.acao_correcao || '')}</textarea></div><div class="form-row"><div class="field"><span class="field-label">Responsável pela correção</span><input class="input" id="p-resp-correcao" placeholder="Nome" value="${esc(rnc.responsavel_correcao || rnc.responsavel_tratamento || '')}" /></div><div class="field"><span class="field-label">Prazo definido pela Qualidade</span><div class="readonly-date">${rnc.prazo_correcao ? formatDay(rnc.prazo_correcao) : 'Não definido'}</div></div></div><div class="stage-divider"><span>Causa raiz e ação corretiva</span></div><div class="field"><span class="field-label">Causa raiz identificada</span><textarea id="p-causa" style="min-height:5.3125rem;" placeholder="Por que isso aconteceu? (5 porquês, Ishikawa etc.)">${esc(rnc.causa_raiz || '')}</textarea></div><div class="field"><span class="field-label">Ação corretiva</span><textarea id="p-plano" style="min-height:5.3125rem;" placeholder="Quais ações eliminarão a causa raiz e evitarão a reincidência?">${esc(rnc.plano_acao || '')}</textarea></div><div class="form-row"><div class="field"><span class="field-label">Responsável pela ação</span><input class="input" id="p-resp-acao" placeholder="Nome" value="${esc(rnc.responsavel_acao || '')}" /></div><div class="field"><span class="field-label">Prazo da ação — definido pela Qualidade</span><div class="readonly-date">${rnc.prazo_acao ? formatDay(rnc.prazo_acao) : 'Não definido'}</div></div></div><button class="btn btn-primary btn-block" id="btn-plano" ${state.saving ? 'disabled' : ''}>${state.saving ? '⏳' : '📤'} Enviar para verificação da Qualidade</button></section>`);
  }

  if (isAdmin && rnc.status === 'aguardando_verificacao') {
    html = html.replace('<!--ACTIVE-->', `<section class="detail-section active-stage"><div class="section-heading"><div><span class="section-kicker">ETAPA 4 · VERIFICAÇÃO</span><h3>Verificação de eficácia</h3></div><span class="stage-number">04</span></div><div class="detail-step-hint">Confira o tratamento enviado pelo setor. <strong>Eficaz:</strong> a RNC é concluída. <strong>Não eficaz:</strong> volta para o setor refazer, com o motivo e um novo prazo.</div><div class="pill-grid efficacy-grid" id="v-eficaz-grid"><div class="pill active" data-eficaz="1" style="color:var(--green);">✔ Foi eficaz</div><div class="pill" data-eficaz="0" style="color:var(--red);">✕ Não foi eficaz</div></div><div class="field"><span class="field-label" id="v-comentario-label">Comentário da verificação (opcional)</span><textarea id="v-comentario" style="min-height:4.6875rem;" placeholder="Evidências observadas na verificação..."></textarea></div><div class="field hidden" id="v-prazo-box"><span class="field-label">Novo prazo para o setor refazer o tratamento *</span><input class="input" type="date" id="v-novo-prazo" /></div><div class="error-box hidden" id="v-erro"></div><button class="btn btn-primary btn-block" id="btn-verificar" ${state.saving ? 'disabled' : ''}>${state.saving ? '⏳' : '✔'} Registrar verificação</button></section>`);
  }

  html = html.replace('<!--ACTIVE-->', '');
  container.innerHTML = html;

  const setorResponsavelSelect = document.getElementById('c-setor');
  const pessoaResponsavelSelect = document.getElementById('c-responsavel');
  const emailPessoaResponsavel = document.getElementById('c-responsavel-email');
  function atualizarPessoasDoSetor() {
    if (!setorResponsavelSelect || !pessoaResponsavelSelect || !emailPessoaResponsavel) return;
    const pessoas = state.usuarios.filter(u => Number(u.ativo) === 1 && u.setor === setorResponsavelSelect.value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email || ''));
    pessoaResponsavelSelect.innerHTML = '<option value="">Selecione a pessoa do setor</option>' + pessoas.map(u => `<option value="${u.id}" data-email="${esc(u.email)}">${esc(u.nome)}</option>`).join('');
    emailPessoaResponsavel.value = '';
    if (!pessoas.length) pessoaResponsavelSelect.innerHTML = '<option value="">Nenhum usuário ativo do setor tem e-mail cadastrado</option>';
  }
  setorResponsavelSelect?.addEventListener('change', atualizarPessoasDoSetor);
  pessoaResponsavelSelect?.addEventListener('change', () => {
    emailPessoaResponsavel.value = pessoaResponsavelSelect.selectedOptions[0]?.dataset.email || '';
  });
  atualizarPessoasDoSetor();

  document.getElementById('btn-voltar')?.addEventListener('click', () => { editandoRegistroId = null; mostrarAddEvidencia = false; setState({ view: 'lista' }); });
  const srcsFotos = fotos.map(f => urlAnexo(f.caminho_arquivo));
  container.querySelectorAll('.detail-foto').forEach(img => {
    img.addEventListener('click', () => abrirGaleria(srcsFotos, parseInt(img.dataset.idx, 10)));
  });
  container.querySelectorAll('.btn-ver-evidencia').forEach(btn => btn.addEventListener('click', () => {
    const tipo = btn.dataset.tipo;
    const idx = Number(btn.dataset.idx);
    const item = tipo === 'video' ? videos[idx] : arquivos[idx];
    if (item) abrirVisualizadorEvidencia(item, tipo);
  }));

  // Registro: editar (Qualidade)
  document.getElementById('btn-editar-registro')?.addEventListener('click', () => { editandoRegistroId = rnc.id; setState({ error: '', aviso: '' }); });
  document.getElementById('btn-cancelar-edicao')?.addEventListener('click', () => { editandoRegistroId = null; setState({ error: '' }); });
  document.getElementById('e-origem')?.addEventListener('change', (e) => document.getElementById('e-fornecedor-wrap').classList.toggle('hidden', e.target.value === 'interna'));
  document.getElementById('e-reincidente')?.addEventListener('change', (e) => document.getElementById('e-anterior-wrap').classList.toggle('hidden', e.target.value !== '1'));
  document.getElementById('btn-salvar-registro')?.addEventListener('click', () => {
    const v = id => document.getElementById(id).value.trim();
    const erro = document.getElementById('e-erro');
    if (!v('e-titulo') || !v('e-local') || !v('e-descricao')) {
      erro.textContent = 'Preencha o título, o local e a descrição da ocorrência.';
      erro.classList.remove('hidden');
      return;
    }
    editarRnc({
      id: rnc.id,
      titulo: v('e-titulo'), origem: document.getElementById('e-origem').value, nome_fornecedor_cliente: v('e-fornecedor'),
      setor_origem: document.getElementById('e-setor').value, local: v('e-local'),
      codigo_produto: v('e-cod'), op_lote: v('e-op'), descricao_produto: v('e-desc-produto'),
      maquina_fabricada: document.getElementById('e-maquina-fabricada').value,
      reincidente: document.getElementById('e-reincidente').value === '1' ? 1 : 0, rnc_anterior: v('e-anterior'),
      severidade: document.getElementById('e-severidade').value, descricao: v('e-descricao'), acao_imediata: v('e-acao'),
    });
  });

  // Evidências: adicionar (Qualidade)
  document.getElementById('btn-add-evid')?.addEventListener('click', () => { mostrarAddEvidencia = true; setState({ error: '', aviso: '' }); });
  document.getElementById('btn-cancelar-evid')?.addEventListener('click', () => { mostrarAddEvidencia = false; setState({ error: '' }); });
  document.getElementById('btn-enviar-evid')?.addEventListener('click', () => {
    const erro = document.getElementById('ev-erro');
    const fd = new FormData();
    fd.append('rnc_id', rnc.id);
    const limites = { 'ev-fotos': ['fotos[]', 35], 'ev-videos': ['videos[]', 35], 'ev-arquivos': ['arquivos[]', 20] };
    let qtd = 0, msg = '';
    Object.entries(limites).forEach(([id, [campo, mb]]) => {
      Array.from(document.getElementById(id).files).forEach(f => {
        if (f.size > mb * 1048576) { msg = `"${f.name}" passa de ${mb} MB.`; return; }
        fd.append(campo, f); qtd++;
      });
    });
    if (msg || !qtd) {
      erro.textContent = msg || 'Selecione ao menos um arquivo para enviar.';
      erro.classList.remove('hidden');
      return;
    }
    adicionarEvidencias(fd);
  });

  document.getElementById('btn-devolutiva')?.addEventListener('click', () => {
    const msg = document.getElementById('d-mensagem').value.trim();
    if (!msg) return;
    enviarDevolutiva(rnc.id, msg);
  });
  document.getElementById('btn-desbloquear')?.addEventListener('click', () => {
    const prazo = document.getElementById('u-prazo-devolutiva').value;
    if (!prazo) { setState({ error: 'Informe o novo prazo de devolutiva.' }); return; }
    desbloquearRnc({ id: rnc.id, prazo_devolutiva: prazo, comentario: document.getElementById('u-comentario').value.trim() });
  });

  let prioridade = 'media';
  container.querySelectorAll('#c-prioridade-grid .pill').forEach(el => el.addEventListener('click', () => {
    prioridade = el.dataset.sev;
    container.querySelectorAll('#c-prioridade-grid .pill').forEach(p => p.classList.remove('active'));
    el.classList.add('active');
  }));
  document.getElementById('btn-classificar')?.addEventListener('click', () => {
    const pessoaResponsavel = document.getElementById('c-responsavel');
    const emailResponsavel = document.getElementById('c-responsavel-email');
    if (!pessoaResponsavel.value) { pessoaResponsavel.reportValidity(); return; }
    if (!emailResponsavel.value.trim() || !emailResponsavel.checkValidity()) { emailResponsavel.reportValidity(); return; }
    classificarRnc({
      id: rnc.id,
      categoria: document.getElementById('c-categoria').value,
      setor_responsavel: document.getElementById('c-setor').value,
      responsavel_usuario_id: Number(pessoaResponsavel.value),
      prazo_devolutiva: document.getElementById('c-prazo-devolutiva').value,
      prioridade,
      comentario: document.getElementById('c-comentario').value,
    });
  });
  document.getElementById('btn-plano')?.addEventListener('click', () => {
    const causa = document.getElementById('p-causa').value.trim();
    const plano = document.getElementById('p-plano').value.trim();
    if (!causa || !plano) { setState({ error: 'Preencha ao menos a causa raiz e a ação corretiva.' }); return; }
    registrarPlanoAcao({
      id: rnc.id,
      acao_correcao: document.getElementById('p-acao-correcao').value.trim(),
      responsavel_correcao: document.getElementById('p-resp-correcao').value.trim(),
      prazo_correcao: rnc.prazo_correcao || null,
      causa_raiz: causa,
      plano_acao: plano,
      responsavel_acao: document.getElementById('p-resp-acao').value.trim(),
      prazo_acao: rnc.prazo_acao || null,
    });
  });
    let eficaz = 1;
  container.querySelectorAll('#v-eficaz-grid .pill').forEach(el => el.addEventListener('click', () => {
    eficaz = parseInt(el.dataset.eficaz, 10);
    container.querySelectorAll('#v-eficaz-grid .pill').forEach(p => p.classList.remove('active'));
    el.classList.add('active');
    document.getElementById('v-prazo-box')?.classList.toggle('hidden', eficaz === 1);
    const lbl = document.getElementById('v-comentario-label');
    if (lbl) lbl.textContent = eficaz === 1 ? 'Comentário da verificação (opcional)' : 'Motivo — o que o setor precisa refazer? *';
  }));
  document.getElementById('btn-verificar')?.addEventListener('click', () => {
    const comentario = document.getElementById('v-comentario').value.trim();
    const novoPrazo = document.getElementById('v-novo-prazo')?.value || '';
    const erro = document.getElementById('v-erro');
    let msg = '';
    if (eficaz === 0 && !comentario) msg = 'Explique o motivo para o setor saber o que precisa ser refeito.';
    else if (eficaz === 0 && !novoPrazo) msg = 'Defina um novo prazo para o setor refazer o tratamento.';
    if (msg) { erro.textContent = msg; erro.classList.remove('hidden'); return; }
    verificarEficacia({ id: rnc.id, eficaz, comentario, novo_prazo: novoPrazo });
  });
}

// ---------- Dashboard (admin) ----------
let chartInstances = [];
function destruirGraficos() {
  chartInstances.forEach(c => c.destroy());
  chartInstances = [];
}

function renderDashboard(container) {
  if (state.usuario?.perfil !== 'admin') { container.innerHTML = `<div class="error-box">Acesso restrito aos administradores da Qualidade.</div>`; return; }
  const e = state.estatisticas;
  if (!e) { container.innerHTML = `<button class="back-link" id="btn-voltar">← Voltar</button><div class="dash-loading">${dashboardError ? `<div class="error-box">${esc(dashboardError)} <button class="btn btn-subtle btn-sm" id="btn-atualizar-dash">Tentar novamente</button></div>` : '⏳ Carregando indicadores...'}</div>`; document.getElementById('btn-voltar').addEventListener('click', () => setState({view:'lista'})); document.getElementById('btn-atualizar-dash')?.addEventListener('click', carregarEstatisticas); return; }
  const pct = n => `${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`;
  const num = n => Number(n || 0).toLocaleString('pt-BR');
  const days = n => Number(n || 0) ? `${Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} d` : '—';
  const options = e.opcoes_filtros || {};
  const optionList = (items, selected, emptyLabel, label = value => value) => `<option value="">${emptyLabel}</option>${(items || []).map(value => `<option value="${esc(value)}" ${String(selected) === String(value) ? 'selected' : ''}>${esc(label(value))}</option>`).join('')}`;
  const statusLabels = { aberta: 'Classificação', classificada: 'Tratamento', aguardando_verificacao: 'Verificação', concluida: 'Concluída', bloqueada: 'Bloqueada' };
  const originLabels = { interna: 'Interna', fornecedor: 'Fornecedor', cliente: 'Cliente' };
  const severityLabels = { baixa: 'Baixa', media: 'Média', alta: 'Alta', __nao_informada__: 'Não informada' };
  const machines = e.maquinas || [];
  const cards = [
    ['RNCs no recorte', num(e.total_geral), 'var(--text)'], ['Classificação', num(e.abertas), 'var(--amber)'], ['Tratamento', num(e.em_tratamento), 'var(--blue)'], ['Verificação', num(e.em_verificacao), '#B98CE0'],
    ['Concluídas', num(e.concluidas), 'var(--green)'], ['Atrasadas', num(e.atrasadas), 'var(--red)'], ['Bloqueadas', num(e.bloqueadas), 'var(--red)'], ['Reincidentes', num(e.reincidentes), 'var(--amber)'], ['Sem máquina vinculada', num(e.sem_maquina), 'var(--text-muted)'],
  ];
  const metrics = [
    ['Taxa de conclusão', pct(e.taxa_conclusao)], ['RNCs em atraso', pct(e.taxa_atraso)],
    ['Tempo médio até concluir', days(e.tempo_medio_dias)], ['Tempo médio até devolutiva', days(e.tempo_medio_devolutiva_dias)],
    ['Devolutivas no prazo', pct(e.taxa_devolutiva_no_prazo)], ['Conclusões no prazo', pct(e.taxa_conclusao_no_prazo)],
    ['Verificações eficazes', pct(e.taxa_verificacao_eficaz)], ['Idade média do backlog', days(e.idade_media_abertas_dias)],
  ];
  const activeFilters = Object.entries(dashboardFilters).filter(([key, value]) => value !== '' && !(key === 'periodo' && value === '365')).length;
  const machineName = value => value === 'Não informada' ? 'Não informada' : value;
  container.innerHTML = `
    <button class="back-link" id="btn-voltar">← Voltar</button>
    <div class="dash-heading">
      <div><span class="section-kicker">ANÁLISE GERENCIAL</span><h2>Dashboard da Qualidade</h2><p>Volume, prazos, eficácia e recorrência das não conformidades.</p></div>
      <button class="btn btn-ghost btn-sm" id="btn-atualizar-dash" ${state.dashboardLoading ? 'disabled' : ''}>${state.dashboardLoading ? '⏳ Atualizando' : '↻ Atualizar'}</button>
    </div>
    ${dashboardError ? `<div class="error-box">${esc(dashboardError)}</div>` : ''}
    <form id="dash-filters" class="dash-filter-panel">
      <div class="dash-filter-heading"><div><strong>Filtros do painel</strong><small>${activeFilters ? `${activeFilters} filtro(s) adicional(is) aplicado(s)` : 'Indicadores calculados com os filtros selecionados'}</small></div><span class="dash-filter-icon">⌕</span></div>
      <div class="dash-filter-grid">
        <label>Período<select id="df-periodo"><option value="30" ${dashboardFilters.periodo === '30' ? 'selected' : ''}>Últimos 30 dias</option><option value="90" ${dashboardFilters.periodo === '90' ? 'selected' : ''}>Últimos 90 dias</option><option value="180" ${dashboardFilters.periodo === '180' ? 'selected' : ''}>Últimos 6 meses</option><option value="365" ${dashboardFilters.periodo === '365' ? 'selected' : ''}>Últimos 12 meses</option><option value="all" ${dashboardFilters.periodo === 'all' ? 'selected' : ''}>Todo o histórico</option><option value="custom" ${dashboardFilters.periodo === 'custom' ? 'selected' : ''}>Período personalizado</option></select></label>
        <label>Máquina<select name="maquina_fabricada">${optionList(options.maquinas, dashboardFilters.maquina_fabricada, 'Todas as máquinas', value => value === '__sem_maquina__' ? 'Sem máquina vinculada' : value)}</select></label>
        <label>Setor de origem<select name="setor_origem">${optionList(options.setores_origem, dashboardFilters.setor_origem, 'Todos os setores')}</select></label>
        <label>Setor responsável<select name="setor_responsavel">${optionList(options.setores_responsaveis, dashboardFilters.setor_responsavel, 'Todos os responsáveis', value => value === '__nao_definido__' ? 'Não definido' : value)}</select></label>
        <label>Categoria<select name="categoria">${optionList(options.categorias, dashboardFilters.categoria, 'Todas as categorias', value => value === '__nao_classificada__' ? 'Não classificada' : value)}</select></label>
        <label>Severidade<select name="severidade">${optionList(options.severidades, dashboardFilters.severidade, 'Todas as severidades', value => severityLabels[value] || value)}</select></label>
        <label>Status<select name="status">${optionList(Object.keys(statusLabels), dashboardFilters.status, 'Todos os status', value => statusLabels[value] || value)}</select></label>
        <label>Origem<select name="origem">${optionList(['interna','fornecedor','cliente'], dashboardFilters.origem, 'Todas as origens', value => originLabels[value] || value)}</select></label>
        <label>Responsável pelo tratamento<select name="responsavel_tratamento">${optionList(options.responsaveis, dashboardFilters.responsavel_tratamento, 'Todos os responsáveis')}</select></label>
        <label>Reincidência<select name="reincidente"><option value="">Todas</option><option value="1" ${dashboardFilters.reincidente === '1' ? 'selected' : ''}>Somente reincidentes</option><option value="0" ${dashboardFilters.reincidente === '0' ? 'selected' : ''}>Sem reincidência</option></select></label>
        <label>Reabertura<select name="reaberta"><option value="">Todas</option><option value="1" ${dashboardFilters.reaberta === '1' ? 'selected' : ''}>Já reabertas</option><option value="0" ${dashboardFilters.reaberta === '0' ? 'selected' : ''}>Nunca reabertas</option></select></label>
        <label class="dash-check"><input type="checkbox" name="atrasadas" value="1" ${dashboardFilters.atrasadas === '1' ? 'checked' : ''}> Apenas atrasadas</label>
      </div>
      <div id="dash-custom-dates" class="dash-date-grid ${dashboardFilters.periodo === 'custom' ? '' : 'hidden'}"><label>Data inicial<input type="date" name="data_inicio" value="${esc(dashboardFilters.data_inicio)}"></label><label>Data final<input type="date" name="data_fim" value="${esc(dashboardFilters.data_fim)}"></label></div>
      <div class="dash-filter-actions"><button class="btn btn-primary btn-sm" type="submit">Aplicar filtros</button><button class="btn btn-ghost btn-sm" id="btn-limpar-dash" type="button">Limpar filtros</button></div>
    </form>
    <div class="dash-cards">
      ${cards.map(c => `<div class="dash-card"><div class="num" style="color:${c[2]};">${c[1]}</div><div class="label">${c[0]}</div></div>`).join('')}
    </div>
    <div class="dash-cards dash-metric-cards">
      ${metrics.map(m => `<div class="dash-card"><div class="num">${m[1]}</div><div class="label">${m[0]}</div></div>`).join('')}
    </div>
    <div class="dash-grid">
      <div class="chart-box"><h3>RNCs por máquina</h3><p class="chart-note">Volume no recorte selecionado.</p><canvas id="ch-maquina"></canvas></div>
      <div class="chart-box"><h3>Status por máquina</h3><p class="chart-note">Composição das RNCs nas 12 máquinas com maior volume.</p><canvas id="ch-maquina-status"></canvas></div>
      <div class="chart-box"><h3>Severidade por máquina</h3><p class="chart-note">Distribuição de severidade por máquina.</p><canvas id="ch-maquina-severidade"></canvas></div>
      <div class="chart-box"><h3>Tempo médio de conclusão por máquina</h3><p class="chart-note">Dias entre abertura e conclusão, considerando RNCs concluídas.</p><canvas id="ch-maquina-tempo"></canvas></div>
      <div class="chart-box chart-wide"><h3>Evolução mensal por máquina</h3><p class="chart-note">Série mensal das 5 máquinas com maior volume no recorte.</p><canvas id="ch-maquina-mes"></canvas></div>
      <div class="chart-box"><h3>RNCs por status</h3><canvas id="ch-status"></canvas></div>
      <div class="chart-box"><h3>RNCs por severidade</h3><canvas id="ch-severidade"></canvas></div>
      <div class="chart-box"><h3>RNCs por setor de origem</h3><canvas id="ch-setor"></canvas></div>
      <div class="chart-box"><h3>RNCs por categoria</h3><canvas id="ch-categoria"></canvas></div>
      <div class="chart-box"><h3>RNCs por origem</h3><canvas id="ch-origem"></canvas></div>
      <div class="chart-box"><h3>Aberturas por mês</h3><p class="chart-note">Tendência no período filtrado.</p><canvas id="ch-mes"></canvas></div>
      <div class="chart-box"><h3>Dia da semana de abertura</h3><canvas id="ch-dia"></canvas></div>
      <div class="chart-box"><h3>RNCs por setor responsável</h3><canvas id="ch-responsavel"></canvas></div>
    </div>`;
  const tableRows = machines.length ? machines.map(row => `<tr><th>${esc(row.maquina)}</th><td>${num(row.total)}</td><td>${num(row.abertas)}</td><td>${num(row.em_tratamento)}</td><td>${num(row.em_verificacao)}</td><td>${num(row.concluidas)}</td><td class="${Number(row.atrasadas) ? 'dash-alert' : ''}">${num(row.atrasadas)}</td><td>${num(row.reincidentes)}</td><td>${num(row.reabertas)}</td><td>${days(row.tempo_medio_dias)}</td><td>${row.verificacoes_realizadas ? pct(Number(row.verificacoes_eficazes||0)/Number(row.verificacoes_realizadas)*100) : '—'}</td><td>${row.conclusoes_com_prazo ? pct(Number(row.concluidas_no_prazo||0)/Number(row.conclusoes_com_prazo)*100) : '—'}</td></tr>`).join('') : '<tr><td colspan="12">Nenhuma RNC encontrada nesse recorte.</td></tr>';
  container.insertAdjacentHTML('beforeend', `<section class="dash-machine-table"><div class="dash-table-heading"><div><h3>Resumo por máquina</h3><p>Inclui RNCs sem máquina vinculada para revelar lacunas de preenchimento.</p></div><button class="btn btn-subtle btn-sm" id="btn-exportar-maquinas">⇩ Exportar CSV</button></div><div class="dash-table-scroll"><table><thead><tr><th>Máquina</th><th>Total</th><th>Classificação</th><th>Tratamento</th><th>Verificação</th><th>Concluídas</th><th>Atrasadas</th><th>Reincidentes</th><th>Reabertas</th><th>Média conclusão</th><th>Eficácia verificada</th><th>Conclusões no prazo</th></tr></thead><tbody>${tableRows}</tbody></table></div><p class="dash-footnote">Taxas de eficácia e conclusão no prazo usam apenas RNCs com verificação ou prazo registrado, respectivamente.</p></section>`);
  document.getElementById('btn-voltar').addEventListener('click', () => { destruirGraficos(); setState({view:'lista'}); });
  document.getElementById('btn-atualizar-dash').addEventListener('click', carregarEstatisticas);
  const filterForm = document.getElementById('dash-filters');
  const periodSelect = document.getElementById('df-periodo');
  periodSelect.addEventListener('change', () => document.getElementById('dash-custom-dates').classList.toggle('hidden', periodSelect.value !== 'custom'));
  filterForm.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(filterForm);
    dashboardFilters = { ...DASH_FILTERS_DEFAULT, periodo: data.get('periodo') || periodSelect.value };
    for (const key of Object.keys(dashboardFilters)) {
      if (key === 'periodo') continue;
      dashboardFilters[key] = key === 'atrasadas' ? (data.get(key) ? '1' : '') : String(data.get(key) || '');
    }
    carregarEstatisticas();
  });
  document.getElementById('btn-limpar-dash').addEventListener('click', () => { dashboardFilters = { ...DASH_FILTERS_DEFAULT }; carregarEstatisticas(); });
  document.getElementById('btn-exportar-maquinas').addEventListener('click', () => {
    const columns = ['Máquina','Total RNCs','Classificação','Tratamento','Verificação','Concluídas','Atrasadas','Reincidentes','Reabertas','Média de conclusão (dias)','Verificações eficazes (%)','Conclusões no prazo (%)'];
    const quote = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = [columns, ...machines.map(row => [row.maquina,row.total,row.abertas,row.em_tratamento,row.em_verificacao,row.concluidas,row.atrasadas,row.reincidentes,row.reabertas,row.tempo_medio_dias ?? '',row.verificacoes_realizadas ? Number(row.verificacoes_eficazes || 0) / Number(row.verificacoes_realizadas) * 100 : '',row.conclusoes_com_prazo ? Number(row.concluidas_no_prazo || 0) / Number(row.conclusoes_com_prazo) * 100 : ''])];
    const csv = '\uFEFF' + rows.map(row => row.map(quote).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'resumo-rncs-por-maquina.csv'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  destruirGraficos();
  if (typeof Chart === 'undefined') return;
  Chart.defaults.font.size = Math.round(parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.8);
  const palette = ['#E3A23C','#5B8DD9','#4E9E77','#DD5B4F','#B98CE0','#36A6A0','#E68145','#76879A'];
  const registerChart = (id, config) => { const canvas = document.getElementById(id); if (canvas) chartInstances.push(new Chart(canvas, config)); };
  const makeBar = (id, obj, horiz = false) => { const labels = Object.keys(obj); registerChart(id, { type:'bar', data:{labels,datasets:[{data:labels.map(k=>obj[k]),backgroundColor:palette,borderRadius:4,maxBarThickness:30}]}, options:{responsive:true,maintainAspectRatio:false,indexAxis:horiz?'y':'x',plugins:{legend:{display:false}},scales:{x:{beginAtZero:true,grid:{display:!horiz},ticks:{precision:0}},y:{beginAtZero:true,grid:{display:horiz},ticks:{autoSkip:false}}}}}); };
  const makeDough = (id, obj, colorSet = palette) => { const labels = Object.keys(obj); registerChart(id,{type:'doughnut',data:{labels,datasets:[{data:labels.map(k=>obj[k]),backgroundColor:colorSet,borderWidth:0,hoverOffset:5}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}}}}); };
  const topMachineRows = machines.slice(0,12);
  const topMachineLabels = topMachineRows.map(row => machineName(row.maquina));
  const machineStatusFields = [['abertas','Classificação','#E3A23C'],['em_tratamento','Tratamento','#5B8DD9'],['em_verificacao','Verificação','#B98CE0'],['concluidas','Concluídas','#4E9E77'],['bloqueadas','Bloqueadas','#DD5B4F']];
  const machineSeverityFields = [['alta','Alta','#DD5B4F'],['media','Média','#E3A23C'],['baixa','Baixa','#5B8DD9'],['Não informada','Não informada','#76879A']];
  const stackedMachineChart = (id, fields, dataField) => registerChart(id,{type:'bar',data:{labels:topMachineLabels,datasets:fields.map(([key,label,color])=>({label,data:topMachineRows.map(row=>dataField(row,key)),backgroundColor:color,borderRadius:2}))},options:{responsive:true,maintainAspectRatio:false,indexAxis:'y',plugins:{legend:{position:'bottom'}},scales:{x:{stacked:true,beginAtZero:true,ticks:{precision:0}},y:{stacked:true,ticks:{autoSkip:false}}}}});
  makeBar('ch-maquina', Object.fromEntries(topMachineRows.map(row=>[machineName(row.maquina),Number(row.total)])), true);
  stackedMachineChart('ch-maquina-status', machineStatusFields, (row,key)=>Number(row[key]||0));
  stackedMachineChart('ch-maquina-severidade', machineSeverityFields, (row,key)=>Number((e.maquinas_por_severidade?.[row.maquina]||{})[key]||0));
  makeBar('ch-maquina-tempo', Object.fromEntries(topMachineRows.filter(row=>row.tempo_medio_dias !== null).map(row=>[machineName(row.maquina),Number(row.tempo_medio_dias)])), true);
  const monthLabels = Object.keys(e.por_mes || {});
  const seriesMachines = Object.keys(e.serie_maquina_mes || {});
  registerChart('ch-maquina-mes',{type:'line',data:{labels:monthLabels,datasets:seriesMachines.map((machine,index)=>({label:machine,data:monthLabels.map(month=>Number(e.serie_maquina_mes[machine][month]||0)),borderColor:palette[index%palette.length],backgroundColor:palette[index%palette.length],tension:.25,fill:false}))},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{position:'bottom'}},scales:{y:{beginAtZero:true,ticks:{precision:0}}}}});
  makeBar('ch-status', Object.fromEntries(Object.keys(STATUS_META).map(k=>[STATUS_META[k].label,e.por_status[k]||0])));
  makeDough('ch-severidade', Object.fromEntries(Object.entries(e.por_severidade).map(([k,v])=>[severityLabels[k]||k,v])), ['#5B8DD9','#E3A23C','#DD5B4F','#76879A']);
  makeBar('ch-setor',e.por_setor,true); makeDough('ch-categoria',e.por_categoria); makeDough('ch-origem',Object.fromEntries(Object.entries(e.por_origem).map(([k,v])=>[({interna:'Interna',fornecedor:'Fornecedor',cliente:'Cliente'})[k]||k,v])));
  makeBar('ch-responsavel',e.por_setor_responsavel,true);
  makeBar('ch-dia', e.por_dia_semana || {});
  registerChart('ch-mes',{type:'line',data:{labels:monthLabels,datasets:[{label:'Aberturas',data:monthLabels.map(m=>e.por_mes[m]),borderColor:'#5B8DD9',backgroundColor:'rgba(91,141,217,.18)',fill:true,tension:.25}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,ticks:{precision:0}}}}});
}

// ---------- Gestão de usuários (admin) ----------
function renderUsuarios(container) {
  let html = `
    ${state.aviso ? `<div class="success-box">✅ ${esc(state.aviso)}</div>` : ''}
    ${state.error ? `<div class="error-box">⚠️ ${esc(state.error)}</div>` : ''}
    <button class="back-link" id="btn-voltar">← Voltar</button>
    <h2 style="font-size:1.1875rem;font-weight:700;margin:0 0 1rem;">Usuários do sistema</h2>

    <div class="card" style="margin-bottom:1.25rem;">
      <div style="font-weight:700;font-size:0.9062rem;margin-bottom:0.75rem;">Novo usuário</div>
      <div class="field">
        <span class="field-label">Nome<span class="req"> *</span></span>
        <input class="input" id="nu-nome" placeholder="Ex: Maria Souza" />
      </div>
      <div class="field">
        <span class="field-label">E-mail<span class="req"> *</span></span>
        <input class="input" id="nu-email" type="email" placeholder="nome@empresa.com.br" />
      </div>
      <div class="form-row">
        <div class="field">
          <span class="field-label">Usuário (login)<span class="req"> *</span></span>
          <input class="input" id="nu-login" placeholder="ex: maria.souza" />
        </div>
        <div class="field">
          <span class="field-label">Senha<span class="req"> *</span></span>
          <input class="input" id="nu-senha" type="password" placeholder="mín. 4 caracteres" />
        </div>
      </div>
      <div class="field">
        <span class="field-label">Setor<span class="req"> *</span></span>
        <select class="input" id="nu-setor">
          ${SETORES.map(s => `<option value="${s}">${s}</option>`).join('')}
        </select>
      </div>
      <span class="field-label">Perfil</span>
      <div class="pill-grid" id="nu-perfil-grid" style="grid-template-columns:1fr 1fr;">
        <div class="pill active" data-perfil="usuario">Usuário de campo</div>
        <div class="pill" data-perfil="admin">Admin da Qualidade</div>
      </div>
      <button class="btn btn-primary btn-block" id="btn-criar-usuario" ${state.saving ? 'disabled' : ''}>
        ${state.saving ? '⏳' : '+'} Criar usuário
      </button>
    </div>

    <div style="font-weight:700;font-size:0.9062rem;margin-bottom:0.625rem;">Usuários cadastrados</div>
    <div style="display:flex;flex-direction:column;gap:0.5rem;">
      ${state.usuarios.map(u => `
        <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;">
          <div>
            <div class="user-list-heading"><div style="font-weight:600;font-size:0.875rem;">${esc(u.nome)} ${!u.ativo ? '<span style="color:var(--red);font-size:0.7188rem;">(inativo)</span>' : ''}</div><button type="button" class="btn btn-subtle btn-sm btn-abrir-edicao" data-user-id="${u.id}">Editar</button></div>
            <div style="font-size:0.75rem;color:var(--text-muted);">@${esc(u.login)} · ${u.perfil === 'admin' ? 'Admin da Qualidade' : 'Usuário de campo'} · ${esc(u.setor || 'Sem setor')}</div>
            <div class="user-email-edit"><input class="input input-sm" type="email" id="email-usuario-${u.id}" value="${esc(u.email || '')}" placeholder="E-mail do usuário" /><button type="button" class="btn btn-subtle btn-sm btn-salvar-email" data-id="${u.id}">Salvar e-mail</button></div>
            <details class="user-edit-details" id="editar-usuario-${u.id}">
              <summary>Dados da conta</summary>
              <div class="user-edit-grid">
                <label>Nome<input class="input input-sm" id="edit-nome-${u.id}" value="${esc(u.nome)}" /></label>
                <label>Login<input class="input input-sm" id="edit-login-${u.id}" value="${esc(u.login)}" /></label>
                <label>E-mail<input class="input input-sm" type="email" id="edit-email-${u.id}" value="${esc(u.email || '')}" placeholder="nome@empresa.com.br" /></label>
                <label>Setor<select class="input input-sm" id="edit-setor-${u.id}">${SETORES.map(s => `<option value="${esc(s)}" ${u.setor === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
                <label>Perfil<select class="input input-sm" id="edit-perfil-${u.id}"><option value="usuario" ${u.perfil === 'usuario' ? 'selected' : ''}>Usuário de campo</option><option value="admin" ${u.perfil === 'admin' ? 'selected' : ''}>Admin da Qualidade</option></select></label>
                <label>Nova senha<input class="input input-sm" type="password" id="edit-senha-${u.id}" placeholder="Deixe em branco para manter" autocomplete="new-password" /></label>
              </div>
              <button type="button" class="btn btn-primary btn-sm btn-atualizar-usuario" data-user-id="${u.id}">Salvar alterações</button>
            </details>
          </div>
          ${u.id !== state.usuario.id ? `
            <div class="user-row-actions">
              <button class="btn ${u.ativo ? 'btn-ghost' : 'btn-subtle'} btn-sm" data-id="${u.id}" data-ativo="${u.ativo ? 0 : 1}">
                ${u.ativo ? 'Desativar' : 'Reativar'}
              </button>
              <button class="btn btn-danger-outline btn-sm btn-excluir-usuario" data-user-id="${u.id}">Excluir</button>
            </div>` : `<span style="font-size:0.7188rem;color:var(--text-muted);">Você</span>`}
        </div>`).join('')}
    </div>
  `;
  container.innerHTML = html;

  document.getElementById('btn-voltar').addEventListener('click', () => setState({ view: 'lista' }));

  let perfil = 'usuario';
  container.querySelectorAll('#nu-perfil-grid .pill').forEach(el => {
    el.addEventListener('click', () => {
      perfil = el.dataset.perfil;
      container.querySelectorAll('#nu-perfil-grid .pill').forEach(p => p.classList.remove('active'));
      el.classList.add('active');
    });
  });

  document.getElementById('btn-criar-usuario').addEventListener('click', async () => {
    const nome = document.getElementById('nu-nome').value.trim();
    const email = document.getElementById('nu-email').value.trim();
    const login = document.getElementById('nu-login').value.trim();
    const senha = document.getElementById('nu-senha').value;
    const setor = document.getElementById('nu-setor').value;
    if (!nome || !email || !login || !senha || !setor) return;
    if (!document.getElementById('nu-email').checkValidity()) { document.getElementById('nu-email').reportValidity(); return; }
    const ok = await criarUsuario({ nome, email, login, senha, perfil, setor });
    if (ok) setState({ view: 'usuarios' });
  });

  container.querySelectorAll('[data-id]').forEach(btn => {
    if (btn.classList.contains('btn-salvar-email')) {
      btn.addEventListener('click', () => {
        const email = document.getElementById(`email-usuario-${btn.dataset.id}`).value.trim();
        if (!email || !document.getElementById(`email-usuario-${btn.dataset.id}`).checkValidity()) {
          document.getElementById(`email-usuario-${btn.dataset.id}`).reportValidity();
          return;
        }
        salvarEmailUsuario(parseInt(btn.dataset.id, 10), email);
      });
    }
  });
  container.querySelectorAll('button[data-ativo]').forEach(btn => {
    btn.addEventListener('click', () => {
      alterarStatusUsuario(parseInt(btn.dataset.id, 10), parseInt(btn.dataset.ativo, 10));
    });
  });
  container.querySelectorAll('.btn-excluir-usuario').forEach(btn => btn.addEventListener('click', () => {
    excluirUsuario(parseInt(btn.dataset.userId, 10));
  }));
  container.querySelectorAll('.btn-atualizar-usuario').forEach(btn => btn.addEventListener('click', () => {
    const id = Number(btn.dataset.userId);
    const emailEl = document.getElementById(`edit-email-${id}`);
    if (!emailEl.checkValidity()) { emailEl.reportValidity(); return; }
    atualizarUsuario({
      id,
      nome: document.getElementById(`edit-nome-${id}`).value.trim(),
      login: document.getElementById(`edit-login-${id}`).value.trim(),
      email: emailEl.value.trim(),
      setor: document.getElementById(`edit-setor-${id}`).value,
      perfil: document.getElementById(`edit-perfil-${id}`).value,
      senha: document.getElementById(`edit-senha-${id}`).value,
    });
  }));
  container.querySelectorAll('.btn-abrir-edicao').forEach(btn => btn.addEventListener('click', () => {
    const panel = document.getElementById(`editar-usuario-${btn.dataset.userId}`);
    panel.open = !panel.open;
    btn.textContent = panel.open ? 'Fechar' : 'Editar';
  }));
}

// Área dedicada para cadastrar e corrigir e-mails de contas já existentes.
function renderEmailsUsuarios(container) {
  container.innerHTML = `
    <button class="back-link" id="btn-voltar-emails">← Voltar</button>
    <h2 style="font-size:1.1875rem;font-weight:700;margin:0 0 .5rem;">E-mails dos usuários</h2>
    <p style="color:var(--text-muted);margin:0 0 1rem;">Informe o e-mail de cada pessoa para que ela receba as notificações das RNCs.</p>
    ${state.aviso ? `<div class="success-box">✅ ${esc(state.aviso)}</div>` : ''}
    ${state.error ? `<div class="error-box">⚠️ ${esc(state.error)}</div>` : ''}
    <div style="display:flex;flex-direction:column;gap:.625rem;">
      ${state.usuarios.map(u => `
        <div class="card user-email-row">
          <div><strong>${esc(u.nome)}</strong><div style="font-size:.75rem;color:var(--text-muted);">@${esc(u.login)} · ${esc(u.setor || 'Sem setor')}${u.ativo ? '' : ' · Inativo'}</div></div>
          <div class="user-email-edit"><input class="input input-sm" type="email" id="email-usuario-${u.id}" value="${esc(u.email || '')}" placeholder="nome@empresa.com.br" aria-label="E-mail de ${esc(u.nome)}" /><button type="button" class="btn btn-primary btn-sm btn-salvar-email" data-id="${u.id}">Salvar e-mail</button></div>
        </div>`).join('') || '<div class="card">Nenhum usuário cadastrado.</div>'}
    </div>`;
  document.getElementById('btn-voltar-emails').addEventListener('click', () => setState({ view: 'lista' }));
  container.querySelectorAll('.btn-salvar-email').forEach(btn => btn.addEventListener('click', () => {
    const input = document.getElementById(`email-usuario-${btn.dataset.id}`);
    if (!input.value.trim() || !input.checkValidity()) { input.reportValidity(); return; }
    salvarEmailUsuario(parseInt(btn.dataset.id, 10), input.value.trim());
  }));
}

// ---------- Início ----------
verificarSessao();
render();
