<?php
require '../config.php';
$u = usuarioLogado();
echo json_encode(['logado' => (bool) $u, 'usuario' => $u, 'csrf_token' => $_SESSION['csrf_token']]);
