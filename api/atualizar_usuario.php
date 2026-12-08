<?php
require '../config.php';
$admin = exigirAdmin();

$dados = json_decode(file_get_contents('php://input'), true) ?: [];
$id = (int)($dados['id'] ?? 0);
$nome = trim($dados['nome'] ?? '');
$login = trim($dados['login'] ?? '');
$email = strtolower(trim($dados['email'] ?? ''));
$setor = trim($dados['setor'] ?? '');
$perfil = $dados['perfil'] ?? '';
$senha = $dados['senha'] ?? '';

if (!$id || !$nome || !$login || !$setor || !in_array($perfil, ['admin', 'usuario'], true)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Preencha nome, login, setor e perfil.']));
}
if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Informe um e-mail válido.']));
}
if ($senha !== '' && strlen($senha) < 4) {
    http_response_code(400);
    die(json_encode(['erro' => 'A senha deve ter pelo menos 4 caracteres.']));
}
if ($id === (int)$admin['id'] && $perfil !== 'admin') {
    http_response_code(400);
    die(json_encode(['erro' => 'Não é possível remover o perfil de administrador da própria conta.']));
}

$existe = $pdo->prepare('SELECT id FROM usuarios WHERE id = ?');
$existe->execute([$id]);
if (!$existe->fetch()) {
    http_response_code(404);
    die(json_encode(['erro' => 'Usuário não encontrado.']));
}
$loginDuplicado = $pdo->prepare('SELECT id FROM usuarios WHERE login = ? AND id <> ?');
$loginDuplicado->execute([$login, $id]);
if ($loginDuplicado->fetch()) {
    http_response_code(409);
    die(json_encode(['erro' => 'Já existe outro usuário com esse login.']));
}

$temColunaEmail = true;
try {
    $pdo->query('SELECT email FROM usuarios LIMIT 0');
} catch (PDOException $e) {
    if (stripos($e->getMessage(), 'email') === false) throw $e;
    $temColunaEmail = false;
}
if (!$temColunaEmail && $email !== '') {
    http_response_code(409);
    die(json_encode(['erro' => 'Para salvar e-mail, execute primeiro a migração database_migracao_email_usuarios.sql.']));
}

if (!$temColunaEmail && $senha !== '') {
    $stmt = $pdo->prepare('UPDATE usuarios SET nome = ?, login = ?, setor = ?, perfil = ?, senha = ? WHERE id = ?');
    $stmt->execute([$nome, $login, $setor, $perfil, password_hash($senha, PASSWORD_BCRYPT), $id]);
} elseif (!$temColunaEmail) {
    $stmt = $pdo->prepare('UPDATE usuarios SET nome = ?, login = ?, setor = ?, perfil = ? WHERE id = ?');
    $stmt->execute([$nome, $login, $setor, $perfil, $id]);
} elseif ($senha !== '') {
    $stmt = $pdo->prepare('UPDATE usuarios SET nome = ?, login = ?, email = ?, setor = ?, perfil = ?, senha = ? WHERE id = ?');
    $stmt->execute([$nome, $login, $email ?: null, $setor, $perfil, password_hash($senha, PASSWORD_BCRYPT), $id]);
} else {
    $stmt = $pdo->prepare('UPDATE usuarios SET nome = ?, login = ?, email = ?, setor = ?, perfil = ? WHERE id = ?');
    $stmt->execute([$nome, $login, $email ?: null, $setor, $perfil, $id]);
}

echo json_encode(['sucesso' => true]);
