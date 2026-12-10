import json, os, uuid, urllib.request, urllib.error, urllib.parse
from _common import Handler, authenticated_telegram_user, get_or_create_user, sb_request, ApiError, require_env, TELEGRAM_BOT_TOKEN

def telegram_call(method, payload):
    require_env(telegram=True)
    url = 'https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/' + method
    data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(url, data=data, headers={'Content-Type':'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=12) as response:
            result = json.loads(response.read())
    except Exception as exc:
        print('TELEGRAM_API_ERROR', method, type(exc).__name__, str(exc)[:300], flush=True)
        raise ApiError(502, 'ارتباط با درگاه تلگرام ناموفق بود')
    if not result.get('ok'):
        print('TELEGRAM_API_REJECTED', method, str(result)[:500], flush=True)
        raise ApiError(502, 'تلگرام فاکتور را نپذیرفت')
    return result.get('result') or {}

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()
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
                'id': invoice_id,
                'user_id': user['id'],
                'telegram_user_id': int(tg['id']),
                'payload': payload,
                'amount_stars': amount,
                'currency': 'XTR',
                'status': 'pending'
            }], 'return=representation')
            if not rows:
                raise ApiError(500, 'ثبت فاکتور انجام نشد')

            try:
                invoice_message = telegram_call('sendInvoice', {
                    'chat_id': int(tg['id']),
                    'title': 'شارژ کیف پول Mafia Pro',
                    'description': 'افزایش موجودی کیف پول بازی',
                    'payload': payload,
                    'provider_token': '',
                    'currency': 'XTR',
                    'prices': [{'label': 'شارژ کیف پول', 'amount': amount}]
                })
            except ApiError:
                sb_request("telegram_star_invoices?id=eq." + invoice_id, 'PATCH', {'status':'failed'}, 'return=minimal')
                raise

            message_id = invoice_message.get('message_id')
            if message_id:
                sb_request("telegram_star_invoices?id=eq." + invoice_id, 'PATCH',
                           {'telegram_invoice_message_id': message_id}, 'return=minimal')
            return {'ok': True, 'invoice_id': invoice_id, 'status': 'pending',
                    'amount_stars': amount, 'currency': 'XTR',
                    'message': 'فاکتور در گفتگوی ربات تلگرام ارسال شد'}
        self.run_api(action)
