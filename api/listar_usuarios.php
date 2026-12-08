<?php
require '../config.php';
exigirAdmin();

try {
    $stmt = $pdo->query("SELECT id, nome, login, email, perfil, setor, ativo, criado_em FROM usuarios ORDER BY nome");
    $usuarios = $stmt->fetchAll(PDO::FETCH_ASSOC);
} catch (PDOException $e) {
    // Mantém a lista visível em bancos ainda sem a migração da coluna email.
    if (stripos($e->getMessage(), 'email') === false) throw $e;
    $stmt = $pdo->query("SELECT id, nome, login, perfil, setor, ativo, criado_em FROM usuarios ORDER BY nome");
    $usuarios = $stmt->fetchAll(PDO::FETCH_ASSOC);
    foreach ($usuarios as &$usuario) $usuario['email'] = null;
    unset($usuario);
}
echo json_encode($usuarios);
