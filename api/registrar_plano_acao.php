<?php
// ETAPA 3 — TRATAMENTO (somente usuários do setor responsável)
// O setor preenche contenção, causa raiz e ação corretiva.
// Ao registrar, a RNC é ENVIADA AUTOMATICAMENTE para a Etapa 4 (Verificação) da Qualidade.
require '../config.php';
$u = exigirLogin();
bloquearRncsVencidas($pdo);

$dados = json_decode(file_get_contents('php://input'), true);
$id = $dados['id'] ?? null;

$acaoCorrecao       = trim($dados['acao_correcao'] ?? '');
$responsavelCorrecao = trim($dados['responsavel_correcao'] ?? '');
$causaRaiz          = trim($dados['causa_raiz'] ?? '');
$planoAcao          = trim($dados['plano_acao'] ?? '');
$responsavelAcao    = trim($dados['responsavel_acao'] ?? '');

if (!$id || !$causaRaiz || !$planoAcao) {
    http_response_code(400);
    die(json_encode(['erro' => 'Preencha ao menos a causa raiz e a ação corretiva.']));
}

$stmtRnc = $pdo->prepare("SELECT id, status, setor_responsavel FROM rncs WHERE id = ?");
$stmtRnc->execute([$id]);
$rnc = $stmtRnc->fetch(PDO::FETCH_ASSOC);
if (!$rnc) {
    http_response_code(404);
    die(json_encode(['erro' => 'RNC não encontrada.']));
}

if (!$rnc['setor_responsavel'] || $rnc['setor_responsavel'] !== $u['setor']) {
    http_response_code(403);
    die(json_encode(['erro' => 'Apenas usuários do setor responsável podem preencher o tratamento.']));
}
if ($rnc['status'] === 'bloqueada') {
    http_response_code(423);
    die(json_encode(['erro' => 'RNC bloqueada: o prazo do tratamento expirou. Solicite à Qualidade o desbloqueio.']));
}
if (!in_array($rnc['status'], ['classificada', 'em_tratamento'], true)) {
    http_response_code(409);
    die(json_encode(['erro' => 'Esta RNC não está na etapa de Tratamento.']));
}

$stmt = $pdo->prepare(
    "UPDATE rncs SET status = 'aguardando_verificacao',
     acao_correcao = ?, responsavel_correcao = ?,
     causa_raiz = ?, plano_acao = ?, responsavel_acao = ?,
     plano_acao_por_id = ?, data_plano_acao = NOW(), devolutiva_em = NOW()
     WHERE id = ?"
);
$stmt->execute([
    $acaoCorrecao ?: null, $responsavelCorrecao ?: null,
    $causaRaiz, $planoAcao, $responsavelAcao ?: null,
    $u['id'], $id,
]);

$pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao) VALUES (?, ?, ?)")
    ->execute([$id, $u['nome'], "Tratamento registrado pelo setor {$u['setor']} — enviado para verificação da Qualidade"]);

echo json_encode(['sucesso' => true]);
