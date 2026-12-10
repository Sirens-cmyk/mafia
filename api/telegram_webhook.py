import os, json, hmac, urllib.request, urllib.parse
from _common import Handler, sb_request, ApiError, TELEGRAM_BOT_TOKEN, require_env

def telegram_call(method, payload):
    require_env(telegram=True)
    url = 'https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/' + method
    req = urllib.request.Request(url, data=json.dumps(payload).encode(),
        headers={'Content-Type':'application/json'}, method='POST')
    with urllib.request.urlopen(req, timeout=8) as response:
        result = json.loads(response.read())
    if not result.get('ok'):
        raise RuntimeError('Telegram API rejected ' + method)
    return result.get('result')

def find_invoice(payload):
    encoded = urllib.parse.quote(payload, safe='')
    rows = sb_request('telegram_star_invoices?select=id,user_id,telegram_user_id,payload,amount_stars,currency,status,expires_at'
                      '&payload=eq.' + encoded + '&limit=1') or []
    return rows[0] if rows else None

class handler(Handler):
    def do_POST(self):
        def action():
            secret = os.environ.get('TELEGRAM_WEBHOOK_SECRET', '')
            supplied = self.headers.get('X-Telegram-Bot-Api-Secret-Token', '')
            if not secret or not supplied or not hmac.compare_digest(secret, supplied):
                raise ApiError(401, 'Webhook authentication failed')

            update = self.json_body()
            update_id = update.get('update_id')
            if 'pre_checkout_query' in update:
                query = update['pre_checkout_query']
                payload = str(query.get('invoice_payload') or '')
                invoice = find_invoice(payload)
                valid = bool(invoice and invoice['status'] == 'pending'
                    and invoice['currency'] == query.get('currency') == 'XTR'
                    and int(invoice['amount_stars']) == int(query.get('total_amount', -1))
                    and int(invoice['telegram_user_id']) == int((query.get('from') or {}).get('id', 0)))
                telegram_call('answerPreCheckoutQuery', {
                    'pre_checkout_query_id': query['id'],
                    'ok': valid,
                    **({} if valid else {'error_message':'این فاکتور معتبر یا منقضی شده است. دوباره تلاش کنید.'})
                })
                return {'ok': True, 'handled': 'pre_checkout_query', 'accepted': valid}

            message = update.get('message') or update.get('business_message') or {}
            payment = message.get('successful_payment')
            if payment:
                payload = str(payment.get('invoice_payload') or '')
                tg_id = int((message.get('from') or {}).get('id', 0))
                result = sb_request('rpc/finalize_telegram_star_payment', 'POST', {
                    'p_payload': payload,
                    'p_telegram_user_id': tg_id,
                    'p_amount_stars': int(payment.get('total_amount', 0)),
                    'p_currency': str(payment.get('currency') or ''),
                    'p_telegram_payment_charge_id': str(payment.get('telegram_payment_charge_id') or ''),
                    'p_provider_payment_charge_id': str(payment.get('provider_payment_charge_id') or ''),
                    'p_telegram_update_id': int(update_id) if update_id is not None else None
                })
                return {'ok': True, 'handled': 'successful_payment', 'result': result}

            return {'ok': True, 'handled': 'ignored'}
        self.run_api(action)
