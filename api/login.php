<?php
require '../config.php';

$dados = json_decode(file_get_contents('php://input'), true);
$login = trim($dados['login'] ?? '');
$senha = $dados['senha'] ?? '';

if (!$login || !$senha) {
    http_response_code(400);
    die(json_encode(['erro' => 'Informe usuário e senha.']));
}

$stmt = $pdo->prepare("SELECT id, nome, login, senha, perfil, setor, ativo FROM usuarios WHERE login = ?");
$stmt->execute([$login]);
$u = $stmt->fetch(PDO::FETCH_ASSOC);

if (!$u || !password_verify($senha, $u['senha']) || !$u['ativo']) {
    http_response_code(401);
    die(json_encode(['erro' => 'Usuário ou senha inválidos.']));
}

session_regenerate_id(true);
$_SESSION['csrf_token'] = bin2hex(random_bytes(32));
$_SESSION['usuario'] = [
    'id' => $u['id'],
    'nome' => $u['nome'],
    'login' => $u['login'],
    'perfil' => $u['perfil'],
    'setor' => $u['setor'],
];

echo json_encode(['sucesso' => true, 'usuario' => $_SESSION['usuario'], 'csrf_token' => $_SESSION['csrf_token']]);
