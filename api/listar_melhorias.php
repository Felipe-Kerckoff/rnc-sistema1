<?php
// Admin vê todas; usuários veem as próprias sugestões e as destinadas ao seu setor.
require '../config.php';
$u = exigirLogin();
$admin = $u['perfil'] === 'admin';

$busca   = trim($_GET['busca'] ?? '');
$status  = trim($_GET['status'] ?? '');
$setor   = trim($_GET['setor'] ?? '');
$maquina = trim($_GET['maquina'] ?? '');
$pagina  = max(1, (int)($_GET['pagina'] ?? 1));
$porPagina = 20;

$base = [];      // restrição de perfil (vale também para os contadores)
$baseP = [];
if (!$admin) {
    $base[] = '(m.usuario_id = ? OR m.setor = ?)';
    $baseP[] = $u['id'];
    $baseP[] = $u['setor'];
}

$where = $base; $params = $baseP;
if ($busca !== '')   { $where[] = '(m.titulo LIKE ? OR m.maquina LIKE ? OR m.proposta LIKE ?)'; array_push($params, "%$busca%", "%$busca%", "%$busca%"); }
if ($status !== '')  { $where[] = 'm.status = ?';  $params[] = $status; }
if ($setor !== '')   { $where[] = 'm.setor = ?';   $params[] = $setor; }
if ($maquina !== '') { $where[] = 'm.maquina = ?'; $params[] = $maquina; }
$whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';

$st = $pdo->prepare("SELECT COUNT(*) FROM melhorias m $whereSql");
$st->execute($params);
$total = (int)$st->fetchColumn();

$offset = ($pagina - 1) * $porPagina;
$st = $pdo->prepare(
    "SELECT m.*, ua.nome AS autor_nome,
            CONCAT('M-', YEAR(m.data_abertura), '-', LPAD(m.id, 3, '0')) AS numero
     FROM melhorias m JOIN usuarios ua ON ua.id = m.usuario_id
     $whereSql ORDER BY m.data_abertura DESC LIMIT $porPagina OFFSET $offset"
);
$st->execute($params);
$lista = $st->fetchAll(PDO::FETCH_ASSOC);

$anexosPorMelhoria = $devolutivasPorMelhoria = $historicoPorMelhoria = [];
foreach ($lista as &$m) {
    $m['anexos'] = [];
    $m['devolutivas'] = [];
    $m['historico'] = [];
}
unset($m);
$ids = array_map('intval', array_column($lista, 'id'));
if ($ids) {
    $in = implode(',', array_fill(0, count($ids), '?'));
    $stAnexos = $pdo->prepare("SELECT id, melhoria_id, tipo, nome_original FROM melhoria_anexos WHERE melhoria_id IN ($in) ORDER BY id");
    $stAnexos->execute($ids);
    foreach ($stAnexos->fetchAll(PDO::FETCH_ASSOC) as $a) {
        $a['caminho_arquivo'] = 'api/anexo.php?origem=melhoria&id=' . (int)$a['id'];
        $anexosPorMelhoria[$a['melhoria_id']][] = $a;
    }
    $stDev = $pdo->prepare("SELECT melhoria_id, autor_nome, mensagem, data FROM melhoria_devolutivas WHERE melhoria_id IN ($in) ORDER BY data ASC, id ASC");
    $stDev->execute($ids);
    foreach ($stDev->fetchAll(PDO::FETCH_ASSOC) as $d) $devolutivasPorMelhoria[$d['melhoria_id']][] = $d;
    $stHist = $pdo->prepare("SELECT melhoria_id, autor, acao, comentario, data FROM melhoria_historico WHERE melhoria_id IN ($in) ORDER BY data ASC, id ASC");
    $stHist->execute($ids);
    foreach ($stHist->fetchAll(PDO::FETCH_ASSOC) as $h) $historicoPorMelhoria[$h['melhoria_id']][] = $h;
}
foreach ($lista as &$m) {
    $m['anexos'] = $anexosPorMelhoria[$m['id']] ?? [];
    $m['devolutivas'] = $devolutivasPorMelhoria[$m['id']] ?? [];
    $m['historico'] = $historicoPorMelhoria[$m['id']] ?? [];
}
unset($m);

// Contadores por status (respeitam só a restrição de perfil, não os filtros da tela)
$wc = $base ? 'WHERE ' . implode(' AND ', $base) : '';
$st = $pdo->prepare("SELECT m.status, COUNT(*) FROM melhorias m $wc GROUP BY m.status");
$st->execute($baseP);
$porStatus = $st->fetchAll(PDO::FETCH_KEY_PAIR);

// Máquinas já citadas (para sugerir no formulário e no filtro)
$st = $pdo->prepare("SELECT DISTINCT m.maquina FROM melhorias m $wc ORDER BY m.maquina");
$st->execute($baseP);
$maquinas = $st->fetchAll(PDO::FETCH_COLUMN);
if ($admin === false) {
    // usuário comum também recebe as máquinas já citadas por todos, só os nomes (sem expor conteúdo)
    $maquinas = $pdo->query("SELECT DISTINCT maquina FROM melhorias ORDER BY maquina")->fetchAll(PDO::FETCH_COLUMN);
}

echo json_encode([
    'melhorias' => $lista, 'total' => $total, 'pagina' => $pagina,
    'total_paginas' => max(1, (int)ceil($total / $porPagina)),
    'por_status' => $porStatus, 'maquinas' => $maquinas,
]);
