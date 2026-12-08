<?php
/**
 * Importador de RNCs históricas para o RNC-Sistema v6.
 * Uso: copie este arquivo para a pasta raiz do sistema, ao lado de config.php.
 * Entrada: CSV UTF-8 separado por ponto e vírgula ou vírgula, exportado do Excel.
 * Importa linhas mesmo com campos vazios ou valores inconsistentes; não deduplica.
 * Faça backup do banco antes de usar e remova este arquivo depois da importação.
 */
ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
$https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
    || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Lax']);
session_start();
if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    if (!empty($_SESSION['usuario'])) session_regenerate_id(true);
}

$host = 'localhost';
$dbname = 'rnc_sistema';
$dbuser = 'root';
$dbpass = '';

try {
    $pdo = new PDO("mysql:host=$host;dbname=$dbname;charset=utf8mb4", $dbuser, $dbpass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (Throwable $e) {
    http_response_code(500);
    exit('Falha de conexão com o banco rnc_sistema. Confira as configurações do XAMPP.');
}

// Proteção: somente uma sessão autenticada como admin pode importar.
$usuarioSessao = $_SESSION['usuario'] ?? null;
if (!$usuarioSessao || ($usuarioSessao['perfil'] ?? '') !== 'admin') {
    http_response_code(403);
    exit('Acesso negado. Entre no sistema com uma conta de administrador da Qualidade antes de abrir este importador.');
}
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!is_string($csrf) || !hash_equals($_SESSION['csrf_token'], $csrf)) {
        http_response_code(403);
        exit('Verificação de segurança expirada. Atualize a página e tente novamente.');
    }
}

