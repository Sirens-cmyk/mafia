from _common import Handler, authenticated_user, sb_request, ApiError
from bot_engine.brain import decide, public_line
from urllib.parse import quote

def rows(path):
    return sb_request(path,"GET") or []

class handler(Handler):
    def do_POST(self):
        def action():
            body=self.json_body()
            host=authenticated_user(body)
            code=str(body.get("code") or "").strip().upper()
            if not code or len(code)>12: raise ApiError(400,"کد اتاق معتبر نیست")
            rooms=rows("rooms?code=eq."+quote(code)+"&select=id,code,host_user_id,capacity,entry_fee")
            if not rooms: raise ApiError(404,"اتاق پیدا نشد")
            room=rooms[0]
            if room["host_user_id"]!=host["id"]: raise ApiError(403,"فقط میزبان می‌تواند نوبت ربات‌ها را اجرا کند")
            if room["capacity"]!=6 or room["entry_fee"]!=0: raise ApiError(403,"ربات فقط در اتاق رایگان ۶ نفره مجاز است")
            states=rows("mafia_game_state?room_id=eq."+room["id"]+"&select=phase,round_number,winner")
            if not states or states[0].get("winner"): raise ApiError(409,"بازی فعال نیست")
            state=states[0]; phase=state["phase"]
            if phase not in ("night","voting"): return {"ok":True,"processed":0,"phase":phase}
            seats=rows("room_players?room_id=eq."+room["id"]+"&select=user_id,role,team,status,is_alive,seat_number,sniper_bullet_left")
            ids=[p["user_id"] for p in seats]
            if not ids: return {"ok":True,"processed":0}
            in_ids="in.("+",".join(ids)+")"
            users=rows("users?id="+in_ids+"&select=id,full_name,is_bot")
            um={u["id"]:u for u in users}
            bot_seats=[p for p in seats if um.get(p["user_id"],{}).get("is_bot") and p.get("status")=="alive" and p.get("is_alive",True)]
            if not bot_seats: return {"ok":True,"processed":0}
            profiles=rows("mafia_bot_profiles?user_id="+ "in.("+",".join(p["user_id"] for p in bot_seats)+")"+"&select=user_id,personality,skill_level")
            pm={p["user_id"]:p for p in profiles}
            actions=rows("mafia_game_actions?room_id=eq."+room["id"]+"&round_number=eq."+str(state["round_number"])+"&select=actor_user_id,target_user_id,action_type,phase")
            events=rows("mafia_game_events?room_id=eq."+room["id"]+"&round_number=eq."+str(state["round_number"])+"&visibility=eq.public&select=event_type,message,recipient_user_id")
            processed=[]
            for bot in bot_seats:
                uid=bot["user_id"]
                action_type="vote" if phase=="voting" else {
                    "godfather":"mafia_kill","mafia":"mafia_kill","doctor":"doctor_save",
                    "detective":"detective_check","sniper":"sniper_shoot"
                }.get(bot.get("role"))
                if not action_type: continue
                if any(a.get("actor_user_id")==uid and a.get("action_type")==action_type and a.get("phase")==phase for a in actions):
                    continue
                profile=pm.get(uid,{"personality":"analyst","skill_level":2})
                # Public player view deliberately omits other players' secret role/team.
                view=[]
                for p in seats:
                    u=um.get(p["user_id"],{})
                    view.append({"user_id":p["user_id"],"full_name":u.get("full_name","بازیکن"),
                      "is_alive":p.get("status")=="alive" and p.get("is_alive",True),
                      "team":"mafia" if bot.get("team")=="mafia" and p.get("team")=="mafia" else None,
                      "previously_targeted_by_me":any(a.get("actor_user_id")==uid and a.get("target_user_id")==p["user_id"] for a in actions)})
                me={"user_id":uid,"role":bot.get("role"),"team":bot.get("team"),"is_alive":True,
                    "personality":profile.get("personality","analyst"),"skill_level":profile.get("skill_level",2),
                    "sniper_bullet_left":bot.get("sniper_bullet_left",True)}
                snapshot={"room_id":room["id"],"phase":phase,"round_number":state["round_number"],
                  "players":view,"public_actions":[a for a in actions if a.get("action_type")=="vote"],
                  "private_actions":[a for a in actions if a.get("actor_user_id")==uid],
                  "public_events":events}
                decision=decide(snapshot,me)
                target=decision.get("target_user_id")
                if not target or decision.get("action")=="wait": continue
                if target==uid or target not in ids: continue
                # Server-side RPC performs role, phase, alive and duplicate validation.
                try:
                    sb_request("rpc/submit_mafia_action","POST",{
                      "p_user_id":uid,"p_code":code,"p_action":decision["action"],"p_target_user_id":target
                    })
                    # Public discussion is allowed only in voting; never leak night activity.
                    if phase == "voting":
                        target_name=um.get(target,{}).get("full_name","بازیکن")
                        sb_request("mafia_game_events","POST",[{
                          "room_id":room["id"],"round_number":state["round_number"],
                          "event_type":"bot_speech","message":public_line(profile.get("personality","analyst"),target_name),
                          "visibility":"public"
                        }],"return=minimal")
                    processed.append({"bot":um.get(uid,{}).get("full_name","ربات"),"action":decision["action"]})
                except ApiError:
                    continue
            return {"ok":True,"phase":phase,"round_number":state["round_number"],"processed":len(processed),"actions":processed}
        self.run_api(action)
