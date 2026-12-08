<?php
// ETAPA 2 — CLASSIFICAÇÃO (somente Gestor da Qualidade)
// A RNC aberta chega à Qualidade, que define categoria, setor responsável e prazos.
// Ao confirmar, a RNC segue para a Etapa 3 (Tratamento) no setor escolhido.
require '../config.php';
$admin = exigirAdmin();

$dados = json_decode(file_get_contents('php://input'), true);

$id                    = $dados['id'] ?? null;
$categoria             = $dados['categoria'] ?? '';
$setorResponsavel      = $dados['setor_responsavel'] ?? '';
$responsavelUsuarioId  = (int)($dados['responsavel_usuario_id'] ?? 0);
$prioridade            = $dados['prioridade'] ?? 'media';
$prazo                 = $dados['prazo_tratamento'] ?? null;
$prazoDevolutiva       = $dados['prazo_devolutiva'] ?? null;
$prazoCorrecao         = $dados['prazo_correcao'] ?? null;
$prazoAcao             = $dados['prazo_acao'] ?? null;
$comentario            = trim($dados['comentario'] ?? '');

if (!$id || !$categoria || !$setorResponsavel || !$responsavelUsuarioId) {
    http_response_code(400);
    die(json_encode(['erro' => 'Informe a categoria, o setor e a pessoa responsável pelo tratamento.']));
}
if ($prazo === '') { $prazo = null; }
if ($prazoCorrecao === '') { $prazoCorrecao = null; }
if ($prazoAcao === '') { $prazoAcao = null; }
if ($prazoDevolutiva === '') { $prazoDevolutiva = null; }
if (!$prazoDevolutiva) {
    http_response_code(400);
    die(json_encode(['erro' => 'Defina o prazo para o setor enviar o tratamento.']));
}
if ($prazoDevolutiva < date('Y-m-d')) {
    http_response_code(400);
    die(json_encode(['erro' => 'O prazo do tratamento deve ser hoje ou uma data futura.']));
}

$stmtRnc = $pdo->prepare("SELECT status, titulo, YEAR(data_abertura) AS ano_abertura FROM rncs WHERE id = ?");
$stmtRnc->execute([$id]);
$rnc = $stmtRnc->fetch(PDO::FETCH_ASSOC);
if (!$rnc) {
    http_response_code(404);
    die(json_encode(['erro' => 'RNC não encontrada.']));
}
if ($rnc['status'] !== 'aberta') {
    http_response_code(409);
    die(json_encode(['erro' => 'Esta RNC já foi classificada e não está mais na etapa de Classificação.']));
}

$stmtResponsavel = $pdo->prepare("SELECT nome, email FROM usuarios WHERE id = ? AND setor = ? AND ativo = 1 LIMIT 1");
$stmtResponsavel->execute([$responsavelUsuarioId, $setorResponsavel]);
$responsavel = $stmtResponsavel->fetch(PDO::FETCH_ASSOC);
if (!$responsavel || !filter_var($responsavel['email'] ?? '', FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    die(json_encode(['erro' => 'O responsÃ¡vel selecionado precisa ter um e-mail vÃ¡lido e pertencer ao setor escolhido.']));
}
$responsavelTratamento = $responsavel['nome'];
$responsavelEmail = $responsavel['email'];

$stmt = $pdo->prepare(
    "UPDATE rncs SET status = 'classificada', categoria = ?, setor_responsavel = ?,
     responsavel_tratamento = ?, responsavel_email = ?, prioridade = ?, prazo_tratamento = ?,
     prazo_devolutiva = ?, prazo_correcao = ?, prazo_acao = ?, devolutiva_em = NULL, bloqueada_em = NULL,
     comentario_classificacao = ?, classificado_por_id = ?, data_classificacao = NOW()
     WHERE id = ?"
);
$stmt->execute([$categoria, $setorResponsavel, $responsavelTratamento ?: null, $responsavelEmail, $prioridade, $prazo, $prazoDevolutiva, $prazoCorrecao, $prazoAcao, $comentario ?: null, $admin['id'], $id]);

$acao = "Classificada e encaminhada para {$setorResponsavel} (Tratamento)" . ($responsavelTratamento ? " — resp.: {$responsavelTratamento}" : '') . " — prazo para o tratamento: " . date('d/m/Y', strtotime($prazoDevolutiva));
$pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao, comentario) VALUES (?, ?, ?, ?)")
    ->execute([$id, $admin['nome'], $acao, $comentario ?: null]);

require_once '_email.php';
$numeroRnc = $rnc['ano_abertura'] . '-' . str_pad((string)$id, 3, '0', STR_PAD_LEFT);
$corpoEmail = "Uma RNC foi encaminhada para o seu setor tratar.\n\n";
$corpoEmail .= "RNC: {$numeroRnc}\nTítulo: {$rnc['titulo']}\nSetor responsável: {$setorResponsavel}\n";
if ($responsavelTratamento !== '') $corpoEmail .= "Responsável: {$responsavelTratamento}\n";
$corpoEmail .= "Prazo para enviar o tratamento: " . date('d/m/Y', strtotime($prazoDevolutiva)) . "\n";
$corpoEmail .= "Categoria: {$categoria}\nPrioridade: {$prioridade}\n";
if ($comentario !== '') $corpoEmail .= "\nOrientação da Qualidade: {$comentario}\n";
$corpoEmail .= "\nAcesse o sistema para consultar os detalhes e registrar o tratamento:\n" . URL_SISTEMA_RNC;
$notificacao = notificarEmails([$responsavelEmail], "RNC {$numeroRnc} encaminhada para tratamento", $corpoEmail);

echo json_encode([
    'sucesso' => true,
    'email_enviado' => $notificacao['enviados'] > 0,
    'email_aviso' => $notificacao['aviso'],
]);
