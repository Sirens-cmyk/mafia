from _common import Handler, authenticated_user, sb_request, ApiError

class handler(Handler):
    def do_POST(self):
        def action():
            body = self.json_body()
            user = authenticated_user(body)
            code = str(body.get("code") or "").strip().upper()
            operation = str(body.get("action") or "").strip().lower()
            if not code or len(code) > 12:
                raise ApiError(400, "کد اتاق معتبر نیست")
            if operation not in ("cancel", "terminate", "archive"):
                raise ApiError(400, "عملیات اتاق نامعتبر است")
            result = sb_request("rpc/host_manage_mafia_room", "POST", {
                "p_user_id": user["id"], "p_code": code, "p_action": operation
            })
            return result or {"ok": True}
        self.run_api(action)
