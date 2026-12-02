from _common import Handler, authenticated_user, sb_request, ApiError

class handler(Handler):
    def do_POST(self):
        def action():
            body=self.json_body()
            user=authenticated_user(body)
            code=str(body.get("code") or "").strip().upper()
            action_type=str(body.get("action") or "")
            target=body.get("target_user_id")
            if not code or len(code)>12 or not target:
                raise ApiError(400,"اطلاعات اقدام ناقص است")
            result=sb_request("rpc/submit_mafia_action","POST",{
                "p_user_id":user["id"],"p_code":code,
                "p_action":action_type,"p_target_user_id":target
            })
            return result or {"ok":True}
        self.run_api(action)
