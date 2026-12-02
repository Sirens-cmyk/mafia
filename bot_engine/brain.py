"""Private-information-aware decision engine for six-player Mafia."""
from __future__ import annotations
from collections import defaultdict
import hashlib

MAFIA_ROLES = {"godfather", "mafia"}

def _unit(seed):
    return int.from_bytes(hashlib.sha256(seed.encode()).digest()[:8], "big") / 2**64

def _alive(snapshot):
    return [p for p in snapshot.get("players", []) if p.get("is_alive")]

def _suspicion(snapshot, me_id):
    scores = defaultdict(float)
    votes_by_actor = {}
    for a in snapshot.get("public_actions", []):
        if a.get("action_type") != "vote":
            continue
        actor, target = str(a.get("actor_user_id")), str(a.get("target_user_id"))
        if target:
            scores[target] += 0.25
            if actor in votes_by_actor and votes_by_actor[actor] != target:
                scores[target] += 0.10
            votes_by_actor[actor] = target
    for e in snapshot.get("public_events", []):
        target = str(e.get("recipient_user_id") or "")
        if target and e.get("event_type") == "accusation":
            scores[target] += 0.2
    return scores

def choose_target(snapshot, me, candidates, purpose):
    candidates = list(candidates)
    if not candidates:
        return None
    me_id = str(me["user_id"])
    personality = me.get("personality", "analyst")
    skill = max(1, min(3, int(me.get("skill_level", 2))))
    suspicion = _suspicion(snapshot, me_id)
    ranked = []
    for p in candidates:
        pid = str(p["user_id"])
        evidence = suspicion.get(pid, 0.0)
        seed = f'{snapshot.get("room_id")}:{snapshot.get("round_number")}:{me_id}:{pid}:{purpose}:{personality}'
        jitter = (_unit(seed) - 0.5) * (0.34 if skill == 1 else 0.20 if skill == 2 else 0.10)
        factor = {"analyst":1.35,"aggressive":0.8,"cautious":0.65,"social":0.9,"deceptive":0.95}.get(personality,1)
        score = evidence * factor * (0.7 + 0.18*skill) + jitter
        if personality == "aggressive": score += 0.08
        if personality == "cautious" and p.get("previously_targeted_by_me"): score -= 0.25
        ranked.append((score,p))
    ranked.sort(key=lambda x:x[0], reverse=True)
    # Low-skill bots can make a plausible but imperfect choice.
    if skill == 1 and len(ranked)>1:
        idx = min(int(_unit(f'{me_id}:{snapshot.get("round_number")}:mistake')*3),len(ranked)-1)
        return ranked[idx][1]
    return ranked[0][1]

def decide(snapshot, me):
    if not me.get("is_alive", True):
        return {"action":"wait","reason":"eliminated"}
    phase, role = snapshot.get("phase"), me.get("role")
    me_id = str(me["user_id"])
    alive = _alive(snapshot)
    others = [p for p in alive if str(p["user_id"]) != me_id]
    if phase == "night":
        if role in MAFIA_ROLES:
            # Mafia may see only their own teammates' identities.
            targets = [p for p in others if p.get("team") != "mafia"]
            t = choose_target(snapshot,me,targets,"mafia_kill")
            return {"action":"mafia_kill","target_user_id":t["user_id"]} if t else {"action":"wait"}
        if role == "doctor":
            t = choose_target(snapshot,me,others,"doctor_save")
            return {"action":"doctor_save","target_user_id":t["user_id"]} if t else {"action":"wait"}
        if role == "detective":
            checked = {str(a.get("target_user_id")) for a in snapshot.get("private_actions",[]) if a.get("action_type")=="detective_check" and str(a.get("actor_user_id"))==me_id}
            candidates = [p for p in others if str(p["user_id"]) not in checked]
            t = choose_target(snapshot,me,candidates,"detective_check")
            return {"action":"detective_check","target_user_id":t["user_id"]} if t else {"action":"wait"}
        if role == "sniper" and me.get("sniper_bullet_left",True):
            t = choose_target(snapshot,me,others,"sniper_shoot")
            confidence = _suspicion(snapshot,me_id).get(str(t["user_id"]),0) if t else 0
            threshold = {1:1.2,2:0.75,3:0.4}[max(1,min(3,int(me.get("skill_level",2))))]
            if t and confidence >= threshold:
                return {"action":"sniper_shoot","target_user_id":t["user_id"]}
        return {"action":"wait","reason":"no_ability"}
    if phase in {"day","discussion","voting"}:
        candidates = others
        if me.get("team") == "mafia":
            non_mafia = [p for p in others if p.get("team") != "mafia"]
            candidates = non_mafia or others
        t = choose_target(snapshot,me,candidates,"vote")
        return {"action":"vote","target_user_id":t["user_id"]} if t else {"action":"wait"}
    return {"action":"wait","reason":"phase_not_supported"}

def public_line(personality, target_name):
    name = target_name or "این بازیکن"
    lines = {
      "analyst":f"به نظرم باید رفتار {name} را دقیق‌تر بررسی کنیم.",
      "aggressive":f"من به {name} مشکوکم؛ باید درباره‌اش تصمیم بگیریم.",
      "cautious":f"هنوز مطمئن نیستم، اما {name} برای من سؤال‌برانگیز است.",
      "social":f"دوست دارم نظر بقیه را هم درباره {name} بشنوم.",
      "deceptive":f"شاید بهتر باشد فعلاً حواسمان را روی {name} متمرکز کنیم."
    }
    return lines.get(personality,lines["analyst"])
