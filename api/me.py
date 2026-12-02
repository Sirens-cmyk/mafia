from _common import Handler, authenticated_user, sb_request

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()
            user = authenticated_user(body)
            wallet = sb_request(
                'wallets?user_id=eq.' + str(user['id']) +
                '&select=balance,total_deposited,total_spent,total_earned'
            )
            safe_user = {
                'full_name': user.get('full_name'),
                'username': user.get('username'),
                'photo_url': user.get('photo_url'),
                'xp': user.get('xp', 0),
                'level': user.get('level', 1),
                'wins': user.get('wins', 0),
                'losses': user.get('losses', 0),
                'games_played': user.get('games_played', 0),
            }
            return {'ok': True, 'user': safe_user,
                    'wallet': wallet[0] if wallet else {'balance': 0}}
        self.run_api(action)
