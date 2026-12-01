import secrets, string
from _common import Handler, authenticated_user, sb_request, ApiError

ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
def new_code(): return 'MAF' + ''.join(secrets.choice(ALPHABET) for _ in range(5))

class handler(Handler):
    def do_GET(self):
        def action():
            rows = sb_request("rooms?select=id,code,capacity,visibility,status,phase,entry_fee,prize_pool,created_at&visibility=eq.public&status=eq.waiting&order=created_at.desc&limit=30")
            return {'ok': True, 'rooms': rows or []}
        self.run_api(action)

    def do_POST(self):
        def action():
            body = self.json_body(); user = authenticated_user(body)
            try: capacity = int(body.get('capacity'))
            except Exception: raise ApiError(400, 'ظرفیت اتاق نامعتبر است')
            if capacity not in (6, 8, 10, 12): raise ApiError(400, 'ظرفیت باید ۶، ۸، ۱۰ یا ۱۲ نفر باشد')
            try: fee = int(body.get('entry_fee', 0))
            except Exception: raise ApiError(400, 'ورودی نامعتبر است')
            if capacity == 6 and fee != 0: raise ApiError(400, 'اتاق ۶ نفره رایگان است')
            if capacity in (8,10,12) and not 20 <= fee <= 10000: raise ApiError(400, 'ورودی اتاق پولی باید بین ۲۰ تا ۱۰٬۰۰۰ استارز باشد')
            visibility = body.get('visibility', 'public')
            if visibility not in ('public','private'): raise ApiError(400, 'نوع اتاق نامعتبر است')
            if fee == 20: prize = 10
            elif fee > 20: prize = int(fee * 0.70)
            else: prize = 0
            management = fee - prize
            code = new_code()
            rows = sb_request('rooms', 'POST', [{
                'code': code, 'host_user_id': user['id'], 'capacity': capacity,
                'visibility': visibility, 'status': 'waiting', 'phase': 'waiting',
                'entry_fee': fee, 'prize_pool': 0, 'management_fee': 0,
                'settings': {'prize_per_entry': prize, 'management_per_entry': management}
            }], 'return=representation')
            return {'ok': True, 'room': rows[0], 'payment_required': fee > 0}
        self.run_api(action)
