<?php
declare(strict_types=1);

namespace MoCuNotes;

final class Auth
{
    public static function session(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        session_name(env('MOCU_INSECURE_LOCAL') === '1' ? 'mocunotes_local' : '__Host-mocunotes');
        session_set_cookie_params([
            'path' => '/', 'secure' => env('MOCU_INSECURE_LOCAL') !== '1',
            'httponly' => true, 'samesite' => 'Lax',
        ]);
        session_start();
    }

    public static function csrf(): string
    {
        self::session();
        return $_SESSION['csrf'] ??= id();
    }

    public static function verifyCsrf(): void
    {
        $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if ($sent === '' || !hash_equals(self::csrf(), $sent)) {
            throw new Problem(403, 'Ungültiges CSRF-Token');
        }
    }

    public static function actor(Db $db, bool $write): array
    {
        $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
        if ($header !== '') {
            if (!preg_match('/^Bearer (mcn_[a-f0-9]{64})$/D', $header, $match)) {
                throw new Problem(401, 'Ungültiger API-Zugang');
            }
            $user = $db->one(
                'SELECT users.*, tokens.id AS token_id, tokens.can_write
                 FROM tokens JOIN users ON users.id = tokens.user_id
                 WHERE digest = ? AND revoked = 0 AND expires_at > ? AND active = 1',
                [hash('sha256', $match[1]), now()],
            );
            if (!$user) {
                throw new Problem(401, 'Ungültiger API-Zugang');
            }
            if ($write && !$user['can_write']) {
                throw new Problem(403, 'Dieses Token hat Leserechte');
            }
            $user['channel'] = 'token';
            return $user;
        }
        self::session();
        $user = $db->one('SELECT * FROM users WHERE id = ?', [$_SESSION['user_id'] ?? '']);
        if (!$user || ($_SESSION['expires'] ?? 0) <= time()) {
            throw new Problem(401, 'Bitte anmelden');
        }
        if (!$user['active']) {
            throw new Problem(403, 'Dieser MoCuNotes-Zugang wartet auf Freischaltung oder ist gesperrt');
        }
        if ($write) {
            self::verifyCsrf();
        }
        $user['channel'] = 'web';
        return $user;
    }
}

final class Oidc
{
    private readonly string $issuer;
    private readonly string $origin;
    private readonly string $client;

    public function __construct()
    {
        $this->issuer = rtrim(env('MOCU_OIDC_ISSUER'), '/');
        $this->origin = rtrim(env('MOCU_BASE_URL'), '/');
        $this->client = env('MOCU_OIDC_CLIENT_ID');
        if (!$this->https($this->issuer) || !$this->https($this->origin) || $this->client === '' || env('MOCU_OIDC_CLIENT_SECRET') === '') {
            throw new Problem(503, 'Keycloak-Anmeldung ist noch nicht eingerichtet');
        }
    }

    private function https(string $url): bool
    {
        $parts = parse_url($url);
        return is_array($parts) && ($parts['scheme'] ?? '') === 'https' && isset($parts['host'])
            && !isset($parts['user']) && !isset($parts['pass']) && !isset($parts['query']) && !isset($parts['fragment']);
    }

    private function request(string $url, ?array $form = null): array
    {
        if (!$this->https($url) || !str_starts_with($url, $this->issuer . '/')) {
            throw new Problem(502, 'Unerwarteter Keycloak-Endpunkt');
        }
        $curl = curl_init($url);
        curl_setopt_array($curl, [
            CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_PROTOCOLS_STR => 'HTTPS', CURLOPT_FOLLOWLOCATION => false,
        ]);
        if ($form !== null) {
            curl_setopt($curl, CURLOPT_POSTFIELDS, http_build_query($form));
            curl_setopt($curl, CURLOPT_HTTPHEADER, ['Content-Type: application/x-www-form-urlencoded']);
        }
        $body = curl_exec($curl);
        if (!is_string($body) || curl_getinfo($curl, CURLINFO_RESPONSE_CODE) !== 200 || strlen($body) > 1024 * 1024) {
            throw new Problem(502, 'Keycloak-Anfrage fehlgeschlagen');
        }
        try {
            $data = decode($body);
        } catch (\JsonException) {
            throw new Problem(502, 'Ungültige Keycloak-Antwort');
        }
        if (!is_array($data)) {
            throw new Problem(502, 'Ungültige Keycloak-Antwort');
        }
        return $data;
    }

