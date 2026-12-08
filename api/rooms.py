from _common import Handler, authenticated_user, sb_request, ApiError

class handler(Handler):
    def do_GET(self):
        def action():
            if 'catalog=1' in self.path:
                items = sb_request(
                    "shop_items?select=id,name,description,category,image_url,price_stars"
                    "&is_active=eq.true&order=price_stars.asc"
                ) or []
                return {'ok': True, 'items': items}
            # Lazy cleanup: never let cleanup failure block the public room list.
            try:
                sb_request("rpc/cleanup_stale_mafia_rooms", "POST", {"p_inactive_hours": 24})
            except ApiError as exc:
                print("ROOM_CLEANUP_WARNING", str(exc), flush=True)
            rows = sb_request(
                "rooms?select=id,code,settings,capacity,visibility,status,phase,"
                "entry_fee,prize_pool,created_at,room_players(count)"
                "&visibility=eq.public&status=eq.waiting&archived_at=is.null&order=created_at.desc&limit=30"
            )
            rooms = []
            for row in rows or []:
                count = row.pop('room_players', []) or []
                row['player_count'] = count[0].get('count', 0) if count else 0
                rooms.append(row)
            return {'ok': True, 'rooms': rooms}
        self.run_api(action)

    def do_POST(self):
        def action():
            body = self.json_body()
            user = authenticated_user(body)
            try:
                capacity = int(body.get('capacity', 6))
                fee = int(body.get('entry_fee', 0))
            except (TypeError, ValueError):
                raise ApiError(400, 'ظرفیت یا ورودی نامعتبر است')
            if capacity != 6 or fee != 0:
                raise ApiError(400, 'فعلاً فقط اتاق ۶ نفره رایگان فعال است؛ اتاق پولی پس از اتصال پرداخت امن فعال می‌شود')
            visibility = body.get('visibility', 'public')
            if visibility not in ('public', 'private'):
                raise ApiError(400, 'نوع اتاق نامعتبر است')
            name = str(body.get('name') or 'میز مافیا').strip()[:40] or 'میز مافیا'
            result = sb_request(
                'rpc/create_free_room', 'POST',
                {'p_user_id': user['id'], 'p_capacity': 6,
                 'p_visibility': visibility, 'p_name': name}
            )
            if not result:
                raise ApiError(500, 'ساخت اتاق انجام نشد')
            return {'ok': True, 'room': result.get('room', result),
                    'players': result.get('players', [])}
        self.run_api(action)
