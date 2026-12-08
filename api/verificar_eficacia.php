<?php
// ETAPA 4 — VERIFICAÇÃO (somente Gestor da Qualidade)
// Eficaz  -> Etapa 5 (Concluída).
// Não eficaz -> a RNC volta para o Tratamento do mesmo setor, com novo prazo e o motivo.
require '../config.php';
$admin = exigirAdmin();

$dados = json_decode(file_get_contents('php://input'), true);
$id         = $dados['id'] ?? null;
$eficaz     = isset($dados['eficaz']) ? (int) $dados['eficaz'] : null;
$comentario = trim($dados['comentario'] ?? '');
$novoPrazo  = trim($dados['novo_prazo'] ?? '');

if (!$id || $eficaz === null) {
    http_response_code(400);
    die(json_encode(['erro' => 'Informe se a ação foi eficaz.']));
}

$stmtRnc = $pdo->prepare("SELECT status, setor_responsavel FROM rncs WHERE id = ?");
$stmtRnc->execute([$id]);
$rnc = $stmtRnc->fetch(PDO::FETCH_ASSOC);
if (!$rnc) {
    http_response_code(404);
    die(json_encode(['erro' => 'RNC não encontrada.']));
}
if ($rnc['status'] !== 'aguardando_verificacao') {
    http_response_code(409);
    die(json_encode(['erro' => 'Esta RNC não está na etapa de Verificação.']));
}

if ($eficaz === 1) {
    $pdo->prepare(
        "UPDATE rncs SET status = 'concluida', concluida_em = NOW(), verificacao_eficaz = 1, verificacao_comentario = ?,
         verificado_por_id = ?, data_verificacao = NOW() WHERE id = ?"
    )->execute([$comentario ?: null, $admin['id'], $id]);

    $pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao, comentario) VALUES (?, ?, 'Verificação aprovada — ação eficaz. RNC concluída', ?)")
        ->execute([$id, $admin['nome'], $comentario ?: null]);
} else {
    if (!$comentario) {
        http_response_code(400);
        die(json_encode(['erro' => 'Explique o motivo para o setor saber o que precisa ser refeito.']));
    }
    if (!$novoPrazo || $novoPrazo < date('Y-m-d')) {
        http_response_code(400);
        die(json_encode(['erro' => 'Defina um novo prazo (hoje ou data futura) para o setor refazer o tratamento.']));
    }
    $pdo->prepare(
        "UPDATE rncs SET status = 'classificada', concluida_em = NULL, verificacao_eficaz = 0, verificacao_comentario = ?,
         verificado_por_id = ?, data_verificacao = NOW(), reaberturas = reaberturas + 1,
         prazo_devolutiva = ?, devolutiva_em = NULL, bloqueada_em = NULL WHERE id = ?"
    )->execute([$comentario, $admin['id'], $novoPrazo, $id]);

    $pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao, comentario) VALUES (?, ?, ?, ?)")
        ->execute([$id, $admin['nome'], 'Verificação reprovada — RNC devolvida ao Tratamento (' . $rnc['setor_responsavel'] . ') até ' . date('d/m/Y', strtotime($novoPrazo)), $comentario]);
}

echo json_encode(['sucesso' => true]);
