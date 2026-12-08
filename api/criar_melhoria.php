<?php
// Abertura de uma sugestão para máquinas fabricadas pela Chapecó Soluções (independente das RNCs).
require '../config.php';
require_once '_anexos.php';
$u = exigirLogin();

$titulo   = trim($_POST['titulo'] ?? '');
$maquina  = trim($_POST['maquina'] ?? '');
$setor    = trim($_POST['setor'] ?? '');
$tipo     = $_POST['tipo_beneficio'] ?? 'produtividade';
$impacto  = $_POST['impacto'] ?? 'media';
$situacao = trim($_POST['situacao_atual'] ?? '');
$proposta = trim($_POST['proposta'] ?? '');
$benef    = trim($_POST['beneficio_esperado'] ?? '');
$maquinasFabricadas = [
    'Batedeira de Manteiga', 'Central CIP', 'Cheesematic', 'Cutter Mixer',
    'Dreno Prensa Parcial', 'Dreno Prensa Total', 'Elevador e Alimentador',
    'Extrusora', 'Filadeira', 'Filtro Estático', 'Formadora de Blocos',
    'Fracionador', 'Hidrovia Aberta', 'Hidrovia Fechada', 'Lavadora de Caixas',
    'Seladora', 'Tanque de Encolhimento', 'Tanque de Fermentação', 'Triblender',
    'Túnel de Secagem',
];
$setoresPermitidos = ['Almoxarifado', 'Assistência', 'Compras', 'Corte', 'Dobra', 'Engenharia', 'Fábrica', 'Montagem Final', 'Usinagem', 'Logistica'];

if (!$titulo || !$maquina || !$setor || !$situacao || !$proposta) {
    http_response_code(400);
    die(json_encode(['erro' => 'Preencha título, identificação da máquina fabricada, setor, situação atual e a melhoria proposta.']));
}
if (!in_array($maquina, $maquinasFabricadas, true)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Selecione uma máquina fabricada pela Chapecó Soluções.']));
}
if (!in_array($setor, $setoresPermitidos, true)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Selecione um setor destinatário válido.']));
}
if (!in_array($tipo, ['seguranca','produtividade','qualidade','custo','ergonomia','manutencao','higienizacao'], true)) $tipo = 'produtividade';
if (!in_array($impacto, ['baixa','media','alta'], true)) $impacto = 'media';

$pdo->prepare(
    "INSERT INTO melhorias (usuario_id, titulo, maquina, setor, tipo_beneficio, impacto, situacao_atual, proposta, beneficio_esperado)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
)->execute([$u['id'], $titulo, $maquina, $setor, $tipo, $impacto, $situacao, $proposta, $benef ?: null]);
$id = $pdo->lastInsertId();

$pdo->prepare("INSERT INTO melhoria_historico (melhoria_id, autor, acao, comentario) VALUES (?, ?, 'Sugestão encaminhada diretamente ao setor', ?)")
    ->execute([$id, $u['nome'], $setor]);

// --- Upload de arquivos (mesmas regras das RNCs) ---
$uploadDir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR;
if (!is_dir($uploadDir)) mkdir($uploadDir, 0750, true);
$rejeitados = 0;

function salvarAnexoMelhoria($nomeOriginal, $tmp, $id, $tipo, $pdo, $uploadDir) {
    $ext = strtolower(pathinfo($nomeOriginal, PATHINFO_EXTENSION));
    if (!validarUploadEvidencia($nomeOriginal, $tmp, $tipo)) return false;
    $nome = 'mel_' . $tipo . '_' . bin2hex(random_bytes(16)) . '.' . $ext;
    if (move_uploaded_file($tmp, $uploadDir . $nome)) {
        $pdo->prepare("INSERT INTO melhoria_anexos (melhoria_id, tipo, caminho_arquivo, nome_original) VALUES (?, ?, ?, ?)")
            ->execute([$id, $tipo, 'uploads/' . $nome, $nomeOriginal]);
        return true;
    }
    return false;
}

if (!empty($_FILES['fotos'])) {
    $qtd = 0;
    if (is_array($_FILES['fotos']['name'] ?? null)) {
        foreach ($_FILES['fotos']['name'] as $i => $nome) {
            if ($qtd >= 3) { $rejeitados++; continue; }
            if (($_FILES['fotos']['error'][$i] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK
                && salvarAnexoMelhoria($nome, $_FILES['fotos']['tmp_name'][$i], $id, 'foto', $pdo, $uploadDir)) $qtd++;
            else $rejeitados++;
        }
    }
}
if (!empty($_FILES['video'])) {
    if (($_FILES['video']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
        if (!salvarAnexoMelhoria($_FILES['video']['name'], $_FILES['video']['tmp_name'], $id, 'video', $pdo, $uploadDir)) $rejeitados++;
    } elseif (($_FILES['video']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) $rejeitados++;
}

echo json_encode(['sucesso' => true, 'id' => $id, 'anexos_rejeitados' => $rejeitados]);
