-- The Dagger's Ball: run this once in Supabase > SQL Editor.
-- 60 seats: 5 districts x 12. Guests are seated at random once payment is confirmed.

create table if not exists public.orders (
  id          uuid primary key default gen_random_uuid(),
  reference   text not null unique,
  buyer_name  text not null,
  email       text not null,
  phone       text not null,
  guests      jsonb not null,
  quantity    int  not null check (quantity between 1 and 6),
  amount_kobo int  not null check (amount_kobo > 0),
  -- pending: seats held until expires_at. paid: seated. oversold: paid after the hold lapsed and no seats remained (refund needed).
  status      text not null default 'pending' check (status in ('pending', 'paid', 'oversold')),
  expires_at  timestamptz not null,
  paid_at     timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.tickets (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id),
  code          text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  guest_name    text not null,
  district      int  not null check (district between 1 and 5),
  seat          int  not null check (seat between 1 and 12),
  checked_in_at timestamptz,
  unique (district, seat)
);

-- No policies on purpose: only the server's secret key can read or write.
alter table public.orders  enable row level security;
alter table public.tickets enable row level security;

-- Seats neither sold nor held by someone else's live checkout.
create or replace function public.free_seats(p_except uuid default null)
returns int language sql set search_path = public as $$
  select 60
    - (select count(*)::int from tickets)
    - (select coalesce(sum(quantity), 0)::int from orders
        where status = 'pending' and expires_at > now()
          and (p_except is null or id <> p_except));
$$;

create or replace function public.availability()
returns jsonb language sql set search_path = public as $$
  select jsonb_build_object(
    'left', greatest(free_seats(), 0),
    'districts', (select jsonb_agg((select count(*) from tickets t where t.district = d) order by d)
                    from generate_series(1, 5) d));
$$;

create or replace function public.create_order(
  p_reference text, p_name text, p_email text, p_phone text,
  p_guests jsonb, p_unit_kobo int, p_hold_minutes int)
returns jsonb language plpgsql set search_path = public as $$
declare
  v_qty  int := jsonb_array_length(p_guests);
  v_left int;
begin
  perform pg_advisory_xact_lock(26122026);  -- one seat decision at a time

  -- A fresh attempt by the same buyer replaces their earlier hold.
  update orders set expires_at = now()
   where email = p_email and status = 'pending' and expires_at > now();

  v_left := free_seats();
  if v_qty > v_left then
    return jsonb_build_object('ok', false, 'left', greatest(v_left, 0));
  end if;

  insert into orders (reference, buyer_name, email, phone, guests, quantity, amount_kobo, expires_at)
  values (p_reference, p_name, p_email, p_phone, p_guests, v_qty, v_qty * p_unit_kobo,
          now() + make_interval(mins => p_hold_minutes));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.release_order(p_reference text)
returns void language sql set search_path = public as $$
  update orders set expires_at = now() where reference = p_reference and status = 'pending';
$$;

-- Safe to call repeatedly: the webhook and the ticket page both call it.
create or replace function public.confirm_order(p_reference text, p_amount_kobo int)
returns jsonb language plpgsql set search_path = public as $$
declare
  v_order orders%rowtype;
  v_guest text;
  v_district int;
  v_seat int;
begin
  perform pg_advisory_xact_lock(26122026);

  select * into v_order from orders where reference = p_reference for update;
  if not found then
    return jsonb_build_object('state', 'not_found', 'fresh', false);
  end if;
  if v_order.status <> 'pending' then
    return jsonb_build_object('state', v_order.status, 'fresh', false);
  end if;
  if p_amount_kobo <> v_order.amount_kobo then
    return jsonb_build_object('state', 'amount_mismatch', 'fresh', false);
  end if;

  if v_order.quantity > free_seats(v_order.id) then
    update orders set status = 'oversold', paid_at = now() where id = v_order.id;
    return jsonb_build_object('state', 'oversold', 'fresh', true);
  end if;

  for v_guest in select value from jsonb_array_elements_text(v_order.guests) loop
    -- Random free seat, spreading one buyer's guests across districts.
    select d, s into v_district, v_seat
      from generate_series(1, 5) d cross join generate_series(1, 12) s
     where not exists (select 1 from tickets t where t.district = d and t.seat = s)
     order by (select count(*) from tickets t where t.order_id = v_order.id and t.district = d), random()
     limit 1;
    insert into tickets (order_id, guest_name, district, seat)
    values (v_order.id, v_guest, v_district, v_seat);
  end loop;

  update orders set status = 'paid', paid_at = now() where id = v_order.id;
  return jsonb_build_object('state', 'paid', 'fresh', true);
end $$;

