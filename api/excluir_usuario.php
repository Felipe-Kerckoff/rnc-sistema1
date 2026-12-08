<?php
require '../config.php';
$admin = exigirAdmin();

$dados = json_decode(file_get_contents('php://input'), true) ?: [];
$id = (int)($dados['id'] ?? 0);
if (!$id) {
    http_response_code(400);
    die(json_encode(['erro' => 'Informe o usuário que deseja excluir.']));
}
if ($id === (int)$admin['id']) {
    http_response_code(400);
    die(json_encode(['erro' => 'Você não pode excluir a própria conta.']));
}

$stmt = $pdo->prepare('SELECT perfil, ativo FROM usuarios WHERE id = ?');
$stmt->execute([$id]);
$usuario = $stmt->fetch(PDO::FETCH_ASSOC);
if (!$usuario) {
    http_response_code(404);
    die(json_encode(['erro' => 'Usuário não encontrado.']));
}

if ($usuario['perfil'] === 'admin' && (int)$usuario['ativo'] === 1) {
    $adminsAtivos = (int)$pdo->query("SELECT COUNT(*) FROM usuarios WHERE perfil = 'admin' AND ativo = 1")->fetchColumn();
    if ($adminsAtivos <= 1) {
        http_response_code(409);
        die(json_encode(['erro' => 'Não é possível excluir o último administrador ativo do sistema.']));
    }
}

try {
    $pdo->prepare('DELETE FROM usuarios WHERE id = ?')->execute([$id]);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        http_response_code(409);
        die(json_encode(['erro' => 'Este usuário possui RNCs, melhorias ou histórico vinculado. Desative a conta para preservar esses registros.']));
    }
    throw $e;
}

echo json_encode(['sucesso' => true]);
