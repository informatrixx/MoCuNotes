<?php
declare(strict_types=1);

namespace MoCuNotes;

final class Accounts
{
    private const HASH_OPTIONS = ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1];
    // Valid Argon2id parameters and a dummy digest for unsuccessful lookups.
    private const DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$c3ViLW1vY3Vub3Rlcy1kdW1teQ$slquVkUQHqiMPV8qsJzvkB39Ai7CKQzt9lqBEIfjPGQ';

    public function __construct(private readonly Db $db)
    {
    }

    private static function username(mixed $value): string
    {
        $name = strtolower(trim(str($value, 64, 'Benutzername', true)));
        if (!preg_match('/^[a-z0-9][a-z0-9_.-]{2,63}$/D', $name)) {
            throw new Problem(422, 'Der Benutzername braucht 3 bis 64 Buchstaben (a–z), Ziffern, Punkte, Binde- oder Unterstriche');
        }
        return $name;
    }

    private function limit(string $action, string $address, ?string $username = null): int
    {
        return $this->db->write(function () use ($action, $address, $username): int {
            $time = time();
            $window = 900;
            $this->db->exec('DELETE FROM auth_attempts WHERE started_at <= ?', [$time - $window]);
            $ipWindow = $time;
            $limits = ['ip:' . $address => 40];
            if ($username !== null) {
                $limits['user:' . $username] = 8;
            }
            foreach ($limits as $scope => $limit) {
                $bucket = hash('sha256', $action . ':' . $scope);
                $row = $this->db->one('SELECT started_at, attempts FROM auth_attempts WHERE bucket = ?', [$bucket]);
                if ($row && $scope === 'ip:' . $address) {
                    $ipWindow = (int)$row['started_at'];
                }
                if ($row && (int)$row['attempts'] >= $limit) {
                    throw new Problem(429, 'Zu viele Versuche. Bitte warte einige Minuten.');
                }
                $this->db->exec(
                    'INSERT INTO auth_attempts VALUES (?,?,1) ON CONFLICT(bucket) DO UPDATE SET attempts = attempts + 1',
                    [$bucket, $time],
                );
            }
            return $ipWindow;
        });
    }

    public function login(array $input, string $address): void
    {
        $username = strtolower(trim(str($input['username'] ?? '', 64, 'Benutzername')));
        $password = str($input['password'] ?? '', 128, 'Passwort');
        $ipWindow = $this->limit('login', $address, $username);
        $user = $this->db->one('SELECT id,active,password_hash,auth_version FROM users WHERE username = ?', [$username]);
        $verified = password_verify($password, $user['password_hash'] ?? self::DUMMY_HASH);
        if (!$verified || !$user || !$user['active'] || $user['password_hash'] === null) {
            throw new Problem(401, 'Benutzername oder Passwort stimmt nicht');
        }
        $this->db->write(function () use ($username, $address, $ipWindow): void {
            $this->db->exec('DELETE FROM auth_attempts WHERE bucket = ?', [hash('sha256', 'login:user:' . $username)]);
            // Refund only this reservation, preserving other clients' failures and newer windows.
            $this->db->exec('UPDATE auth_attempts SET attempts = attempts - 1
                WHERE bucket = ? AND started_at = ? AND attempts > 0', [hash('sha256', 'login:ip:' . $address), $ipWindow]);
        });
        Auth::signIn($user);
    }

    public function create(array $input, ?Notes $admin = null): array
    {
        $admin?->web(true);
        $username = self::username($input['username'] ?? null);
        $name = trim(str($input['name'] ?? null, 120, 'Name', true));
        return $this->db->write(function () use ($username, $name, $admin): array {
            $admin?->active();
            if ($admin === null && $this->db->one('SELECT id FROM users WHERE admin = 1')) {
                throw new Problem(409, 'Es gibt bereits ein Administratorkonto');
            }
            if ($this->db->one('SELECT id FROM users WHERE username = ?', [$username])) {
                throw new Problem(409, 'Dieser Benutzername ist bereits vergeben');
            }
            $id = id();
            $this->db->exec(
                "INSERT INTO users (id,issuer,subject,name,email,active,admin,username) VALUES (?,'urn:mocunotes:local',?,?,'',1,?,?)",
                [$id, $id, $name, (int)($admin === null), $username],
            );
            $link = $this->issueLink($id);
            $admin?->audit('user.create', $id);
            return ['id' => $id, 'username' => $username] + $link;
        });
    }

    public function reset(string $id, ?string $newUsername = null, ?Notes $admin = null): array
    {
        $admin?->web(true);
        return $this->db->write(function () use ($id, $newUsername, $admin): array {
            $admin?->active();
            $user = $this->db->one('SELECT id,username,active FROM users WHERE id = ?', [$id]);
            if (!$user) {
                throw new Problem(404, 'Konto nicht gefunden');
            }
            if (!$user['active']) {
                throw new Problem(409, 'Konto zuerst freischalten');
            }
            if ($user['username'] === null) {
                $username = self::username($newUsername);
                if ($this->db->one('SELECT id FROM users WHERE username = ?', [$username])) {
                    throw new Problem(409, 'Dieser Benutzername ist bereits vergeben');
                }
                $this->db->exec('UPDATE users SET username = ? WHERE id = ?', [$username, $id]);
            }
            $link = $this->issueLink($id);
            $admin?->audit('user.password_link', $id);
            return $link;
        });
    }

    private function issueLink(string $id): array
    {
        $base = rtrim(env('MOCU_BASE_URL'), '/');
        $parts = parse_url($base);
        $scheme = $parts['scheme'] ?? '';
        $local = env('MOCU_INSECURE_LOCAL') === '1' && in_array($parts['host'] ?? '', ['localhost', '127.0.0.1'], true);
        if (($scheme !== 'https' && !($scheme === 'http' && $local)) || !isset($parts['host'])
            || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) {
            throw new Problem(503, 'MOCU_BASE_URL benötigt eine gültige HTTPS-Adresse');
        }
        basePath();
        $token = bin2hex(random_bytes(32));
        $expires = gmdate('Y-m-d\TH:i:s\Z', time() + 86400);
        $this->db->exec(
            'INSERT INTO password_links (user_id,digest,expires_at) VALUES (?,?,?)
             ON CONFLICT(user_id) DO UPDATE SET digest = excluded.digest, expires_at = excluded.expires_at',
            [$id, hash('sha256', $token), $expires],
        );
        return ['link' => $base . '/#passwort=' . $token, 'expires_at' => $expires];
    }

    public function setPassword(array $input, string $address): void
    {
        $this->limit('password', $address);
        $token = str($input['token'] ?? '', 64, 'Einmal-Link');
        $failure = new Problem(410, 'Der Einmal-Link ist ungültig oder abgelaufen');
        if (!preg_match('/^[a-f0-9]{64}$/D', $token)) {
            throw $failure;
        }
        $digest = hash('sha256', $token);
        if (!$this->db->one('SELECT user_id FROM password_links WHERE digest = ? AND expires_at > ?', [$digest, now()])) {
            throw $failure;
        }
        $password = str($input['password'] ?? '', 128, 'Passwort');
        if (mb_strlen($password) < 10) {
            throw new Problem(422, 'Das Passwort braucht mindestens 10 Zeichen');
        }
        $hash = password_hash($password, PASSWORD_ARGON2ID, self::HASH_OPTIONS);
        $this->db->write(function () use ($digest, $failure, $hash): void {
            $link = $this->db->one(
                'SELECT user_id FROM password_links JOIN users ON users.id = user_id
                 WHERE digest = ? AND expires_at > ? AND active = 1 AND username IS NOT NULL',
                [$digest, now()],
            );
            if (!$link) {
                throw $failure;
            }
            $id = $link['user_id'];
            $this->db->exec('UPDATE users SET password_hash = ?, auth_version = auth_version + 1 WHERE id = ?', [$hash, $id]);
            $this->db->exec('DELETE FROM password_links WHERE user_id = ?', [$id]);
            $this->db->exec("INSERT INTO audit (occurred_at,actor,channel,action,resource_id) VALUES (?,?,'web','user.password_set',?)",
                [now(), $id, $id]);
        });
    }
}
