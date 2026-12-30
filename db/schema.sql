-- Run once against a fresh Postgres 14+ database.
-- Crave Junction POS v1. No tax fields or tax calculations are used.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  role text not null check (role in ('ADMIN', 'STAFF', 'KITCHEN'))
);
create table if not exists public.login_credentials (
  id serial primary key,
  email text unique not null,
  password text not null, -- Phase 2: hash with bcrypt.
  role text not null check (role in ('ADMIN', 'STAFF', 'KITCHEN')),
  full_name text not null,
  linked_profile_id uuid null references public.profiles(id)
);
create table if not exists public.cafe_tables (
  id serial primary key,
  table_number text unique not null,
  zone text not null check (zone in ('INNER', 'OUTER')),
  status text not null default 'AVAILABLE' check (status in ('AVAILABLE', 'OCCUPIED'))
);
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  phone text unique not null,
  name text,
  total_spent numeric(10,2) not null default 0,
  visit_count integer not null default 0,
  last_visit_at timestamptz not null default now()
);
create table if not exists public.menu_items (
  id serial primary key,
  display_code text unique,
  category text not null,
  name text not null,
  price numeric(10,2) not null check (price >= 0),
  is_available boolean not null default true,
  sort_order integer not null default 0
);
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  table_id integer null references public.cafe_tables(id),
  order_type text not null check (order_type in ('DINE_IN', 'TAKEAWAY')),
  status text not null default 'OPEN' check (status in ('OPEN', 'COMPLETED', 'CANCELLED')),
  opened_by uuid null references public.profiles(id),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint order_table_type_check check (
    (order_type = 'DINE_IN' and table_id is not null) or
    (order_type = 'TAKEAWAY' and table_id is null)
  )
);
create unique index if not exists one_open_dine_in_order_per_table
  on public.orders (table_id) where status = 'OPEN' and order_type = 'DINE_IN';
create unique index if not exists one_open_takeaway_order
  on public.orders (order_type) where status = 'OPEN' and order_type = 'TAKEAWAY';
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id integer not null references public.menu_items(id),
  quantity integer not null check (quantity > 0),
  unit_price numeric(10,2) not null,
  notes text,
  kot_status text not null default 'PENDING' check (kot_status in ('PENDING', 'PREPARING', 'READY', 'SERVED')),
  is_cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists order_items_order_id_idx on public.order_items (order_id);
create index if not exists order_items_kot_status_idx on public.order_items (kot_status);
create index if not exists order_items_is_cancelled_idx on public.order_items (is_cancelled);
create unique index if not exists one_active_line_per_menu_item
  on public.order_items (order_id, menu_item_id) where not is_cancelled;

create or replace function public.set_order_item_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists order_items_set_updated_at on public.order_items;
create trigger order_items_set_updated_at
before update on public.order_items
for each row execute function public.set_order_item_updated_at();

create sequence if not exists public.invoice_seq;
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid unique not null references public.orders(id),
  invoice_number text unique not null,
  customer_id uuid null references public.customers(id),
  subtotal numeric(10,2) not null,
  grand_total numeric(10,2) not null,
  payment_method text not null check (payment_method in ('UPI', 'CASH', 'CARD')),
  billed_at timestamptz not null default now()
);

insert into public.cafe_tables (table_number, zone)
select n::text, case when n <= 7 then 'INNER' else 'OUTER' end
from generate_series(1, 13) as n
on conflict (table_number) do nothing;
insert into public.menu_items (display_code, category, name, price, sort_order) values
  ('B01', 'Burger', 'Classic OG Burger', 90.00, 1), ('B02', 'Burger', 'Mexican King Burger', 120.00, 2),
  ('B03', 'Burger', 'Mexican Salsa Burger', 110.00, 3), ('B04', 'Burger', 'Grilled Paneer Burger', 130.00, 4),
  ('B05', 'Burger', 'Double Tikki Burger', 150.00, 5), ('M01', 'Mojito', 'Blue Lagoon Mojito', 150.00, 1),
  ('M02', 'Mojito', 'Virgin Mojito', 130.00, 2), ('M03', 'Mojito', 'Watermelon Mojito', 140.00, 3),
  ('P01', 'Pizza', 'Margherita Pizza', 180.00, 1), ('CC01', 'Cold Coffee', 'Classic Cold Coffee', 120.00, 1),
  ('F01', 'Fries', 'Salted Fries', 90.00, 1), ('GB01', 'Garlic Bread', 'Cheese Garlic Bread', 130.00, 1),
  ('S01', 'Sandwich', 'Mexican King Sandwich', 140.00, 1), ('S02', 'Sandwich', 'Paneer Tikka Sandwich', 150.00, 2),
  ('PA01', 'Pasta', 'Penne Alfredo', 190.00, 1), ('T01', 'Toastie', 'Cheese Toastie', 110.00, 1),
  ('W01', 'Wrap', 'Paneer Tikka Wrap', 150.00, 1), ('OR01', 'Onion Ring', 'Crispy Onion Rings', 100.00, 1),
  ('D01', 'Dessert', 'Sizzling Brownie', 180.00, 1), ('SH01', 'Shake', 'Chocolate Shake', 160.00, 1),
  ('BN01', 'Bun', 'Maska Bun', 50.00, 1), ('CH01', 'Chai', 'Masala Chai', 40.00, 1),
  ('MG01', 'Maggie', 'Plain Maggie', 70.00, 1), ('MG02', 'Maggie', 'Cheese Maggie', 90.00, 2),
  ('MO01', 'Momos', 'Steam Momos', 80.00, 1)
