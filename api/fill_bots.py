from _common import Handler, authenticated_user, sb_request, ApiError

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()
            user = authenticated_user(body)
            code = str(body.get('code') or '').strip().upper()
            if not code or len(code) > 12:
                raise ApiError(400, 'کد اتاق معتبر نیست')
            result = sb_request(
                'rpc/fill_free_room_with_bots', 'POST',
                {'p_user_id': user['id'], 'p_code': code}
            )
            if not result:
                raise ApiError(400, 'تکمیل اتاق با ربات انجام نشد')
            return {'ok': True, 'room': result.get('room', {}),
                    'players': result.get('players', [])}
        self.run_api(action)