    private function metadata(): array
    {
        $data = $this->request($this->issuer . '/.well-known/openid-configuration');
        if (($data['issuer'] ?? '') !== $this->issuer || !in_array('S256', $data['code_challenge_methods_supported'] ?? [], true)) {
            throw new Problem(502, 'Keycloak-Issuer oder PKCE stimmt nicht');
        }
        foreach (['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as $name) {
            if (!is_string($data[$name] ?? null) || !$this->https($data[$name]) || !str_starts_with($data[$name], $this->issuer . '/')) {
                throw new Problem(502, 'Ungültige Keycloak-Metadaten');
            }
        }
        return $data;
    }

    private static function b64(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function unb64(string $bytes): string
    {
        $value = base64_decode(strtr($bytes, '-_', '+/'), true);
        if ($value === false) {
            throw new Problem(401, 'Ungültiges ID-Token');
        }
        return $value;
    }

    public function start(): string
    {
        Auth::session();
        $data = $this->metadata();
        $verifier = self::b64(random_bytes(32));
        $state = id();
        $nonce = id();
        $_SESSION['oidc'] = ['state' => $state, 'nonce' => $nonce, 'verifier' => $verifier, 'expires' => time() + 600];
        return $data['authorization_endpoint'] . '?' . http_build_query([
            'client_id' => $this->client, 'redirect_uri' => $this->origin . '/auth/callback',
            'response_type' => 'code', 'scope' => 'openid profile email',
            'state' => $state, 'nonce' => $nonce, 'code_challenge_method' => 'S256',
            'code_challenge' => self::b64(hash('sha256', $verifier, true)),
        ]);
    }

    private function claims(string $token, array $metadata, string $nonce): array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            throw new Problem(401, 'Ungültiges ID-Token');
        }
        try {
            $header = decode(self::unb64($parts[0]));
            $claims = decode(self::unb64($parts[1]));
        } catch (\JsonException) {
            throw new Problem(401, 'Ungültiges ID-Token');
        }
        if (($header['alg'] ?? '') !== 'RS256' || !is_string($header['kid'] ?? null) || isset($header['crit'])) {
            throw new Problem(401, 'Unerwarteter Signaturtyp');
        }
        $verified = false;
        foreach ($this->request($metadata['jwks_uri'])['keys'] ?? [] as $key) {
            if (($key['kid'] ?? null) !== $header['kid'] || ($key['use'] ?? 'sig') !== 'sig' || empty($key['x5c'][0])) {
                continue;
            }
            $pem = "-----BEGIN CERTIFICATE-----\n" . chunk_split($key['x5c'][0], 64, "\n") . "-----END CERTIFICATE-----\n";
            $publicKey = openssl_pkey_get_public($pem);
            $verified = $publicKey !== false && openssl_verify(
                $parts[0] . '.' . $parts[1], self::unb64($parts[2]), $publicKey, OPENSSL_ALGO_SHA256
            ) === 1;
            break;
        }
        $audience = (array)($claims['aud'] ?? []);
        if (!$verified || ($claims['iss'] ?? '') !== $this->issuer
            || !in_array($this->client, $audience, true)
            || ((count($audience) > 1 || isset($claims['azp'])) && ($claims['azp'] ?? '') !== $this->client)
            || !is_int($claims['exp'] ?? null) || $claims['exp'] <= time()
            || !is_int($claims['iat'] ?? null) || $claims['iat'] > time() + 60
            || ($claims['nonce'] ?? '') !== $nonce || !is_string($claims['sub'] ?? null) || $claims['sub'] === '') {
            throw new Problem(401, 'ID-Token konnte nicht bestätigt werden');
        }
        return $claims;
    }

    public function finish(Db $db, array $query): bool
    {
        Auth::session();
        $state = $_SESSION['oidc'] ?? [];
        unset($_SESSION['oidc']);
        if (isset($query['error']) || !is_string($query['code'] ?? null) || !is_string($query['state'] ?? null)
            || ($state['expires'] ?? 0) < time() || !hash_equals($state['state'] ?? '', $query['state'])
            || ($query['iss'] ?? '') !== $this->issuer) {
            throw new Problem(401, 'Keycloak-Anmeldung abgelaufen oder ungültig');
        }
        $metadata = $this->metadata();
        $tokens = $this->request($metadata['token_endpoint'], [
            'grant_type' => 'authorization_code', 'code' => $query['code'], 'code_verifier' => $state['verifier'],
            'redirect_uri' => $this->origin . '/auth/callback', 'client_id' => $this->client,
            'client_secret' => env('MOCU_OIDC_CLIENT_SECRET'),
        ]);
        $claims = $this->claims($tokens['id_token'] ?? '', $metadata, $state['nonce']);
        $user = $db->write(function () use ($db, $claims): array {
            $subject = str($claims['sub'], 255, 'Subject', true);
            $bootstrap = env('MOCU_BOOTSTRAP_ADMIN_SUB');
            $admin = (int)($bootstrap !== '' && hash_equals($bootstrap, $subject)
                && !$db->one('SELECT id FROM users WHERE admin = 1'));
            $db->exec(
                'INSERT INTO users (id,issuer,subject,name,email,active,admin) VALUES (?,?,?,?,?,?,?)
                 ON CONFLICT(issuer,subject) DO UPDATE SET name = excluded.name, email = excluded.email',
                [id(), $this->issuer, $subject, mb_substr((string)($claims['name'] ?? $subject), 0, 200),
                    ($claims['email_verified'] ?? false) === true ? mb_substr((string)($claims['email'] ?? ''), 0, 254) : '', $admin, $admin],
            );
            return $db->one('SELECT id,active FROM users WHERE issuer = ? AND subject = ?', [$this->issuer, $subject]);
        });
        session_regenerate_id(true);
        $_SESSION = ['user_id' => $user['id'], 'csrf' => id(), 'expires' => time() + 28800];
        return (bool)$user['active'];
    }
}
