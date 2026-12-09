import os, re, base64, uuid, urllib.request, urllib.error\nfrom _common import Handler, authenticated_user, authenticated_telegram_user, is_admin_telegram, sb_request, ApiError, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, require_env


SHOP_CATEGORIES = {'mask', 'outfit', 'avatar_frame', 'effect', 'nameplate'}
def require_shop_admin(body):
    tg = authenticated_telegram_user(body)
    if not is_admin_telegram(tg.get('id')):
        raise ApiError(403, 'دسترسی مدیریت برای این حساب فعال نیست')
    return tg

def upload_shop_image(data_url):
    require_env()
    if not isinstance(data_url, str) or ',' not in data_url:
        raise ApiError(400, 'فایل تصویر معتبر نیست')
    header, encoded = data_url.split(',', 1)
    mime = header.lower().replace('data:', '').replace(';base64', '')
    ext = {'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp'}.get(mime)
    if not ext: raise ApiError(400, 'فقط تصویر JPG، PNG یا WEBP مجاز است')
    try: raw = base64.b64decode(encoded, validate=True)
    except Exception: raise ApiError(400, 'داده تصویر خراب است')
    if not raw or len(raw) > 3 * 1024 * 1024: raise ApiError(400, 'حجم تصویر باید کمتر از ۳ مگابایت باشد')
    name = uuid.uuid4().hex + '.' + ext
    url = SUPABASE_URL + '/storage/v1/object/shop-assets/' + name
    req = urllib.request.Request(url, data=raw, method='POST', headers={
        'apikey': SUPABASE_SERVICE_ROLE_KEY, 'Authorization': 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': mime, 'x-upsert': 'false'
    })
    try:
        with urllib.request.urlopen(req, timeout=20) as response: response.read()
    except urllib.error.HTTPError as e:
        print('SHOP_IMAGE_UPLOAD_ERROR', e.code, e.read(1200).decode('utf-8','replace'), flush=True)
        raise ApiError(502, 'آپلود تصویر در فضای ذخیره‌سازی ناموفق بود')
    return SUPABASE_URL + '/storage/v1/object/public/shop-assets/' + name

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()
            user = authenticated_user(body)
            mode = str(body.get('action') or 'profile')
            uid = str(user['id'])

            if mode == 'chat_send':
                code = str(body.get('code') or '').strip().upper()
                message = str(body.get('message') or '')
                if not code or len(code) > 12:
                    raise ApiError(400, 'کد اتاق معتبر نیست')
                result = sb_request('rpc/send_mafia_chat', 'POST', {
                    'p_user_id': user['id'], 'p_code': code, 'p_message': message
                })
                if not result:
                    raise ApiError(400, 'ارسال پیام انجام نشد')
                return {'ok': True, 'event': result}

            if mode == 'shop':
                items = sb_request("shop_items?select=id,name,description,category,image_url,price_stars&is_active=eq.true&order=price_stars.asc") or []
                inventory = sb_request("user_inventory?select=id,item_id,is_equipped,purchased_at,shop_items(id,name,description,category,image_url,price_stars)&user_id=eq." + uid) or []
                return {'ok': True, 'items': items, 'inventory': inventory}

            if mode == 'admin_shop_list':
                require_shop_admin(body)
                items = sb_request('shop_items?select=id,name,description,category,image_url,price_stars,is_active,created_at&order=created_at.desc') or []
                purchases = sb_request('shop_purchases?select=id,user_id,item_id,amount_stars,status,created_at,users(full_name,username),shop_items(name)&order=created_at.desc&limit=50') or []
                return {'ok': True, 'items': items, 'purchases': purchases}

            if mode == 'admin_shop_upload':
                require_shop_admin(body)
                return {'ok': True, 'image_url': upload_shop_image(body.get('image_data'))}

            if mode in ('admin_shop_create', 'admin_shop_update'):
                require_shop_admin(body)
                name = str(body.get('name') or '').strip()
                description = str(body.get('description') or '').strip()
                category = str(body.get('category') or '')
                try: price = int(body.get('price_stars'))
                except (TypeError, ValueError): raise ApiError(400, 'قیمت ستاره‌ای معتبر نیست')
                if len(name) < 2 or len(name) > 60: raise ApiError(400, 'نام آیتم باید بین ۲ تا ۶۰ حرف باشد')
                if len(description) > 300: raise ApiError(400, 'توضیحات حداکثر ۳۰۰ حرف باشد')
                if category not in SHOP_CATEGORIES: raise ApiError(400, 'دسته‌بندی نامعتبر است')
                if price < 1 or price > 10000: raise ApiError(400, 'قیمت باید بین ۱ تا ۱۰۰۰۰ ستاره باشد')
                image_url = str(body.get('image_url') or '').strip() or None
                if image_url and not image_url.startswith('https://'): raise ApiError(400, 'آدرس تصویر معتبر نیست')
                row = {'name': name, 'description': description or None, 'category': category,
                       'image_url': image_url, 'price_stars': price, 'is_active': True}
                if mode == 'admin_shop_create':
                    result = sb_request('shop_items', 'POST', [row], 'return=representation')
                else:
                    item_id = str(body.get('id') or '')
                    if not re.fullmatch(r'[0-9a-fA-F-]{36}', item_id): raise ApiError(400, 'شناسه محصول معتبر نیست')
                    result = sb_request('shop_items?id=eq.' + item_id, 'PATCH', row, 'return=representation')
                if not result: raise ApiError(400, 'ذخیره محصول انجام نشد')
                return {'ok': True, 'item': result[0]}

            if mode == 'admin_shop_toggle':
                require_shop_admin(body)
                item_id = str(body.get('id') or '')
                if not re.fullmatch(r'[0-9a-fA-F-]{36}', item_id): raise ApiError(400, 'شناسه محصول معتبر نیست')
                result = sb_request('shop_items?id=eq.' + item_id, 'PATCH', {'is_active': bool(body.get('is_active'))}, 'return=representation')
                if not result: raise ApiError(404, 'محصول پیدا نشد')
                return {'ok': True, 'item': result[0]}

            if mode == 'ranking':
                rows = sb_request("users?select=id,full_name,username,photo_url,xp,level,wins,losses,games_played,is_bot&is_bot=eq.false&order=xp.desc&limit=50") or []
                return {'ok': True, 'ranking': rows}

            if mode == 'competitions':
                rows = sb_request("competitions?select=id,title,description,starts_at,ends_at,prize_description,is_active&is_active=eq.true&order=starts_at.asc&limit=20") or []
                return {'ok': True, 'competitions': rows}

            if mode == 'equip':
                inventory_id = str(body.get('inventory_id') or '')
                if not inventory_id:
                    raise ApiError(400, 'آیتم موجودی مشخص نیست')
                owned = sb_request("user_inventory?select=id,item_id,user_id,shop_items(category)&id=eq." + inventory_id + "&user_id=eq." + uid + "&limit=1") or []
                if not owned:
                    raise ApiError(404, 'این وسیله در موجودی تو نیست')
                category = (owned[0].get('shop_items') or {}).get('category')
                if category:
                    rows = sb_request("user_inventory?select=id&user_id=eq." + uid + "&item_id=neq." + str(owned[0]['item_id']) + "&is_equipped=eq.true") or []
                    # Only unequip items in the same category; fetch their categories before updating.
                    equipped = sb_request("user_inventory?select=id,item_id,shop_items(category)&user_id=eq." + uid + "&is_equipped=eq.true") or []
                    for entry in equipped:
                        if (entry.get('shop_items') or {}).get('category') == category:
                            sb_request("user_inventory?id=eq." + str(entry['id']), "PATCH", {'is_equipped': False}, 'return=minimal')
                sb_request("user_inventory?id=eq." + inventory_id + "&user_id=eq." + uid, "PATCH", {'is_equipped': True}, 'return=minimal')
                return {'ok': True, 'message': 'وسیله با موفقیت فعال شد'}

            if mode == 'profile':
                wallet = sb_request('wallets?user_id=eq.' + uid + '&select=balance,total_deposited,total_spent,total_earned')
                safe_user = {
                    'full_name': user.get('full_name'), 'username': user.get('username'),
                    'photo_url': user.get('photo_url'), 'xp': user.get('xp', 0),
                    'level': user.get('level', 1), 'wins': user.get('wins', 0),
                    'losses': user.get('losses', 0), 'games_played': user.get('games_played', 0),
                }
                return {'ok': True, 'user': safe_user, 'wallet': wallet[0] if wallet else {'balance': 0}}

            raise ApiError(400, 'درخواست نامعتبر است')
        self.run_api(action)
