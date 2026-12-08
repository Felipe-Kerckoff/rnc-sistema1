<?php
require '../config.php';
// Endpoint público de cadastro — não exige login.

$dados  = json_decode(file_get_contents('php://input'), true);
$nome   = trim($dados['nome'] ?? '');
$login  = trim($dados['login'] ?? '');
$senha  = $dados['senha'] ?? '';
$email  = strtolower(trim($dados['email'] ?? ''));
$perfil = 'usuario';
$setor = trim($dados['setor'] ?? '');

if (!$nome || !$login || !$senha || !$setor || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Preencha nome, usuário, senha e setor.']));
}
if (strlen($senha) < 4) {
    http_response_code(400);
    die(json_encode(['erro' => 'A senha deve ter pelo menos 4 caracteres.']));
}
if (strlen($login) < 3) {
    http_response_code(400);
    die(json_encode(['erro' => 'O usuário deve ter pelo menos 3 caracteres.']));
}

$existe = $pdo->prepare("SELECT id FROM usuarios WHERE login = ?");
$existe->execute([$login]);
if ($existe->fetch()) {
    http_response_code(409);
    die(json_encode(['erro' => 'Já existe uma conta com esse usuário. Escolha outro.']));
}

$hash = password_hash($senha, PASSWORD_BCRYPT);
$pdo->prepare("INSERT INTO usuarios (nome, login, senha, email, perfil, setor) VALUES (?, ?, ?, ?, ?, ?)")
    ->execute([$nome, $login, $hash, $email, 'usuario', $setor]);

echo json_encode(['sucesso' => true]);
