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
                'rpc/join_room_by_code', 'POST',
                {'p_user_id': user['id'], 'p_code': code}
            )
            if not result:
                raise ApiError(404, 'اتاق پیدا نشد یا ظرفیت آن تکمیل است')
            return {'ok': True, 'room': result.get('room', {}),
                    'players': result.get('players', [])}
        self.run_api(action)
