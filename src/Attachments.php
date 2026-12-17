<?php
declare(strict_types=1);

namespace MoCuNotes;

final class Attachments
{
    public function __construct(private Notes $notes) {}

    public static function key(string $area, string $id, string $kind): string
    {
        return $kind === 'original' ? "areas/$area/attachments/$id" : "areas/$area/previews/$id-$kind.jpg";
    }

    private function actor(): string
    {
        return $this->notes->actor['token_id'] ?? $this->notes->actor['id'];
    }

    public function items(string $entry): array
    {
        return $this->notes->db->all("SELECT id,name,size,preview FROM attachments WHERE entry_id=? AND state='attached' ORDER BY created_at,id", [$entry]);
    }

    // Called inside the same transaction as the versioned entry write.
    public function sync(string $area, string $entry, string $type, array $input): void
    {
        if (!array_key_exists('attachment_ids', $input)) return;
        $ids = $input['attachment_ids'];
        if (!is_array($ids) || !array_is_list($ids) || count($ids) > 10 || ($ids && $type === 'birthday')) {
            throw new Problem(422, 'Maximal 10 Anhänge für Notizen, Aufgaben und Termine');
        }
        $old = array_column($this->items($entry), 'id');
        $db = $this->notes->db;
        $seen = [];
        foreach ($ids as $id) {
            if (!is_string($id) || isset($seen[$id])) throw new Problem(422, 'Ungültiger Anhang');
            $seen[$id] = true;
            if (in_array($id, $old, true)) continue;
            $result = $db->exec("UPDATE attachments SET entry_id=?,state='attached'
                WHERE id=? AND area_id=? AND actor=? AND state='ready'", [$entry,$id,$area,$this->actor()]);
            if (!$result->rowCount()) throw new Problem(409, 'Anhang nicht verfügbar');
            $this->notes->audit('attachment.add', $id);
        }
        foreach (array_diff($old, $ids) as $id) {
            $db->exec("UPDATE attachments SET state='removed',removed_at=? WHERE id=?", [now(),$id]);
            $this->notes->audit('attachment.remove', $id);
        }
    }

    public function upload(string $area): array
    {
        $this->notes->area($area, 'editor');
        $name = trim(str(rawurldecode($_SERVER['HTTP_X_FILE_NAME'] ?? ''), 255, 'Dateiname', true));
        if (preg_match('~[\x00-\x1f\x7f/]~', $name) || str_contains($name, chr(92))) throw new Problem(422, 'Ungültiger Dateiname');
        $tmp = tmpfile();
        $limit = 25 * 1024 * 1024;
        $size = stream_copy_to_stream(fopen('php://input', 'rb'), $tmp, $limit + 1);
        if (!$size || $size > $limit || $size !== (int)($_SERVER['CONTENT_LENGTH'] ?? $size)) {
            throw new Problem(413, 'Eine Datei muss zwischen 1 Byte und 25 MiB groß sein');
        }
        $file = stream_get_meta_data($tmp)['uri'];
        $id = id();
        $db = $this->notes->db;
        $store = new Storage();
        $db->exec("INSERT INTO attachments(id,area_id,actor,name,size,digest,created_at,state) VALUES(?,?,?,?,?,?,?,'uploading')",
            [$id,$area,$this->actor(),$name,$size,hash_file('sha256',$file),now()]);
        $store->put(self::key($area,$id,'original'), $file);
        $preview = $this->previews($store,$file,$area,$id);
        $db->exec("UPDATE attachments SET state='ready',preview=? WHERE id=?", [(int)$preview,$id]);
        $preview = (int)$preview;
        return compact('id','name','size','preview');
    }

    private function previews(Storage $store, string $file, string $area, string $id): bool
    {
        $info = @getimagesize($file);
        if (!$info || $info[0]*$info[1] > 20000000 || max($info[0],$info[1]) > 16000) return false;
        $source = match ($info[2]) {
            IMAGETYPE_JPEG => @imagecreatefromjpeg($file),
            IMAGETYPE_PNG => @imagecreatefrompng($file),
            IMAGETYPE_WEBP => @imagecreatefromwebp($file),
            IMAGETYPE_GIF => @imagecreatefromgif($file),
            IMAGETYPE_BMP => @imagecreatefrombmp($file),
            IMAGETYPE_AVIF => function_exists('imagecreatefromavif') ? @imagecreatefromavif($file) : false,
            default => false,
        };
        if (!$source) return false;
        foreach (['thumb'=>320,'image'=>1600] as $kind=>$width) {
            $ratio = min(1,$width/max($info[0],$info[1]));
            $w = max(1,(int)round($info[0]*$ratio));
            $h = max(1,(int)round($info[1]*$ratio));
            $out = imagecreatetruecolor($w,$h);
            imagefill($out,0,0,0xffffff);
            imagecopyresampled($out,$source,0,0,0,0,$w,$h,$info[0],$info[1]);
            $temp = tmpfile();
            $path = stream_get_meta_data($temp)['uri'];
            if (!imagejpeg($out,$path,82) || !filesize($path)) throw new Problem(500,'Bildfehler');
            $store->put(self::key($area,$id,$kind),$path);
        }
        return true;
    }

    public function download(string $area, string $entry, string $id, string $kind): never
    {
        $this->notes->area($area);
        $row = $this->notes->db->one("SELECT * FROM attachments WHERE id=? AND area_id=? AND entry_id=? AND state='attached'", [$id,$area,$entry]);
        $original = $kind === 'original';
        if (!$row || (!$original && !$row['preview'])) throw new Problem(404, 'Anhang nicht gefunden');
        $stream = (new Storage())->get(self::key($area,$id,$kind), $original ? $row['digest'] : null);
        header('Content-Type: ' . ($original ? 'application/octet-stream' : 'image/jpeg'));
        header('Content-Disposition: ' . ($original ? "attachment; filename*=UTF-8''" . rawurlencode($row['name']) : 'inline'));
        header('Content-Length: ' . fstat($stream)['size']);
        fpassthru($stream);
        exit;
    }
}
