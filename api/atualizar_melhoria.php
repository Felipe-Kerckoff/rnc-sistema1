<?php
// Admin da Qualidade ou usuário do setor destinatário atualiza a sugestão.
require '../config.php';
$u = exigirLogin();
$admin = $u['perfil'] === 'admin';

$d = json_decode(file_get_contents('php://input'), true);
$id      = (int)($d['id'] ?? 0);
$status  = $d['status'] ?? '';
$parecer = trim($d['parecer'] ?? '');
$resp    = trim($d['responsavel'] ?? '');
$prazo   = trim($d['prazo'] ?? '');

$validos = ['enviada','em_analise','aprovada','em_execucao','concluida','recusada'];
if (!$id || !in_array($status, $validos, true)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Escolha um status válido.']));
}

$st = $pdo->prepare("SELECT status, setor FROM melhorias WHERE id = ?");
$st->execute([$id]);
$melhoria = $st->fetch(PDO::FETCH_ASSOC);
if (!$melhoria) { http_response_code(404); die(json_encode(['erro' => 'Sugestão não encontrada.'])); }
if (!$admin && (!$u['setor'] || $u['setor'] !== $melhoria['setor'])) {
    http_response_code(403);
    die(json_encode(['erro' => 'Somente o setor destinatário pode atualizar esta sugestão.']));
}
$atual = $melhoria['status'];
if (in_array($atual, ['concluida','recusada'], true)) {
    http_response_code(409);
    die(json_encode(['erro' => 'Esta sugestão já foi encerrada e não pode mais ser alterada.']));
}
if ($status === 'recusada' && !$parecer) {
    http_response_code(400);
    die(json_encode(['erro' => 'Explique o motivo da recusa no parecer.']));
}
if ($prazo !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $prazo)) $prazo = '';

$rotulos = ['enviada'=>'Enviada ao setor','em_analise'=>'Em avaliação','aprovada'=>'Aprovada','em_execucao'=>'Em execução','concluida'=>'Concluída','recusada'=>'Recusada'];

$pdo->prepare(
    "UPDATE melhorias SET status = ?, parecer = ?, responsavel = ?, prazo = ?, avaliado_por_id = ?, data_avaliacao = NOW(),
            concluida_em = IF(? = 'concluida', NOW(), NULL)
     WHERE id = ?"
)->execute([$status, $parecer ?: null, $resp ?: null, $prazo ?: null, $u['id'], $status, $id]);

$acao = $status === $atual ? 'Atualizou os dados da sugestão' : 'Status alterado para: ' . $rotulos[$status];
$pdo->prepare("INSERT INTO melhoria_historico (melhoria_id, autor, acao, comentario) VALUES (?, ?, ?, ?)")
    ->execute([$id, $u['nome'], $acao, $parecer ?: null]);

echo json_encode(['sucesso' => true]);
