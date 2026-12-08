<?php
require '../config.php';
ini_set('display_errors', '0');
$rncId = null;
set_exception_handler(function (Throwable $e) use (&$rncId) {
    error_log('[RNC criar_rnc] ' . $e->getMessage());
    http_response_code(500);
    $mensagem = 'O servidor encontrou um erro ao registrar a RNC.';
    if (stripos($e->getMessage(), 'maquina_fabricada') !== false) {
        $mensagem = 'O banco precisa da atualização database_migracao_rnc_maquina_fabricada.sql. Execute-a no phpMyAdmin e tente novamente.';
    } elseif (stripos($e->getMessage(), 'rnc_anexos') !== false || stripos($e->getMessage(), 'tipo') !== false) {
        $mensagem = 'O banco precisa da atualização database_migracao_v8.sql para anexos. Execute-a no phpMyAdmin.';
    }
    if ($rncId) $mensagem .= ' A RNC já foi criada (ID ' . $rncId . '); volte à lista antes de tentar novamente para evitar duplicidade.';
    echo json_encode(['erro' => $mensagem, 'rnc_salva' => (bool)$rncId, 'id' => $rncId]);
});
$u = exigirLogin();

$titulo        = trim($_POST['titulo'] ?? '');
$descricao     = trim($_POST['descricao'] ?? '');
$origem        = $_POST['origem'] ?? 'interna';
$nomeFornCli   = trim($_POST['nome_fornecedor_cliente'] ?? '');
$setorOrigem   = trim($_POST['setor_origem'] ?? '');
$local         = trim($_POST['local'] ?? '');
$codigoProduto = trim($_POST['codigo_produto'] ?? '');
$maquinaFabricada = trim($_POST['maquina_fabricada'] ?? '');
$descProduto   = trim($_POST['descricao_produto'] ?? '');
$opLote        = trim($_POST['op_lote'] ?? '');
$reincidente   = isset($_POST['reincidente']) && $_POST['reincidente'] === '1' ? 1 : 0;
$rncAnterior   = trim($_POST['rnc_anterior'] ?? '');
$severidade    = $_POST['severidade'] ?? 'media';
$acaoImediata  = trim($_POST['acao_imediata'] ?? '');

if (!$titulo || !$descricao || !$local) {
    http_response_code(400);
    die(json_encode(['erro' => 'Preencha todos os campos obrigatórios.']));
}
if (!in_array($origem, ['interna', 'fornecedor', 'cliente'])) {
    $origem = 'interna';
}
$maquinasFabricadas = [
    'Batedeira de Manteiga', 'Central CIP', 'Cheesematic', 'Cutter Mixer',
    'Dreno Prensa Parcial', 'Dreno Prensa Total', 'Elevador e Alimentador',
    'Extrusora', 'Filadeira', 'Filtro Estático', 'Formadora de Blocos',
    'Fracionador', 'Hidrovia Aberta', 'Hidrovia Fechada', 'Lavadora de Caixas',
    'Seladora', 'Tanque de Encolhimento', 'Tanque de Fermentação', 'Triblender',
    'Túnel de Secagem',
];
if ($maquinaFabricada !== '' && !in_array($maquinaFabricada, $maquinasFabricadas, true)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Selecione uma máquina válida do catálogo.']));
}

$stmt = $pdo->prepare(
    "INSERT INTO rncs (
        usuario_id, titulo, descricao, origem, nome_fornecedor_cliente, setor_origem,
        local_ocorrencia, codigo_produto, maquina_fabricada, descricao_produto, op_lote, reincidente,
        rnc_anterior, severidade, acao_imediata
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
);
$stmt->execute([
    $u['id'], $titulo, $descricao, $origem, $nomeFornCli ?: null, $setorOrigem,
    $local, $codigoProduto ?: null, $maquinaFabricada ?: null, $descProduto ?: null, $opLote ?: null, $reincidente,
    $rncAnterior ?: null, $severidade, $acaoImediata ?: null,
]);
$rncId = $pdo->lastInsertId();

$pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao) VALUES (?, ?, 'Abertura da RNC')")
    ->execute([$rncId, $u['nome']]);

// --- Upload de evidências (fotos, vídeo e arquivos) ---
require_once '_anexos.php';
$contagemAnexos = [];
processarUploadsRnc($pdo, $rncId, $contagemAnexos);

require_once '_email.php';
$numeroRnc = date('Y') . '-' . str_pad((string)$rncId, 3, '0', STR_PAD_LEFT);
$corpoEmail = "Uma nova RNC foi registrada e aguarda análise da Qualidade.\n\n";
$corpoEmail .= "RNC: {$numeroRnc}\nTítulo: {$titulo}\nSetor de origem: {$setorOrigem}\nLocal: {$local}\nSeveridade: {$severidade}\n";
if ($maquinaFabricada !== '') $corpoEmail .= "Máquina fabricada: {$maquinaFabricada}\n";
$corpoEmail .= "\nAcesse o sistema para classificar e encaminhar a ocorrência:\n" . URL_SISTEMA_RNC;
$emailsAdmins = [];
try {
    $emailsAdmins = emailsQualidade($pdo);
} catch (Throwable $e) {
    // Falha de e-mail não deve invalidar uma RNC que já foi registrada.
    error_log('[RNC e-mail destinatários] ' . $e->getMessage());
}
$notificacao = notificarEmails($emailsAdmins, "Nova RNC {$numeroRnc} aguarda a Qualidade", $corpoEmail);

echo json_encode([
    'sucesso' => true,
    'id' => $rncId,
    'fotos_salvas' => $contagemAnexos['foto'] ?? 0,
    'email_enviado' => $notificacao['enviados'] > 0,
    'email_aviso' => $notificacao['aviso'],
]);
