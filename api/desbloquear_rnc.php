<?php
require '../config.php';
$admin = exigirAdmin();
$dados = json_decode(file_get_contents('php://input'), true);
$id = $dados['id'] ?? null;
$novoPrazo = trim($dados['prazo_devolutiva'] ?? '');
$comentario = trim($dados['comentario'] ?? '');
if (!$id || !$novoPrazo) { http_response_code(400); die(json_encode(['erro'=>'Informe a RNC e um novo prazo de devolutiva.'])); }
if ($novoPrazo < date('Y-m-d')) { http_response_code(400); die(json_encode(['erro'=>'O novo prazo deve ser hoje ou uma data futura.'])); }
$stmt=$pdo->prepare("UPDATE rncs SET status='classificada', prazo_devolutiva=?, bloqueada_em=NULL WHERE id=? AND status='bloqueada'");
$stmt->execute([$novoPrazo,$id]);
if ($stmt->rowCount()===0) { http_response_code(400); die(json_encode(['erro'=>'A RNC não está bloqueada ou não foi encontrada.'])); }
$acao='RNC desbloqueada pela Qualidade — novo prazo de devolutiva: '.date('d/m/Y',strtotime($novoPrazo));
$pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao, comentario) VALUES (?, ?, ?, ?)")->execute([$id,$admin['nome'],$acao,$comentario?:null]);
echo json_encode(['sucesso'=>true]);
