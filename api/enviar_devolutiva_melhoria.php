<?php
// Mensagens entre quem sugeriu a melhoria, o setor destinatário e a Qualidade.
require '../config.php';
$u = exigirLogin();

$d = json_decode(file_get_contents('php://input'), true);
$id  = (int)($d['id'] ?? 0);
$msg = trim($d['mensagem'] ?? '');
if (!$id || !$msg) {
    http_response_code(400);
    die(json_encode(['erro' => 'Escreva uma mensagem para enviar.']));
}

$st = $pdo->prepare("SELECT usuario_id, setor FROM melhorias WHERE id = ?");
$st->execute([$id]);
$melhoria = $st->fetch(PDO::FETCH_ASSOC);
if (!$melhoria) { http_response_code(404); die(json_encode(['erro' => 'Sugestão não encontrada.'])); }
$autorizado = $u['perfil'] === 'admin'
    || (int)$melhoria['usuario_id'] === (int)$u['id']
    || (!empty($u['setor']) && $u['setor'] === $melhoria['setor']);
if (!$autorizado) {
    http_response_code(403);
    die(json_encode(['erro' => 'Você não tem permissão para responder esta sugestão.']));
}

$pdo->prepare("INSERT INTO melhoria_devolutivas (melhoria_id, usuario_id, autor_nome, mensagem) VALUES (?, ?, ?, ?)")
    ->execute([$id, $u['id'], $u['nome'], $msg]);
$pdo->prepare("INSERT INTO melhoria_historico (melhoria_id, autor, acao) VALUES (?, ?, 'Enviou uma devolutiva')")
    ->execute([$id, $u['nome']]);

echo json_encode(['sucesso' => true]);
