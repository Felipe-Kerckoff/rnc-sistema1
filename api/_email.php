<?php
require_once __DIR__ . '/../config_email.php';

function graphRequisicao(string $url, string $metodo, array $headers, ?string $body = null): array {
    if (!function_exists('curl_init')) {
        throw new RuntimeException('A extensão cURL do PHP precisa estar habilitada no XAMPP.');
    }
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST => $metodo,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_CONNECTTIMEOUT => 15,
        CURLOPT_TIMEOUT => 30,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
    ]);
    if ($body !== null) curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
    $resposta = curl_exec($curl);
    $erroCurl = curl_error($curl);
    $status = (int)curl_getinfo($curl, CURLINFO_HTTP_CODE);
    curl_close($curl);
    if ($resposta === false) throw new RuntimeException('Falha de conexão com Microsoft Graph: ' . $erroCurl);
    $dados = json_decode($resposta, true);
    if ($status < 200 || $status >= 300) {
        $codigo = $dados['error']['code'] ?? ('HTTP ' . $status);
        $mensagem = $dados['error']['message'] ?? 'A Microsoft Graph recusou a solicitação.';
        throw new RuntimeException($codigo . ': ' . $mensagem);
    }
    return ['status' => $status, 'dados' => is_array($dados) ? $dados : []];
}

function obterTokenGraph(): string {
    foreach ([GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET] as $valor) {
        if (trim((string)$valor) === '') throw new RuntimeException('Configure o segredo OAuth novo em config_email.php.');
    }
    $url = 'https://login.microsoftonline.com/' . rawurlencode(GRAPH_TENANT_ID) . '/oauth2/v2.0/token';
    $form = http_build_query([
        'client_id' => GRAPH_CLIENT_ID,
        'client_secret' => GRAPH_CLIENT_SECRET,
        'scope' => GRAPH_SCOPE,
        'grant_type' => 'client_credentials',
    ], '', '&', PHP_QUERY_RFC3986);
    $resposta = graphRequisicao($url, 'POST', ['Content-Type: application/x-www-form-urlencoded'], $form);
    $token = $resposta['dados']['access_token'] ?? '';
    if ($token === '') throw new RuntimeException('A Microsoft não retornou um token OAuth válido.');
    return $token;
}

function enviarEmailGraph(string $token, string $destinatario, string $assunto, string $corpo): void {
    if (!filter_var($destinatario, FILTER_VALIDATE_EMAIL) || !filter_var(GRAPH_FROM_EMAIL, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('Endereço de e-mail inválido.');
    }
    $url = 'https://graph.microsoft.com/v1.0/users/' . rawurlencode(GRAPH_FROM_EMAIL) . '/sendMail';
    $mensagem = [
        'message' => [
            'subject' => $assunto,
            'body' => ['contentType' => 'Text', 'content' => $corpo],
            'toRecipients' => [['emailAddress' => ['address' => $destinatario]]],
        ],
        'saveToSentItems' => false,
    ];
    graphRequisicao($url, 'POST', [
        'Authorization: Bearer ' . $token,
        'Content-Type: application/json',
        'Accept: application/json',
    ], json_encode($mensagem, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

function notificarEmails(array $destinatarios, string $assunto, string $corpo): array {
    $destinatarios = array_values(array_unique(array_filter(array_map('trim', $destinatarios), function ($email) {
        return filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
    })));
    if (!$destinatarios) return ['total' => 0, 'enviados' => 0, 'aviso' => 'Nenhum destinatário de e-mail configurado.'];

    try {
        $token = obterTokenGraph();
    } catch (Throwable $e) {
        error_log('[RNC Microsoft Graph token] ' . $e->getMessage());
        return ['total' => count($destinatarios), 'enviados' => 0, 'aviso' => 'E-mail não enviado. Confira as credenciais OAuth e as permissões do Microsoft Graph.'];
    }

    $enviados = 0;
    foreach ($destinatarios as $email) {
        try {
            enviarEmailGraph($token, $email, $assunto, $corpo);
            $enviados++;
        } catch (Throwable $e) {
            error_log('[RNC Microsoft Graph envio] ' . $email . ': ' . $e->getMessage());
        }
    }
    $aviso = $enviados === count($destinatarios) ? '' : ($enviados ? 'Alguns e-mails não puderam ser enviados pelo Microsoft Graph.' : 'E-mail não enviado. Confira as permissões da caixa compartilhada e o acesso ao Microsoft Graph.');
    return ['total' => count($destinatarios), 'enviados' => $enviados, 'aviso' => $aviso];
}

function emailsQualidade(PDO $pdo): array {
    $stmt = $pdo->query("SELECT email FROM usuarios WHERE perfil = 'admin' AND ativo = 1 AND email IS NOT NULL AND email <> ''");
    return array_values(array_filter(array_map('trim', $stmt->fetchAll(PDO::FETCH_COLUMN)), function ($email) {
        return filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
    }));
}
