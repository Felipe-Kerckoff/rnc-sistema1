<?php
require '../config.php';
exigirAdmin();

$dados = json_decode(file_get_contents('php://input'), true);
$id = (int)($dados['id'] ?? 0);
$email = strtolower(trim($dados['email'] ?? ''));
if (!$id || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Informe um e-mail valido para o usuario.']));
}
$stmt = $pdo->prepare("UPDATE usuarios SET email = ? WHERE id = ?");
$stmt->execute([$email, $id]);
if ($stmt->rowCount() === 0) {
    $check = $pdo->prepare("SELECT id FROM usuarios WHERE id = ?");
    $check->execute([$id]);
    if (!$check->fetch()) {
        http_response_code(404);
        die(json_encode(['erro' => 'Usuario nao encontrado.']));
    }
}
echo json_encode(['sucesso' => true]);
