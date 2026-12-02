# نتیجه تطبیق ساختار دیتابیس — Mafia Pro

این نسخه با خروجی CSV ارسالی Supabase در تاریخ 2026-12-03 تطبیق داده شده است.

## تطبیق‌های تأییدشده
- `rooms.phase` از نوع enum به نام `room_phase` است و مقادیر `waiting`, `role_reveal`, `night`, `day`, `voting`, `finished` را دارد.
- `rooms.status` از نوع enum به نام `room_status` است و مقدار `finished` را می‌پذیرد.
- `room_players.status` از نوع enum به نام `player_status` است و مقادیر `alive`, `dead`, `left` را دارد.
- ستون‌های استفاده‌شده در `mafia_game_state`, `room_players`, `rooms`, `users`, `mafia_game_actions`, `mafia_game_events`, `game_results` در گزارش وجود دارند.
- دنباله `mafia_bot_tg_id_seq` در گزارش وجود دارد.

## اصلاحات نسبت به SQL قبلی
- فاز نهایی بازی از `ended` به `finished` تغییر کرد تا با enum اتاق سازگار باشد.
- هنگام پایان بازی، `rooms.phase` و `rooms.status` نیز به `finished` تغییر می‌کنند و `finished_at` ثبت می‌شود.
- هنگام حذف بازیکن، هم `is_alive=false` و هم `status='dead'` ثبت می‌شود.
- رابط کاربری نیز فاز نهایی `finished` را می‌شناسد.

## محدودیت اعتبارسنجی
این SQL از نظر نام ستون‌ها و مقادیر enum با خروجی ارسالی تطبیق داده شده، اما روی دیتابیس واقعی اجرا نشده و هنوز تست یکپارچه عملیاتی نشده است. ابتدا فقط روی Supabase آزمایشی اجرا شود. منطق پرداخت، کیف پول، برداشت و جایزه پولی در این مهاجرت وجود ندارد.
