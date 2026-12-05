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
            if operation == "skin":
                skin = str(body.get("skin") or "").strip().lower()
                if skin not in ("classic", "modern", "detective"):
                    raise ApiError(400, "پوسته اتاق نامعتبر است")
                rows = sb_request(
                    "rooms?select=id,host_user_id,settings,code&code=eq." + code + "&limit=1"
                )
                if not rows:
                    raise ApiError(404, "اتاق پیدا نشد")
                room = rows[0]
                if str(room.get("host_user_id")) != str(user.get("id")):
                    raise ApiError(403, "فقط میزبان می‌تواند پوسته اتاق را تغییر دهد")
                settings = room.get("settings") or {}
                if not isinstance(settings, dict):
                    settings = {}
                settings["table_skin"] = skin
                sb_request(
                    "rooms?id=eq." + str(room["id"]), "PATCH",
                    {"settings": settings}, prefer="return=minimal"
                )
                return {"ok": True, "skin": skin}
            if operation not in ("cancel", "terminate", "archive"):
                raise ApiError(400, "عملیات اتاق نامعتبر است")
            result = sb_request("rpc/host_manage_mafia_room", "POST", {
                "p_user_id": user["id"], "p_code": code, "p_action": operation
            })
            return result or {"ok": True}
        self.run_api(action)
