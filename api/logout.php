<?php
require '../config.php';
$_SESSION = [];
session_regenerate_id(true);
$_SESSION['csrf_token'] = bin2hex(random_bytes(32));
echo json_encode(['sucesso' => true, 'csrf_token' => $_SESSION['csrf_token']]);
