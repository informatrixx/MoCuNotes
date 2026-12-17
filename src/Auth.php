<?php
declare(strict_types=1);

namespace MoCuNotes;

final class Auth
{
    private const SESSION_LIFETIME = 30 * 24 * 60 * 60;

    public static function session(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        ini_set('session.gc_maxlifetime', (string) self::SESSION_LIFETIME);
        $path = basePath();
        $secure = env('MOCU_INSECURE_LOCAL') !== '1';
        $name = $path === '' ? '__Host-mocunotes' : '__Secure-mocunotes-' . substr(hash('sha256', $path), 0, 12);
        session_name($secure ? $name : 'mocunotes_local');
        session_set_cookie_params([
            'lifetime' => self::SESSION_LIFETIME,
            'path' => $path . '/', 'secure' => $secure,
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
        if (($_SESSION['auth_version'] ?? null) !== (int)$user['auth_version']) {
            throw new Problem(401, 'Bitte erneut anmelden');
        }
        if ($write) {
            self::verifyCsrf();
        }
        $user['channel'] = 'web';
        return $user;
    }

    public static function signIn(array $user): void
    {
        self::session();
        session_regenerate_id(true);
        $_SESSION = ['user_id' => $user['id'], 'csrf' => id(), 'expires' => time() + self::SESSION_LIFETIME,
            'auth_version' => (int)$user['auth_version']];
    }

    public static function signOut(): void
    {
        self::verifyCsrf();
        $_SESSION = [];
        $cookie = session_get_cookie_params();
        unset($cookie['lifetime'], $cookie['domain']);
        setcookie(session_name(), '', ['expires' => 1] + $cookie);
        session_destroy();
    }
}
