<?php
// Executa a atualização automática de prazos por POST autenticado e protegido contra CSRF.
require '../config.php';
exigirLogin();
bloquearRncsVencidas($pdo);
echo json_encode(['sucesso' => true]);
