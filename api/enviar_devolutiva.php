<?php
// Devolutivas = mensagens entre a Qualidade e o setor/solicitante.
// NÃO mudam a etapa da RNC (quem avança as etapas são: classificação, tratamento e verificação).
require '../config.php';
$u = exigirLogin();
bloquearRncsVencidas($pdo);

$dados = json_decode(file_get_contents('php://input'), true);
$id       = $dados['id'] ?? null;
$mensagem = trim($dados['mensagem'] ?? '');

if (!$id || !$mensagem) {
    http_response_code(400);
    die(json_encode(['erro' => 'Escreva uma mensagem para enviar a devolutiva.']));
}

$stmt = $pdo->prepare("SELECT id, usuario_id, setor_responsavel, status FROM rncs WHERE id = ?");
$stmt->execute([$id]);
$rnc = $stmt->fetch(PDO::FETCH_ASSOC);
if (!$rnc) {
    http_response_code(404);
    die(json_encode(['erro' => 'RNC não encontrada.']));
}
if ($u['perfil'] !== 'admin' && (int)$rnc['usuario_id'] !== (int)$u['id'] && $rnc['setor_responsavel'] !== $u['setor']) {
    http_response_code(403);
    die(json_encode(['erro' => 'Você não tem permissão para responder esta RNC.']));
}
if ($u['perfil'] !== 'admin' && $rnc['status'] === 'bloqueada') {
    http_response_code(423);
    die(json_encode(['erro' => 'RNC bloqueada por prazo vencido. Solicite à Qualidade o desbloqueio.']));
}

$pdo->prepare("INSERT INTO rnc_devolutivas (rnc_id, usuario_id, autor_nome, mensagem) VALUES (?, ?, ?, ?)")
    ->execute([$id, $u['id'], $u['nome'], $mensagem]);

$pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao) VALUES (?, ?, 'Enviou uma devolutiva')")
    ->execute([$id, $u['nome']]);

echo json_encode(['sucesso' => true]);
