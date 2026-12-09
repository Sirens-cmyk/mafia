import os, json, hmac, hashlib, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler

SUPABASE_URL = os.environ.get('SUPABASE_URL', '').rstrip('/')
SUPABASE_SERVICE_ROLE_KEY = os.environ.get('SUPABASE_SERVICE_ROLE_KEY', '')
TELEGRAM_BOT_TOKEN = os.environ.get('TELEGRAM_BOT_TOKEN', '')
MAX_INIT_AGE = int(os.environ.get('TELEGRAM_INITDATA_MAX_AGE', '86400'))

class ApiError(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message

def send(handler, status, payload):
    body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json; charset=utf-8')
    handler.send_header('Cache-Control', 'no-store')
    handler.send_header('X-Content-Type-Options', 'nosniff')
    handler.send_header('Content-Length', str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)

def read_json(handler):
    try:
        length = int(handler.headers.get('Content-Length', '0'))
        if length < 1 or length > 5_500_000:
            raise ApiError(400, 'درخواست نامعتبر است')
        return json.loads(handler.rfile.read(length))
    except ApiError:
        raise
    except Exception:
        raise ApiError(400, 'JSON نامعتبر است')

def require_env(telegram=False):
    required = [SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY]
    if telegram:
        required.append(TELEGRAM_BOT_TOKEN)
    if not all(required):
        raise ApiError(500, 'تنظیمات سرور کامل نیست')

def verify_init_data(init_data):
    require_env(telegram=True)
    if not isinstance(init_data, str) or len(init_data) > 8192:
        raise ApiError(401, 'احراز هویت تلگرام نامعتبر است')
    try:
        pairs = urllib.parse.parse_qsl(init_data, keep_blank_values=True, strict_parsing=True)
        if len({k for k, _ in pairs}) != len(pairs):
            raise ValueError('duplicate keys')
        values = dict(pairs)
    except Exception:
        raise ApiError(401, 'اطلاعات ورود تلگرام نامعتبر است')
    received_hash = values.pop('hash', None)
    if not received_hash:
        raise ApiError(401, 'امضای تلگرام موجود نیست')
    try:
        auth_date = int(values.get('auth_date', '0'))
    except (TypeError, ValueError):
        raise ApiError(401, 'زمان نشست تلگرام نامعتبر است')
    now = int(time.time())
    if auth_date > now + 60 or now - auth_date > MAX_INIT_AGE:
        raise ApiError(401, 'اعتبار نشست تلگرام منقضی شده است')
    check_string = '\n'.join(f'{k}={v}' for k, v in sorted(values.items()))
    secret_key = hmac.new(b'WebAppData', TELEGRAM_BOT_TOKEN.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret_key, check_string.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, received_hash):
        raise ApiError(401, 'امضای تلگرام معتبر نیست')
    try:
        user = json.loads(values['user'])
        tg_id = int(user['id'])
    except Exception:
        raise ApiError(401, 'اطلاعات کاربر تلگرام ناقص است')
    if tg_id <= 0:
        raise ApiError(401, 'شناسه تلگرام نامعتبر است')
    return user

def sb_request(path, method='GET', payload=None, prefer=None):
    require_env()
    url = SUPABASE_URL + '/rest/v1/' + path.lstrip('/')
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode()
    headers = {
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
    }
    if prefer: headers['Prefer'] = prefer
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=12) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        # Diagnostic only: keep client response generic; expose sanitized provider
        # response in Vercel Runtime Logs so we can identify the exact DB failure.
        try:
            detail = e.read(3000).decode('utf-8', errors='replace')
        except Exception:
            detail = '<unable to read provider response>'
        print('SUPABASE_HTTP_ERROR', 'path=' + path, 'method=' + method, 'status=' + str(e.code), 'body=' + detail[:2500], flush=True)
        raise ApiError(502, 'عملیات پایگاه داده ناموفق بود')
    except Exception as e:
        print('SUPABASE_CONNECTION_ERROR', 'path=' + path, 'method=' + method, 'type=' + type(e).__name__, 'detail=' + str(e)[:500], flush=True)
        raise ApiError(502, 'ارتباط با پایگاه داده برقرار نشد')

def get_or_create_user(tg_user):
    tg_id = int(tg_user['id'])
    first = (tg_user.get('first_name') or '').strip()
    last = (tg_user.get('last_name') or '').strip()
    full_name = (first + ' ' + last).strip() or 'بازیکن'
    rows = sb_request('users?on_conflict=tg_id', 'POST', [{
        'tg_id': tg_id,
        'full_name': full_name[:120],
        'username': (tg_user.get('username') or '')[:64] or None,
        'photo_url': (tg_user.get('photo_url') or '')[:2048] or None,
    }], 'resolution=merge-duplicates,return=representation')
    if not rows:
        raise ApiError(500, 'ساخت پروفایل ناموفق بود')
    user = rows[0]
    sb_request('wallets?on_conflict=user_id', 'POST', [{'user_id': user['id']}], 'resolution=ignore-duplicates,return=minimal')
    return user

def is_admin_telegram(tg_id):
    # Authorization is based only on verified Telegram numeric IDs, never usernames or client flags.
    allowed = {x.strip() for x in os.environ.get('MAFIA_ADMIN_TG_IDS', '').split(',') if x.strip()}
    return str(tg_id) in allowed

def authenticated_telegram_user(body):
    return verify_init_data(body.get('initData'))

def authenticated_user(body):
    tg = verify_init_data(body.get('initData'))
    return get_or_create_user(tg)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        return
    def json_body(self):
        return read_json(self)
    def run_api(self, fn):
        try:
            if self.command == 'OPTIONS':
                self.send_response(204); self.send_header('Allow','GET, POST, OPTIONS'); self.end_headers(); return
            result = fn()
            send(self, 200, result)
        except ApiError as e:
            send(self, e.status, {'ok': False, 'error': e.message})
        except Exception:
            send(self, 500, {'ok': False, 'error': 'خطای داخلی سرور'})
            
