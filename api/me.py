import os, re, base64, uuid, json, hmac, urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone
from _common import Handler, authenticated_user, authenticated_telegram_user, get_or_create_user, is_admin_telegram, sb_request, ApiError, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, TELEGRAM_BOT_TOKEN, require_env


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


def telegram_api_call(method, payload):
    require_env(telegram=True)
    url = 'https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/' + method
    req = urllib.request.Request(url, data=json.dumps(payload, ensure_ascii=False).encode('utf-8'),
        headers={'Content-Type': 'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=12) as response:
            result = json.loads(response.read())
    except Exception as exc:
        print('TELEGRAM_API_ERROR', method, type(exc).__name__, str(exc)[:300], flush=True)
        raise ApiError(502, 'ارتباط با درگاه تلگرام ناموفق بود')
    if not result.get('ok'):
        print('TELEGRAM_API_REJECTED', method, str(result)[:500], flush=True)
        raise ApiError(502, 'تلگرام درخواست را نپذیرفت')
    return result.get('result') or {}

def find_pending_star_invoice(payload):
    encoded = urllib.parse.quote(payload, safe='')
    rows = sb_request('telegram_star_invoices?select=id,user_id,telegram_user_id,payload,amount_stars,currency,status,expires_at'
                      '&payload=eq.' + encoded + '&limit=1') or []
    if not rows:
        return None
    invoice = rows[0]
    try:
        expiry = datetime.fromisoformat(str(invoice.get('expires_at')).replace('Z', '+00:00'))
        if expiry.tzinfo is None:
            expiry = expiry.replace(tzinfo=timezone.utc)
        if expiry <= datetime.now(timezone.utc):
            return None
    except Exception:
        return None
    return invoice

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()

            # Telegram Bot API webhook shares this existing serverless function,
            # keeping the project within the Vercel Hobby function limit.
            supplied_secret = self.headers.get('X-Telegram-Bot-Api-Secret-Token', '')
            if supplied_secret:
                expected_secret = os.environ.get('TELEGRAM_WEBHOOK_SECRET', '')
                if not expected_secret or not hmac.compare_digest(expected_secret, supplied_secret):
                    raise ApiError(401, 'Webhook authentication failed')
                update_id = body.get('update_id')
                if 'pre_checkout_query' in body:
                    query = body['pre_checkout_query']
                    invoice = find_pending_star_invoice(str(query.get('invoice_payload') or ''))
                    valid = bool(invoice
                        and invoice.get('status') == 'pending'
                        and invoice.get('currency') == query.get('currency') == 'XTR'
                        and int(invoice.get('amount_stars', -1)) == int(query.get('total_amount', -2))
                        and int(invoice.get('telegram_user_id', 0)) == int((query.get('from') or {}).get('id', 0)))
                    telegram_api_call('answerPreCheckoutQuery', {
                        'pre_checkout_query_id': query['id'],
                        'ok': valid,
                        **({} if valid else {'error_message': 'این فاکتور معتبر یا منقضی شده است. دوباره تلاش کنید.'})
                    })
                    return {'ok': True, 'handled': 'pre_checkout_query', 'accepted': valid}

                message = body.get('message') or body.get('business_message') or {}
                payment = message.get('successful_payment')
                if payment:
                    tg_id = int((message.get('from') or {}).get('id', 0))
                    result = sb_request('rpc/finalize_telegram_star_payment', 'POST', {
                        'p_payload': str(payment.get('invoice_payload') or ''),
                        'p_telegram_user_id': tg_id,
                        'p_amount_stars': int(payment.get('total_amount', 0)),
                        'p_currency': str(payment.get('currency') or ''),
                        'p_telegram_payment_charge_id': str(payment.get('telegram_payment_charge_id') or ''),
                        'p_provider_payment_charge_id': str(payment.get('provider_payment_charge_id') or ''),
                        'p_telegram_update_id': int(update_id) if update_id is not None else None
                    })
                    return {'ok': True, 'handled': 'successful_payment', 'result': result}
                return {'ok': True, 'handled': 'ignored'}

            mode = str(body.get('action') or 'profile')
            if mode == 'wallet_create_invoice':
                tg = authenticated_telegram_user(body)
                user = get_or_create_user(tg)
                try:
                    amount = int(body.get('amount_stars'))
                except (TypeError, ValueError):
                    raise ApiError(400, 'مبلغ ستاره‌ای معتبر نیست')
                if amount < 1 or amount > 100000:
                    raise ApiError(400, 'مبلغ باید بین ۱ تا ۱۰۰۰۰۰ ستاره باشد')
                invoice_id = str(uuid.uuid4())
                payload = 'mafia:wallet:' + invoice_id
                rows = sb_request('telegram_star_invoices', 'POST', [{
                    'id': invoice_id, 'user_id': user['id'], 'telegram_user_id': int(tg['id']),
                    'payload': payload, 'amount_stars': amount, 'currency': 'XTR', 'status': 'pending'
                }], 'return=representation')
                if not rows:
                    raise ApiError(500, 'ثبت فاکتور انجام نشد')
                try:
                    invoice_link = telegram_api_call('createInvoiceLink', {
                        'title': 'شارژ کیف پول Mafia Pro',
                        'description': 'افزایش موجودی کیف پول بازی',
                        'payload': payload,
                        'provider_token': '',
                        'currency': 'XTR',
                        'prices': [{'label': 'شارژ کیف پول', 'amount': amount}]
                    })
                except ApiError:
                    sb_request('telegram_star_invoices?id=eq.' + invoice_id, 'PATCH',
                               {'status': 'failed'}, 'return=minimal')
                    raise
                return {'ok': True, 'invoice_id': invoice_id, 'status': 'pending',
                        'amount_stars': amount, 'currency': 'XTR',
                        'invoice_link': invoice_link,
                        'message': 'فاکتور آماده پرداخت است'}

            user = authenticated_user(body)
            uid = str(user['id'])

            if mode == 'admin_webhook_setup':
                tg = authenticated_telegram_user(body)
                if not is_admin_telegram(tg.get('id')):
                    raise ApiError(403, 'فقط مدیر می‌تواند اتصال وب‌هوک را تنظیم کند')
                secret = os.environ.get('TELEGRAM_WEBHOOK_SECRET', '')
                if not secret:
                    raise ApiError(500, 'TELEGRAM_WEBHOOK_SECRET در محیط Preview تنظیم نشده است')
                target_url = 'https://mafia-git-mafia-platform-v1-hos24.vercel.app/api/me'
                info = telegram_api_call('getWebhookInfo', {})
                existing_url = str(info.get('url') or '')
                if existing_url and existing_url != target_url:
                    raise ApiError(409, 'این ربات از قبل وب‌هوک دیگری دارد؛ برای جلوگیری از قطع دستورات فعلی ربات، آن را خودکار جایگزین نکردم.')
                if not existing_url:
                    telegram_api_call('setWebhook', {
                        'url': target_url,
                        'secret_token': secret,
                        'allowed_updates': ['message', 'pre_checkout_query']
                    })
                return {'ok': True, 'webhook_url': target_url, 'already_configured': bool(existing_url)}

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