on conflict (display_code) do nothing;

-- CHANGE THESE IN PRODUCTION. These convenience credentials are plain text for v1 only.
insert into public.login_credentials (email, password, role, full_name) values
  ('staff1@cravejunction', 'staff1', 'STAFF', 'Staff 1'),
  ('staff2@cravejunction', 'staff2', 'STAFF', 'Staff 2'),
  ('kitchen@cravejunction', 'kitchen@cravejunction', 'KITCHEN', 'Kitchen'),
  ('kapil@cravejunction', 'Kapil811', 'ADMIN', 'Kapil'),
  ('Apit@cravejunction', 'Arpit123', 'ADMIN', 'Arpit'),
  ('Krishna@cravejunction', 'Krishna123', 'ADMIN', 'Krishna')
on conflict (email) do nothing;

create or replace function public.start_order(p_order_type text, p_table_id integer default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_order_id uuid;
begin
  if p_order_type not in ('DINE_IN', 'TAKEAWAY') then raise exception 'Invalid order type'; end if;
  if (p_order_type = 'DINE_IN' and p_table_id is null) or (p_order_type = 'TAKEAWAY' and p_table_id is not null) then
    raise exception 'Table selection does not match order type';
  end if;
  if p_order_type = 'DINE_IN' then
    insert into public.orders (table_id, order_type) values (p_table_id, p_order_type)
    on conflict (table_id) where status = 'OPEN' and order_type = 'DINE_IN' do nothing returning id into v_order_id;
    if v_order_id is null then
      select id into v_order_id from public.orders where table_id = p_table_id and status = 'OPEN' and order_type = 'DINE_IN';
    end if;
    update public.cafe_tables set status = 'OCCUPIED' where id = p_table_id;
  else
    insert into public.orders (table_id, order_type) values (null, p_order_type)
    on conflict (order_type) where status = 'OPEN' and order_type = 'TAKEAWAY' do nothing returning id into v_order_id;
    if v_order_id is null then
      select id into v_order_id from public.orders where order_type = 'TAKEAWAY' and status = 'OPEN';
    end if;
  end if;
  return v_order_id;
end;
$$;

create or replace function public.add_order_item(p_order_id uuid, p_menu_item_id integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_item_id uuid; v_price numeric(10,2);
begin
  if not exists (select 1 from public.orders where id = p_order_id and status = 'OPEN') then raise exception 'Order is not open'; end if;
  select price into v_price from public.menu_items where id = p_menu_item_id and is_available = true;
  if v_price is null then raise exception 'Menu item is unavailable'; end if;
  insert into public.order_items (order_id, menu_item_id, quantity, unit_price) values (p_order_id, p_menu_item_id, 1, v_price)
  on conflict (order_id, menu_item_id) where not is_cancelled
  do update set quantity = public.order_items.quantity + 1 returning id into v_item_id;
  return v_item_id;
end;
$$;

create or replace function public.finalize_order_and_bill(
  p_order_id uuid, p_payment_method text, p_customer_phone text default null, p_customer_name text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype; v_subtotal numeric(10,2); v_customer_id uuid;
  v_invoice_id uuid; v_invoice_number text;
begin
  if p_payment_method not in ('UPI', 'CASH', 'CARD') then raise exception 'Invalid payment method'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'OPEN' then raise exception 'Order is not open'; end if;
  select coalesce(sum(quantity * unit_price), 0)::numeric(10,2) into v_subtotal
    from public.order_items where order_id = p_order_id and not is_cancelled;
  if v_subtotal <= 0 then raise exception 'Cannot bill an empty order'; end if;
  if nullif(trim(p_customer_phone), '') is not null then
    insert into public.customers (phone, name, total_spent, visit_count, last_visit_at)
    values (trim(p_customer_phone), nullif(trim(p_customer_name), ''), v_subtotal, 1, now())
    on conflict (phone) do update set
      total_spent = public.customers.total_spent + excluded.total_spent,
      visit_count = public.customers.visit_count + 1,
      last_visit_at = now(),
      name = coalesce(nullif(trim(public.customers.name), ''), excluded.name)
    returning id into v_customer_id;
  end if;
  v_invoice_number := 'INV-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.invoice_seq')::text, 4, '0');
  insert into public.invoices (order_id, invoice_number, customer_id, subtotal, grand_total, payment_method)
  values (p_order_id, v_invoice_number, v_customer_id, v_subtotal, v_subtotal, p_payment_method) returning id into v_invoice_id;
  update public.orders set status = 'COMPLETED', closed_at = now() where id = p_order_id;
  update public.order_items set kot_status = 'SERVED' where order_id = p_order_id and not is_cancelled;
  if v_order.table_id is not null then update public.cafe_tables set status = 'AVAILABLE' where id = v_order.table_id; end if;
  -- TODO Phase 2: stock deduction via menu_recipes.
  return v_invoice_id;
end;
$$;
