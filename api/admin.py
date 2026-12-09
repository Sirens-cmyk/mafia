import os, re, json, base64, uuid, urllib.request, urllib.error, urllib.parse
from _common import Handler, authenticated_telegram_user, is_admin_telegram, sb_request, ApiError, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, require_env

CATEGORIES = {'mask', 'outfit', 'avatar_frame', 'effect', 'nameplate'}
BUCKET = 'shop-assets'

def require_admin(body):
    tg = authenticated_telegram_user(body)
    if not is_admin_telegram(tg.get('id')):
        raise ApiError(403, 'دسترسی مدیریت برای این حساب فعال نیست')
    return tg

def upload_image(data_url):
    require_env()
    if not isinstance(data_url, str) or ',' not in data_url:
        raise ApiError(400, 'فایل تصویر معتبر نیست')
    header, encoded = data_url.split(',', 1)
    mime = header.lower().replace('data:', '').replace(';base64', '')
    ext = {'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp'}.get(mime)
    if not ext:
        raise ApiError(400, 'فقط تصویر JPG، PNG یا WEBP مجاز است')
    try:
        raw = base64.b64decode(encoded, validate=True)
    except Exception:
        raise ApiError(400, 'داده تصویر خراب است')
    if not raw or len(raw) > 3 * 1024 * 1024:
        raise ApiError(400, 'حجم تصویر باید کمتر از ۳ مگابایت باشد')
    name = uuid.uuid4().hex + '.' + ext
    url = SUPABASE_URL + '/storage/v1/object/' + BUCKET + '/' + name
    req = urllib.request.Request(url, data=raw, method='POST', headers={
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': mime,
        'x-upsert': 'false'
    })
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            response.read()
    except urllib.error.HTTPError as e:
        print('SHOP_IMAGE_UPLOAD_ERROR', e.code, e.read(1200).decode('utf-8','replace'), flush=True)
        raise ApiError(502, 'آپلود تصویر در فضای ذخیره‌سازی ناموفق بود')
    return SUPABASE_URL + '/storage/v1/object/public/' + BUCKET + '/' + name

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()
            require_admin(body)
            mode = str(body.get('action') or 'list')
            if mode == 'list':
                items = sb_request('shop_items?select=id,name,description,category,image_url,price_stars,is_active,created_at&order=created_at.desc') or []
                purchases = sb_request('shop_purchases?select=id,user_id,item_id,amount_stars,status,created_at,users(full_name,username),shop_items(name)&order=created_at.desc&limit=50') or []
                return {'ok': True, 'items': items, 'purchases': purchases}
            if mode == 'upload':
                return {'ok': True, 'image_url': upload_image(body.get('image_data'))}
            if mode in ('create', 'update'):
                name = str(body.get('name') or '').strip()
                description = str(body.get('description') or '').strip()
                category = str(body.get('category') or '')
                try: price = int(body.get('price_stars'))
                except (TypeError, ValueError): raise ApiError(400, 'قیمت ستاره‌ای معتبر نیست')
                if len(name) < 2 or len(name) > 60: raise ApiError(400, 'نام آیتم باید بین ۲ تا ۶۰ حرف باشد')
                if len(description) > 300: raise ApiError(400, 'توضیحات حداکثر ۳۰۰ حرف باشد')
                if category not in CATEGORIES: raise ApiError(400, 'دسته‌بندی نامعتبر است')
                if price < 1 or price > 10000: raise ApiError(400, 'قیمت باید بین ۱ تا ۱۰۰۰۰ ستاره باشد')
                image_url = str(body.get('image_url') or '').strip() or None
                if image_url and (not image_url.startswith(SUPABASE_URL + '/storage/v1/object/public/' + BUCKET + '/') and not image_url.startswith('https://')):
                    raise ApiError(400, 'آدرس تصویر معتبر نیست')
                row = {'name': name, 'description': description or None, 'category': category,
                       'image_url': image_url, 'price_stars': price, 'is_active': True}
                if mode == 'create':
                    result = sb_request('shop_items', 'POST', [row], 'return=representation')
                else:
                    item_id = str(body.get('id') or '')
                    if not re.fullmatch(r'[0-9a-fA-F-]{36}', item_id): raise ApiError(400, 'شناسه محصول معتبر نیست')
                    result = sb_request('shop_items?id=eq.' + item_id, 'PATCH', row, 'return=representation')
                if not result: raise ApiError(400, 'ذخیره محصول انجام نشد')
                return {'ok': True, 'item': result[0]}
            if mode == 'toggle':
                item_id = str(body.get('id') or '')
                if not re.fullmatch(r'[0-9a-fA-F-]{36}', item_id): raise ApiError(400, 'شناسه محصول معتبر نیست')
                active = bool(body.get('is_active'))
                result = sb_request('shop_items?id=eq.' + item_id, 'PATCH', {'is_active': active}, 'return=representation')
                if not result: raise ApiError(404, 'محصول پیدا نشد')
                return {'ok': True, 'item': result[0]}
            raise ApiError(400, 'درخواست مدیریت نامعتبر است')
        self.run_api(action)
