from _common import Handler, sb_request

class handler(Handler):
    def do_GET(self):
        def action():
            # Public, read-only catalog: guests may browse cosmetics.
            items = sb_request(
                "shop_items?select=id,name,description,category,image_url,price_stars"
                "&is_active=eq.true&order=price_stars.asc"
            ) or []
            return {"ok": True, "items": items}
        self.run_api(action)