create or replace function public.view_order(p_reference text)
returns jsonb language sql set search_path = public as $$
  select jsonb_build_object(
    'status', o.status, 'buyer', o.buyer_name, 'email', o.email, 'phone', o.phone,
    'tickets', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', t.code, 'name', t.guest_name, 'district', t.district, 'seat', t.seat)
             order by t.district, t.seat)
        from tickets t where t.order_id = o.id), '[]'::jsonb))
  from orders o where o.reference = p_reference;
$$;

-- One guest's own ticket, for the link a buyer forwards to them.
create or replace function public.view_ticket(p_code text)
returns jsonb language sql set search_path = public as $$
  select jsonb_build_object('status', 'paid',
    'tickets', jsonb_build_array(jsonb_build_object('code', t.code, 'name', t.guest_name, 'district', t.district, 'seat', t.seat)))
  from tickets t where t.code = upper(trim(p_code));
$$;

-- Lost ticket: paid orders matching both the email and the last 10 digits of the phone number.
create or replace function public.find_orders(p_email text, p_phone10 text)
returns jsonb language sql set search_path = public as $$
  select coalesce(jsonb_agg(reference order by created_at desc), '[]'::jsonb) from orders
   where status = 'paid' and lower(email) = lower(trim(p_email))
     and right(regexp_replace(phone, '\D', '', 'g'), 10) = p_phone10;
$$;

-- p_admit = false only looks the ticket up. "already" means it was used before this call.
create or replace function public.door_check(p_code text, p_admit boolean)
returns jsonb language plpgsql set search_path = public as $$
declare v tickets%rowtype;
begin
  select * into v from tickets where code = upper(trim(p_code)) for update;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  if p_admit and v.checked_in_at is null then
    update tickets set checked_in_at = now() where id = v.id;
  end if;
  return jsonb_build_object('found', true, 'name', v.guest_name, 'district', v.district,
    'seat', v.seat, 'already', v.checked_in_at is not null, 'at', v.checked_in_at);
end $$;

-- Attempt counter: limits PIN guesses, checkouts and ticket searches per device.
create table if not exists public.attempts (key text not null, at timestamptz not null default now());
create index if not exists attempts_key_at on public.attempts (key, at);
alter table public.attempts enable row level security;

-- True while fewer than p_limit attempts were made in the window. With p_record, also counts this one.
create or replace function public.attempt(p_key text, p_limit int, p_window_seconds int, p_record boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform pg_advisory_xact_lock(1, hashtext(p_key));
  if random() < 0.05 then delete from attempts where at < now() - interval '1 day'; end if;
  select count(*) into n from attempts where key = p_key and at > now() - make_interval(secs => p_window_seconds);
  if n >= p_limit then return false; end if;
  if p_record then insert into attempts (key) values (p_key); end if;
  return true;
end $$;

-- Takes back the newest attempt for a key, used when the PIN turns out to be right.
create or replace function public.forget_attempt(p_key text)
returns void language sql security definer set search_path = public as $$
  delete from attempts where ctid = (select ctid from attempts where key = p_key order by at desc limit 1);
$$;

-- Nothing outside the server may touch the tables directly, even if a policy is added by mistake.
revoke all on public.orders, public.tickets, public.attempts from anon, authenticated;

-- Functions are callable by the public by default in Supabase. Lock them to the server.
revoke execute on function public.attempt(text, int, int, boolean) from public, anon, authenticated;
revoke execute on function public.forget_attempt(text) from public, anon, authenticated;
revoke execute on function public.free_seats(uuid) from public, anon, authenticated;
revoke execute on function public.availability() from public, anon, authenticated;
revoke execute on function public.create_order(text, text, text, text, jsonb, int, int) from public, anon, authenticated;
revoke execute on function public.release_order(text) from public, anon, authenticated;
revoke execute on function public.confirm_order(text, int) from public, anon, authenticated;
revoke execute on function public.view_order(text) from public, anon, authenticated;
revoke execute on function public.door_check(text, boolean) from public, anon, authenticated;
revoke execute on function public.view_ticket(text) from public, anon, authenticated;
revoke execute on function public.find_orders(text, text) from public, anon, authenticated;

grant select, insert, update on public.orders, public.tickets to service_role;
grant execute on function public.free_seats(uuid) to service_role;
grant execute on function public.availability() to service_role;
grant execute on function public.create_order(text, text, text, text, jsonb, int, int) to service_role;
grant execute on function public.release_order(text) to service_role;
grant execute on function public.confirm_order(text, int) to service_role;
grant execute on function public.view_order(text) to service_role;
grant execute on function public.door_check(text, boolean) to service_role;
grant execute on function public.view_ticket(text) to service_role;
grant execute on function public.find_orders(text, text) to service_role;
grant select, insert, delete on public.attempts to service_role;
grant execute on function public.attempt(text, int, int, boolean) to service_role;
grant execute on function public.forget_attempt(text) to service_role;
