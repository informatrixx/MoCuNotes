<?php
declare(strict_types=1);

namespace MoCuNotes;

final class Storage
{
    private string $root;
    private bool $remote;

    public function __construct()
    {
        $driver = env('MOCU_STORAGE_DRIVER', 'local');
        $this->remote = $driver === 's3';
        if ($driver === 'local') {
            $this->root = dirname(env('MOCU_DB', dirname(__DIR__) . '/var/notes.sqlite')) . '/objects/';
            return;
        }
        $endpoint = rtrim(env('MOCU_S3_ENDPOINT'), '/');
        $bucket = env('MOCU_S3_BUCKET');
        $prefix = trim(env('MOCU_S3_PREFIX', 'mocunotes'), '/');
        if (!$this->remote || !preg_match('~^https://[a-z0-9.-]+(:[0-9]+)?$~iD', $endpoint)
            || !preg_match('/^[a-z0-9][a-z0-9.-]+$/D', $bucket)
            || !preg_match('~^[a-zA-Z0-9_/-]+$~D', $prefix)
            || !preg_match('/^[a-z0-9-]+$/D', env('MOCU_S3_REGION'))
            || !env('MOCU_S3_ACCESS_KEY') || !env('MOCU_S3_SECRET_KEY') || !defined('CURLOPT_AWS_SIGV4')) {
            throw new Problem(503, 'Speicherkonfiguration ungültig');
        }
        $this->root = "$endpoint/$bucket/$prefix/";
    }

    public function put(string $key, string $file): void
    {
        $this->transfer('PUT', $key, $file);
    }

    public function delete(string $key): void
    {
        $this->transfer('DELETE', $key);
    }

    public function get(string $key, ?string $digest = null)
    {
        $stream = tmpfile();
        $this->transfer('GET', $key, null, $stream);
        rewind($stream);
        if ($digest !== null) {
            $hash = hash_init('sha256');
            hash_update_stream($hash, $stream);
            if (!hash_equals($digest, hash_final($hash))) {
                throw new Problem(502, 'Dateiprüfung fehlgeschlagen');
            }
            rewind($stream);
        }
        return $stream;
    }

    private function transfer(string $method, string $key, ?string $file = null, $output = null): void
    {
        if (!preg_match('~^[a-zA-Z0-9_./-]+$~D', $key) || str_contains($key, '..')) {
            throw new Problem(400, 'Ungültiger Speicherpfad');
        }
        $path = $this->root . $key;
        $error = new Problem(503, 'Dateispeicher nicht verfügbar');
        if (!$this->remote) {
            if ($method === 'PUT') {
                $dir = dirname($path);
                if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) throw $error;
                if (!copy($file, $path)) throw $error;
            } elseif ($method === 'DELETE') {
                if (file_exists($path) && !unlink($path)) throw $error;
            } else {
                $input = @fopen($path, 'rb');
                if (!$input || stream_copy_to_stream($input, $output) !== filesize($path)) throw $error;
            }
            return;
        }
        $curl = curl_init($path);
        $options = [
            CURLOPT_AWS_SIGV4 => 'aws:amz:' . env('MOCU_S3_REGION') . ':s3',
            CURLOPT_USERPWD => env('MOCU_S3_ACCESS_KEY') . ':' . env('MOCU_S3_SECRET_KEY'),
            CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_TIMEOUT => 180, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CUSTOMREQUEST => $method, CURLOPT_FILE => $output ?? tmpfile(),
        ];
        if ($file !== null) {
            $options += [CURLOPT_UPLOAD => true, CURLOPT_INFILE => fopen($file, 'rb'),
                CURLOPT_INFILESIZE => filesize($file),
                CURLOPT_HTTPHEADER => ['x-amz-content-sha256: ' . hash_file('sha256', $file)]];
        }
        if (!curl_setopt_array($curl, $options) || !curl_exec($curl)
            || !in_array(curl_getinfo($curl, CURLINFO_RESPONSE_CODE), [200, 201, 204], true)) throw $error;
    }
}
