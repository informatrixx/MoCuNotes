"""Loopback-only test of the host proxy, shipped nginx template and PHP-FPM login."""
import contextlib
import http.client
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[1]


def port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def start(stack, args, ready):
    process = stack.enter_context(subprocess.Popen(args))
    stack.callback(process.terminate)
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError(f'{args[0]} failed to start')
        if ready.exists():
            return
        time.sleep(.05)
    raise RuntimeError(f'{args[0]} did not start')


def request(ip, endpoint, data=None, headers=None, direct=False):
    conn = http.client.HTTPConnection('127.0.0.1', inner if direct else outer,
                                      timeout=5, source_address=(ip, 0))
    try:
        conn.request('POST' if data else 'GET', '/api/v1/auth/' + endpoint,
                     json.dumps(data) if data else None, headers or {})
        response = conn.getresponse()
        return response.status, response.read(), response.getheader('Set-Cookie')
    finally:
        conn.close()


def login(ip, direct=False):
    code, body, cookie = request(ip, 'csrf', direct=direct)
    assert code == 200
    headers = {'Cookie': cookie.split(';')[0], 'X-CSRF-Token': json.loads(body)['csrf'],
               'Content-Type': 'application/json'}

    def attempt(username, expected, spoof='192.0.2.1'):
        headers.update({'X-Real-IP': spoof, 'X-Forwarded-For': spoof})
        result = request(ip, 'login', {'username': username, 'password': 'fixture-only'}, headers, direct)
        assert result[0] == expected, (ip, expected, result[0])
    return attempt


with tempfile.TemporaryDirectory() as work, contextlib.ExitStack() as stack:
    tmp = Path(work)
    outer, inner = port(), port()
    data = tmp / 'data'
    data.mkdir(mode=0o700)
    db = data / 'test.sqlite'
    subprocess.run(['php8.5', 'bin/manage.php', 'migrate'], cwd=root, check=True,
                   env={**os.environ, 'MOCU_DB': str(db)})
    digest = subprocess.check_output(['php8.5', '-r', 'echo password_hash("fixture-only", PASSWORD_ARGON2ID);'])
    with contextlib.closing(sqlite3.connect(db)) as conn:
        conn.execute("""INSERT INTO users(id,issuer,subject,name,email,username,active,password_hash)
                        VALUES ('test','fixture','test','Test','','valid',1,?)""", (digest.decode(),))
        conn.commit()
    if os.getuid() == 0:
        tmp.chmod(0o711)
        for path in [data, db]:
            shutil.chown(path, user='www-data')
    (tmp / 'fpm.conf').write_text(f"""
[global]
error_log = {tmp}/fpm.log
[fixture]
user = www-data
group = www-data
listen = {tmp}/php.sock
listen.owner = {"www-data" if os.getuid() == 0 else os.getuid()}
pm = static
pm.max_children = 1
env[MOCU_DB] = {db}
env[MOCU_INSECURE_LOCAL] = 1
php_admin_value[session.save_path] = {data}
""")
    template = (root / 'deploy/nginx.conf').read_text()
    template = template.replace('${MOCU_TRUSTED_PROXY}', '127.0.0.1').replace('listen 8080;', f'listen 127.0.0.1:{inner};')
    template = template.replace('/app/public', str(root / 'public')).replace('app:9000', f'unix:{tmp}/php.sock')
    template = template.replace('include fastcgi_params;', 'include /etc/nginx/fastcgi_params;')
    (tmp / 'nginx.conf').write_text(('user www-data;\n' if not os.getuid() else '') + f"""
daemon off;
pid nginx.pid;
error_log stderr;
events {{}}
http {{
    access_log off;
    client_body_temp_path body;
    proxy_temp_path proxy;
    fastcgi_temp_path fastcgi;
    scgi_temp_path scgi;
    uwsgi_temp_path uwsgi;
    server {{
        listen 127.0.0.1:{outer};
        location / {{
            proxy_set_header X-Real-IP $remote_addr;
            proxy_pass http://127.0.0.1:{inner};
        }}
    }}
    {template}
}}
""")
    start(stack, ['php-fpm8.5', '-F', '-y', str(tmp / 'fpm.conf')], tmp / 'php.sock')
    start(stack, ['nginx', '-p', work, '-c', str(tmp / 'nginx.conf'), '-e', 'stderr'], tmp / 'nginx.pid')
    assert request('127.0.0.1', 'csrf', direct=True)[0] == 400
    a = login('127.0.0.2')
    b = login('127.0.0.3')
    for i in range(40):
        a(f'unknown{i}', 401, f'192.0.2.{i+1}')
    a('valid', 429)
    # A direct client outside the trusted gateway cannot override REMOTE_ADDR.
    login('127.0.0.2', direct=True)('valid', 429, '127.0.0.3')
    b('valid', 200, '127.0.0.2')
    with contextlib.closing(sqlite3.connect(db)) as conn:
        assert conn.execute('SELECT SUM(attempts) FROM auth_attempts').fetchone()[0] == 80
    print('Proxy, getrennte Anmeldelimits und manipulierte Header geprüft.')
