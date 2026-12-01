from _common import Handler, authenticated_user, sb_request

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()
            user = authenticated_user(body)
            wallet = sb_request('wallets?user_id=eq.' + user['id'] + '&select=balance,total_deposited,total_spent,total_earned')
            return {'ok': True, 'user': user, 'wallet': wallet[0] if wallet else {'balance': 0}}
        self.run_api(action)
