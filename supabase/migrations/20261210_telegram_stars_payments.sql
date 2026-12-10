-- Telegram Stars wallet top-up invoices. Preview branch migration; apply only to isolated preview DB.
create table if not exists public.telegram_star_invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  telegram_user_id bigint not null,
  payload text not null unique,
  amount_stars integer not null check (amount_stars between 1 and 100000),
  currency text not null default 'XTR' check (currency = 'XTR'),
  status text not null default 'pending' check (status in ('pending','paid','failed','expired')),
  telegram_payment_charge_id text unique,
  provider_payment_charge_id text,
  telegram_update_id bigint unique,
  telegram_invoice_message_id bigint,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  paid_at timestamptz,
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists telegram_star_invoices_user_created_idx
  on public.telegram_star_invoices(user_id, created_at desc);
alter table public.telegram_star_invoices enable row level security;
revoke all on public.telegram_star_invoices from public, anon, authenticated;
grant select, insert, update on public.telegram_star_invoices to service_role;

create or replace function public.finalize_telegram_star_payment(
  p_payload text,
  p_telegram_user_id bigint,
  p_amount_stars integer,
  p_currency text,
  p_telegram_payment_charge_id text,
  p_provider_payment_charge_id text,
  p_telegram_update_id bigint
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.telegram_star_invoices%rowtype;
  v_balance bigint;
begin
  if coalesce(p_payload,'') = '' or coalesce(p_telegram_payment_charge_id,'') = ''
     or p_amount_stars <= 0 or p_currency <> 'XTR' then
    raise exception 'invalid payment payload';
  end if;

  select * into v_invoice
  from public.telegram_star_invoices
  where payload = p_payload
  for update;

  if not found then raise exception 'invoice not found'; end if;
  if v_invoice.telegram_user_id <> p_telegram_user_id then
    raise exception 'telegram user mismatch';
  end if;
  if v_invoice.amount_stars <> p_amount_stars or v_invoice.currency <> p_currency then
    raise exception 'payment amount or currency mismatch';
  end if;

  if v_invoice.status = 'paid' then
    if v_invoice.telegram_payment_charge_id = p_telegram_payment_charge_id then
      return jsonb_build_object('ok', true, 'already_processed', true);
    end if;
    raise exception 'invoice already paid with another charge';
  end if;

  if v_invoice.status <> 'pending' or v_invoice.expires_at < now() then
    raise exception 'invoice is not payable';
  end if;

  update public.wallets
  set balance = balance + p_amount_stars,
      total_deposited = total_deposited + p_amount_stars,
      updated_at = now()
  where user_id = v_invoice.user_id
  returning balance into v_balance;

  if not found then
    insert into public.wallets(user_id, balance, total_deposited)
    values (v_invoice.user_id, p_amount_stars, p_amount_stars)
    returning balance into v_balance;
  end if;

  insert into public.wallet_transactions(
    user_id, type, amount, status, reference, description, metadata
  ) values (
    v_invoice.user_id, 'deposit'::public.transaction_type, p_amount_stars,
    'completed'::public.payment_status,
    'telegram-stars:' || p_telegram_payment_charge_id,
    'شارژ کیف پول با Telegram Stars',
    jsonb_build_object(
      'invoice_id', v_invoice.id,
      'payload', p_payload,
      'currency', p_currency,
      'telegram_payment_charge_id', p_telegram_payment_charge_id,
      'provider_payment_charge_id', nullif(p_provider_payment_charge_id,''),
      'telegram_update_id', p_telegram_update_id
    )
  );

  update public.telegram_star_invoices
  set status='paid',
      telegram_payment_charge_id=p_telegram_payment_charge_id,
      provider_payment_charge_id=nullif(p_provider_payment_charge_id,''),
      telegram_update_id=p_telegram_update_id,
      paid_at=now()
  where id=v_invoice.id;

  return jsonb_build_object('ok', true, 'already_processed', false, 'balance', v_balance);
end;
$$;
revoke all on function public.finalize_telegram_star_payment(text,bigint,integer,text,text,text,bigint) from public, anon, authenticated;
grant execute on function public.finalize_telegram_star_payment(text,bigint,integer,text,text,text,bigint) to service_role;
