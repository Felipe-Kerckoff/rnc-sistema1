<?php
require '../config.php';
$admin = exigirAdmin();

$dados = json_decode(file_get_contents('php://input'), true);
$id = $dados['id'] ?? null;
$ativo = isset($dados['ativo']) ? (int) $dados['ativo'] : null;

if (!$id || $ativo === null) {
    http_response_code(400);
    die(json_encode(['erro' => 'Dados inválidos.']));
}
if ((int) $id === (int) $admin['id']) {
    http_response_code(400);
    die(json_encode(['erro' => 'Você não pode desativar seu próprio usuário.']));
}

$pdo->prepare("UPDATE usuarios SET ativo = ? WHERE id = ?")->execute([$ativo, $id]);
echo json_encode(['sucesso' => true]);
