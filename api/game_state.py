import re
from _common import Handler, authenticated_user, sb_request, ApiError

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()
            user = authenticated_user(body)
            code = str(body.get('code') or '').strip().upper()
            if not re.fullmatch(r"[A-Z0-9]{4,12}", code):
                raise ApiError(400, 'کد اتاق معتبر نیست')
            result = sb_request('rpc/get_mafia_game_state', 'POST',
                                {'p_user_id': user['id'], 'p_code': code})
            if not result:
                raise ApiError(404, 'وضعیت بازی پیدا نشد')
            room_rows = sb_request('rooms?select=code,settings,capacity,visibility&code=eq.' + code + '&limit=1') or []
            if room_rows:
                result.setdefault('room', {}).update({
                    'settings': room_rows[0].get('settings') or {},
                    'capacity': room_rows[0].get('capacity'),
                    'visibility': room_rows[0].get('visibility')
                })
            players = result.get('players', []) or []
            ids = [str(p.get('user_id')) for p in players if p.get('user_id')]
            if ids:
                safe_ids = ','.join(x for x in ids if x.replace('-', '').isalnum())
                profiles = sb_request('users?select=id,photo_url,is_bot&id=in.(' + safe_ids + ')') or []
                profile_map = {str(x.get('id')): x for x in profiles}
                for player in players:
                    profile = profile_map.get(str(player.get('user_id')), {})
                    photo = profile.get('photo_url') or ''
                    player['photo_url'] = photo if photo.startswith('https://') else None
                    player['is_bot'] = bool(profile.get('is_bot'))
            from datetime import datetime, timezone
            result['server_now'] = datetime.now(timezone.utc).isoformat()
            return result
        self.run_api(action)