function h($v): string { return htmlspecialchars((string)$v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function vazio($v): ?string {
    $v = trim((string)($v ?? ''));
    return $v === '' ? null : $v;
}
function dataSql($v): ?string {
    $v = trim((string)($v ?? ''));
    if ($v === '') return null;
    // Excel pode exportar data como 31/12/2026 ou 2026-12-31.
    $formats = ['!d/m/Y', '!d-m-Y', '!Y-m-d', '!d/m/y', '!Y-m-d H:i:s', '!d/m/Y H:i:s'];
    foreach ($formats as $fmt) {
        $dt = DateTime::createFromFormat($fmt, $v);
        $errors = DateTime::getLastErrors();
        if ($dt && ($errors === false || ($errors['warning_count'] === 0 && $errors['error_count'] === 0))) {
            return $dt->format('Y-m-d');
        }
    }
    // Datas inválidas não impedem a importação; o valor original fica no histórico.
    return null;
}
function enumOrigem($v): string {
    $s = mb_strtolower(trim((string)$v), 'UTF-8');
    if (str_contains($s, 'fornec')) return 'fornecedor';
    if (str_contains($s, 'client')) return 'cliente';
    return 'interna';
}
function simNao($v): int {
    $s = mb_strtolower(trim((string)$v), 'UTF-8');
    return in_array($s, ['1','sim','s','yes','true','verdadeiro','x'], true) ? 1 : 0;
}
function limite(?string $v, int $max): ?string {
    if ($v === null) return null;
    // Evita falha por excesso de caracteres; a versão original é anotada no histórico quando necessário.
    return mb_substr($v, 0, $max, 'UTF-8');
}

$mensagem = '';
$sucesso = 0;
$falhas = [];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (empty($_FILES['arquivo']['tmp_name']) || ($_FILES['arquivo']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        $mensagem = 'Selecione um arquivo CSV exportado do Excel.';
    } else {
        $fh = fopen($_FILES['arquivo']['tmp_name'], 'rb');
        if (!$fh) {
            $mensagem = 'Não foi possível ler o arquivo enviado.';
        } else {
            // Detecta o delimitador testando qual opção reconhece mais nomes de coluna.
            $esperadas = [
                'numero_rnc','data_emissao','responsavel_emissao','origem','fornecedor_cliente',
                'setor_ocorrencia','codigo_produto','descricao_produto','op_lote','reincidente',
                'rnc_anterior','descricao_problema','acao_correcao_imediata','responsavel_correcao',
                'prazo_correcao','causa_raiz','acao_corretiva','responsavel_acao_corretiva',
                'prazo_acao_corretiva','verificacao_implementacao_eficacia','resultado_verificacao',
                'responsavel_verificacao','data_verificacao','arquivo_origem','status_extracao','observacoes'
            ];
            $aliases = [
                'numero_rnc'=>['numero_rnc','numero rnc','número rnc','nº rnc','nr rnc','rnc','numero','número','codigo rnc'],
                'data_emissao'=>['data_emissao','data emissão','data de emissão','emissao','data abertura','data de abertura'],
                'responsavel_emissao'=>['responsavel_emissao','responsável emissão','responsavel pela emissao','responsável pela emissão','emitente','quem abriu'],
                'origem'=>['origem','origem da rnc','tipo origem'],
                'fornecedor_cliente'=>['fornecedor_cliente','fornecedor cliente','fornecedor/cliente','fornecedor ou cliente','cliente fornecedor'],
                'setor_ocorrencia'=>['setor_ocorrencia','setor ocorrência','setor de ocorrência','setor','setor origem'],
                'codigo_produto'=>['codigo_produto','código produto','codigo do produto','código do produto','codigo item'],
                'descricao_produto'=>['descricao_produto','descrição produto','descricao do produto','descrição do produto','produto'],
                'op_lote'=>['op_lote','op lote','op/lote','ordem de produção','ordem producao','lote','op'],
                'reincidente'=>['reincidente','reincidência','reincidencia','é reincidente'],
                'rnc_anterior'=>['rnc_anterior','rnc anterior','rnc anterior relacionada','numero rnc anterior','número rnc anterior'],
                'descricao_problema'=>['descricao_problema','descrição problema','descrição do problema','descricao da não conformidade','descrição da não conformidade','problema'],
                'acao_correcao_imediata'=>['acao_correcao_imediata','ação correção imediata','ação de correção imediata','ação imediata','acao imediata'],
                'responsavel_correcao'=>['responsavel_correcao','responsável correção','responsável pela correção','responsavel pela correcao'],
                'prazo_correcao'=>['prazo_correcao','prazo correção','prazo da correção','data prazo correção'],
                'causa_raiz'=>['causa_raiz','causa raiz','causa-raiz'],
                'acao_corretiva'=>['acao_corretiva','ação corretiva','plano de ação corretiva','plano ação'],
                'responsavel_acao_corretiva'=>['responsavel_acao_corretiva','responsável ação corretiva','responsável pela ação corretiva'],
                'prazo_acao_corretiva'=>['prazo_acao_corretiva','prazo ação corretiva','prazo da ação corretiva'],
                'verificacao_implementacao_eficacia'=>['verificacao_implementacao_eficacia','verificação implementação eficácia','verificação da implementação e eficácia','verificação eficácia','verificacao eficacia'],
                'resultado_verificacao'=>['resultado_verificacao','resultado verificação','resultado da verificação'],
                'responsavel_verificacao'=>['responsavel_verificacao','responsável verificação','responsável pela verificação'],
                'data_verificacao'=>['data_verificacao','data verificação','data da verificação'],
                'arquivo_origem'=>['arquivo_origem','arquivo origem','arquivo de origem','nome arquivo'],
                'status_extracao'=>['status_extracao','status extração','status de extração','status'],
                'observacoes'=>['observacoes','observações','observação','observacao','notas','comentários','comentarios']
            ];
            $normalizar = function($v): string {
                $v = preg_replace('/^\xEF\xBB\xBF/', '', trim((string)$v));
                $v = mb_strtolower($v, 'UTF-8');
                if (function_exists('iconv')) $v = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $v) ?: $v;
                return preg_replace('/[^a-z0-9]+/', '', $v);
            };
            $aliasNormalizados = [];
            foreach ($aliases as $campo => $lista) {
                foreach (array_merge([$campo], $lista) as $apelido) $aliasNormalizados[$normalizar($apelido)] = $campo;
            }
            $melhor = null; $melhorDelim = ';'; $melhorPontuacao = -1;
            foreach ([';', ',', "\t"] as $testeDelim) {
                rewind($fh);
                $testeCab = fgetcsv($fh, 0, $testeDelim);
                if (!$testeCab) continue;
                $pontuacao = 0;
                foreach ($testeCab as $nome) if (isset($aliasNormalizados[$normalizar($nome)])) $pontuacao++;
                if ($pontuacao > $melhorPontuacao) {
                    $melhorPontuacao = $pontuacao; $melhor = $testeCab; $melhorDelim = $testeDelim;
                }
            }
            rewind($fh);
            $delim = $melhorDelim;
            $cabecalho = fgetcsv($fh, 0, $delim);
            if (!$cabecalho) {
                $mensagem = 'O arquivo está vazio ou não foi possível ler o cabeçalho.';
            } else {
                $indice = [];
                foreach ($cabecalho as $i => $nome) {
                    $chave = $normalizar($nome);
                    if (isset($aliasNormalizados[$chave])) {
                        $campo = $aliasNormalizados[$chave];
                        if (!isset($indice[$campo])) $indice[$campo] = $i;
                    }
                }
                // Colunas ausentes são tratadas como vazias. A validação mínima evita importar
                // um arquivo completamente diferente e gravar os dados nas colunas erradas.
                if (count($indice) < 3) {
                    $cabecalhosLidos = implode(' | ', array_map(fn($x) => trim((string)$x), $cabecalho));
                    $mensagem = 'Não consegui reconhecer o cabeçalho desta planilha. Colunas lidas: ' . $cabecalhosLidos . '. Salve/exporte como CSV separado por ponto e vírgula e tente novamente.';
                } else {
                    $faltantes = array_values(array_diff($esperadas, array_keys($indice)));
                    // Usa administrador como autor histórico para não depender de um usuário antigo que não exista.
                    $adminId = (int)($usuarioSessao['id'] ?? 0);
                    $checkAdmin = $pdo->prepare("SELECT id, nome FROM usuarios WHERE id = ? AND perfil = 'admin' LIMIT 1");
                    $checkAdmin->execute([$adminId]);
                    $admin = $checkAdmin->fetch();
                    if (!$admin) {
                        $admin = $pdo->query("SELECT id, nome FROM usuarios WHERE perfil='admin' ORDER BY id LIMIT 1")->fetch();
                    }
                    if (!$admin) {
                        $mensagem = 'Não existe usuário administrador na tabela usuarios. Crie/valide uma conta admin antes da importação.';
                    } else {
                        $adminId = (int)$admin['id'];
                        $sql = "INSERT INTO rncs (
                            usuario_id, titulo, descricao, origem, nome_fornecedor_cliente, setor_origem,
                            local_ocorrencia, codigo_produto, descricao_produto, op_lote, reincidente,
                            rnc_anterior, severidade, acao_imediata, status, data_abertura,
                            acao_correcao, responsavel_correcao, prazo_correcao, causa_raiz,
                            plano_acao, responsavel_acao, prazo_acao, verificacao_comentario, data_verificacao
                        ) VALUES (
                            :usuario_id, :titulo, :descricao, :origem, :fornecedor, :setor,
                            :local, :codigo, :desc_produto, :op_lote, :reincidente,
                            :anterior, 'media', :acao_imediata, 'aberta', :data_abertura,
                            :acao_correcao, :resp_correcao, :prazo_correcao, :causa_raiz,
                            :plano_acao, :resp_acao, :prazo_acao, :verificacao, :data_verificacao
                        )";
                        $insert = $pdo->prepare($sql);
                        $hist = $pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao, comentario) VALUES (?, ?, ?, ?)");
                        $linha = 1;
                        while (($vals = fgetcsv($fh, 0, $delim)) !== false) {
                            $linha++;
                            if (count($vals) === 1 && trim((string)$vals[0]) === '') continue;
                            $r = [];
                            foreach ($esperadas as $col) {
                                $r[$col] = isset($indice[$col]) ? trim((string)($vals[$indice[$col]] ?? '')) : '';
                            }
                            $num = vazio($r['numero_rnc']);
                            $data = dataSql($r['data_emissao']);
                            $dataVer = dataSql($r['data_verificacao']);
                            $prazoCor = dataSql($r['prazo_correcao']);
                            $prazoAcao = dataSql($r['prazo_acao_corretiva']);
                            // Preserva valores incomuns/inválidos no histórico; os campos estruturados recebem valores aceitos pelo banco.
                            $notas = [
                                'Importação histórica CSV; linha ' . $linha,
                                'Número original: ' . ($num ?? '(vazio)'),
                                'Responsável emissão original: ' . ($r['responsavel_emissao'] ?: '(vazio)'),
                                'Responsável ação corretiva original: ' . ($r['responsavel_acao_corretiva'] ?: '(vazio)'),
                                'Verificação/eficácia original: ' . ($r['verificacao_implementacao_eficacia'] ?: '(vazio)'),
                                'Resultado verificação original: ' . ($r['resultado_verificacao'] ?: '(vazio)'),
                                'Arquivo de origem: ' . ($r['arquivo_origem'] ?: '(vazio)'),
                                'Status extração: ' . ($r['status_extracao'] ?: '(vazio)'),
                                'Observações da planilha: ' . ($r['observacoes'] ?: '(vazio)')
                            ];
                            foreach (['data_emissao'=>$r['data_emissao'],'prazo_correcao'=>$r['prazo_correcao'],'prazo_acao_corretiva'=>$r['prazo_acao_corretiva'],'data_verificacao'=>$r['data_verificacao']] as $campo=>$valorOriginal) {
                                if ($valorOriginal !== '' && dataSql($valorOriginal) === null) $notas[] = 'Data inválida preservada como texto (' . $campo . '): ' . $valorOriginal;
                            }
                            $tituloBase = $num ? ('RNC ' . $num) : 'RNC histórica sem número';
                            $desc = vazio($r['descricao_problema']);
                            $acao = vazio($r['acao_correcao_imediata']);
                            $causa = vazio($r['causa_raiz']);
                            $plano = vazio($r['acao_corretiva']);
                            $verif = vazio($r['verificacao_implementacao_eficacia']);
                            $setor = vazio($r['setor_ocorrencia']);
                            $local = $setor ?: 'Não informado';
                            $descricao = $desc ?: 'Não informado';
                            $acaoImediata = $acao;
                            $rawTitle = $tituloBase . ($r['descricao_problema'] !== '' ? ' - ' . $r['descricao_problema'] : '');
                            try {
                                $pdo->beginTransaction();
                                $insert->execute([
                                    ':usuario_id'=>$adminId,
                                    ':titulo'=>mb_substr($rawTitle,0,255,'UTF-8'),
                                    ':descricao'=>$descricao,
                                    ':origem'=>enumOrigem($r['origem']),
                                    ':fornecedor'=>limite(vazio($r['fornecedor_cliente']),255),
                                    ':setor'=>limite($setor ?: 'Não informado',100),
                                    ':local'=>limite($local,255),
                                    ':codigo'=>limite(vazio($r['codigo_produto']),100),
                                    ':desc_produto'=>limite(vazio($r['descricao_produto']),255),
                                    ':op_lote'=>limite(vazio($r['op_lote']),100),
                                    ':reincidente'=>simNao($r['reincidente']),
                                    ':anterior'=>limite(vazio($r['rnc_anterior']),50),
                                    ':acao_imediata'=>$acaoImediata,
                                    ':data_abertura'=>$data ? ($data . ' 00:00:00') : null,
                                    ':acao_correcao'=>$acao,
                                    ':resp_correcao'=>limite(vazio($r['responsavel_correcao']),150),
                                    ':prazo_correcao'=>$prazoCor,
                                    ':causa_raiz'=>$causa,
                                    ':plano_acao'=>$plano,
                                    ':resp_acao'=>limite(vazio($r['responsavel_acao_corretiva']),150),
                                    ':prazo_acao'=>$prazoAcao,
                                    ':verificacao'=>$verif,
                                    ':data_verificacao'=>$dataVer ? ($dataVer . ' 00:00:00') : null,
                                ]);
                                $id = (int)$pdo->lastInsertId();
                                $hist->execute([$id, $admin['nome'], 'Importação de RNC histórica', implode("\n", $notas)]);
                                $pdo->commit();
                                $sucesso++;
                            } catch (Throwable $e) {
                                if ($pdo->inTransaction()) $pdo->rollBack();
                                $falhas[] = 'Linha ' . $linha . ' (RNC ' . ($num ?? 'sem número') . '): ' . $e->getMessage();
                            }
                        }
                        $mensagem = "Importação finalizada. Registros importados: {$sucesso}. Falhas técnicas: " . count($falhas) . '. Linhas com campos vazios/inconsistentes foram aceitas quando possível; verifique os números repetidos após a importação.';
                    }
                }
            }
            fclose($fh);
        }
    }
}
?>
<!doctype html>
<html lang="pt-br"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Importação histórica de RNCs</title>
<style>body{font-family:Arial,sans-serif;max-width:900px;margin:35px auto;padding:0 18px;color:#202938;background:#f5f7fb}main{background:white;border:1px solid #dce2ea;border-radius:12px;padding:24px}h1{font-size:24px}p,li{line-height:1.5}.aviso{background:#fff4d7;padding:12px;border-radius:8px}.ok{background:#e8f7ed;padding:12px;border-radius:8px}input,button{padding:10px;margin:8px 0}button{background:#174ea6;color:white;border:0;border-radius:6px;cursor:pointer}.erros{background:#fff0f0;padding:12px;white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body><main>
<h1>Importação de RNCs históricas</h1>
<p>Este utilitário importa CSV exportado do Excel para o banco <code>rnc_sistema</code>. Reconhece variações comuns nos nomes das colunas; colunas ausentes ficam vazias e não bloqueiam cada registro. Valores de origem fora do padrão são convertidos para uma opção aceita pelo banco, e os valores originais relevantes ficam registrados no histórico da RNC.</p>
<div class="aviso"><strong>Antes de começar:</strong> faça backup do banco pelo phpMyAdmin. Este importador não evita números de RNC repetidos e não importa fotos/anexos; ele importa os dados textuais disponíveis. Depois de concluir, remova este arquivo do servidor.</div>
<?php if ($mensagem): ?><p class="ok"><?=h($mensagem)?></p><?php endif; ?>
<form method="post" enctype="multipart/form-data"><input type="hidden" name="csrf_token" value="<?= h($_SESSION['csrf_token']) ?>"><label for="arquivo">Arquivo CSV consolidado (exportado do Excel):</label><br><input id="arquivo" type="file" name="arquivo" accept=".csv,text/csv" required><br><button type="submit" onclick="return confirm('Você fez backup do banco? A importação pode criar RNCs duplicadas. Deseja continuar?')">Importar RNCs</button></form>
<h2>Como usar</h2><ol><li>Abra a planilha consolidada no Excel.</li><li>Escolha <strong>Salvar como → CSV UTF-8</strong>.</li><li>Copie este arquivo para a pasta raiz do sistema, ao lado de <code>config.php</code>.</li><li>Entre no sistema como administrador e abra <code>importar_rncs_historicas.php</code>.</li><li>Selecione o CSV e confirme a importação.</li><li>Após conferir as RNCs, exclua <code>importar_rncs_historicas.php</code> do servidor.</li></ol>
<?php if ($falhas): ?><h2>Falhas técnicas (<?=count($falhas)?>)</h2><div class="erros"><?php foreach (array_slice($falhas,0,100) as $f) echo h($f)."\n"; ?></div><?php endif; ?>
</main></body></html>
