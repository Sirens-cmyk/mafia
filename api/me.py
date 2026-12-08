from _common import Handler, authenticated_user, sb_request, ApiError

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
