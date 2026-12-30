--
-- PostgreSQL database dump
--

\restrict ki86tOJpWbvk2eenXB1GRLvVy81BHtxP0t5MQf3LT8X9evbXJY0sVaHgOHCmchN

-- Dumped from database version 19.0 (Postgres.app)
-- Dumped by pg_dump version 19.0 (Postgres.app)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


--
-- Name: add_order_item(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.add_order_item(p_order_id uuid, p_menu_item_id integer) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_item_id uuid; v_price numeric(10,2);
begin
  if not exists (select 1 from public.orders where id = p_order_id and status = 'OPEN') then raise exception 'Order is not open'; end if;
  select price into v_price from public.menu_items where id = p_menu_item_id and is_available = true;
  if v_price is null then raise exception 'Menu item is unavailable'; end if;
  insert into public.order_items (order_id, menu_item_id, quantity, unit_price) values (p_order_id, p_menu_item_id, 1, v_price)
  on conflict (order_id, menu_item_id) where is_cancelled = false
  do update set quantity = public.order_items.quantity + 1, updated_at = now() returning id into v_item_id;
  return v_item_id;
end;
$$;


--
-- Name: finalize_order_and_bill(uuid, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finalize_order_and_bill(p_order_id uuid, p_payment_method text, p_customer_phone text DEFAULT NULL::text, p_customer_name text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
  update public.order_items set kot_status = 'SERVED', updated_at = now() where order_id = p_order_id and not is_cancelled;
  if v_order.table_id is not null then update public.cafe_tables set status = 'AVAILABLE' where id = v_order.table_id; end if;
  -- TODO Phase 2: stock deduction via menu_recipes.
  return v_invoice_id;
end;
$$;


--
-- Name: set_order_item_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_order_item_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;


--
-- Name: start_order(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.start_order(p_order_type text, p_table_id integer DEFAULT NULL::integer) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: cafe_tables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cafe_tables (
    id integer NOT NULL,
    table_number text NOT NULL,
    zone text NOT NULL,
    status text DEFAULT 'AVAILABLE'::text NOT NULL,
    CONSTRAINT cafe_tables_status_check CHECK ((status = ANY (ARRAY['AVAILABLE'::text, 'OCCUPIED'::text]))),
    CONSTRAINT cafe_tables_zone_check CHECK ((zone = ANY (ARRAY['INNER'::text, 'OUTER'::text])))
);


--
-- Name: cafe_tables_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cafe_tables_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cafe_tables_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cafe_tables_id_seq OWNED BY public.cafe_tables.id;


--
-- Name: customers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    phone text NOT NULL,
    name text,
    total_spent numeric(10,2) DEFAULT 0 NOT NULL,
    visit_count integer DEFAULT 0 NOT NULL,
    last_visit_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: invoice_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.invoice_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    invoice_number text NOT NULL,
    customer_id uuid,
    subtotal numeric(10,2) NOT NULL,
    grand_total numeric(10,2) NOT NULL,
    payment_method text NOT NULL,
    billed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT invoices_payment_method_check CHECK ((payment_method = ANY (ARRAY['UPI'::text, 'CASH'::text, 'CARD'::text])))
);


--
-- Name: login_credentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.login_credentials (
    id integer NOT NULL,
    email text NOT NULL,
    password text NOT NULL,
    role text NOT NULL,
    full_name text NOT NULL,
    linked_profile_id uuid,
    CONSTRAINT login_credentials_role_check CHECK ((role = ANY (ARRAY['ADMIN'::text, 'STAFF'::text, 'KITCHEN'::text])))
);


--
-- Name: login_credentials_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.login_credentials_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: login_credentials_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.login_credentials_id_seq OWNED BY public.login_credentials.id;


--
-- Name: menu_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_items (
    id integer NOT NULL,
    display_code text,
    category text NOT NULL,
    name text NOT NULL,
    price numeric(10,2) NOT NULL,
    is_available boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    CONSTRAINT menu_items_price_check CHECK ((price >= (0)::numeric))
);


--
-- Name: menu_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.menu_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: menu_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.menu_items_id_seq OWNED BY public.menu_items.id;


--
-- Name: order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    menu_item_id integer NOT NULL,
    quantity integer NOT NULL,
    unit_price numeric(10,2) NOT NULL,
    notes text,
    kot_status text DEFAULT 'PENDING'::text NOT NULL,
    is_cancelled boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_items_kot_status_check CHECK ((kot_status = ANY (ARRAY['PENDING'::text, 'PREPARING'::text, 'READY'::text, 'SERVED'::text]))),
    CONSTRAINT order_items_quantity_check CHECK ((quantity > 0))
);


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    table_id integer,
    order_type text NOT NULL,
    status text DEFAULT 'OPEN'::text NOT NULL,
    opened_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT order_table_type_check CHECK ((((order_type = 'DINE_IN'::text) AND (table_id IS NOT NULL)) OR ((order_type = 'TAKEAWAY'::text) AND (table_id IS NULL)))),
    CONSTRAINT orders_order_type_check CHECK ((order_type = ANY (ARRAY['DINE_IN'::text, 'TAKEAWAY'::text]))),
    CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['OPEN'::text, 'COMPLETED'::text, 'CANCELLED'::text])))
);


--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    full_name text NOT NULL,
    role text NOT NULL,
    CONSTRAINT profiles_role_check CHECK ((role = ANY (ARRAY['ADMIN'::text, 'STAFF'::text, 'KITCHEN'::text])))
);


--
-- Name: cafe_tables id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cafe_tables ALTER COLUMN id SET DEFAULT nextval('public.cafe_tables_id_seq'::regclass);


--
-- Name: login_credentials id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_credentials ALTER COLUMN id SET DEFAULT nextval('public.login_credentials_id_seq'::regclass);


--
-- Name: menu_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_items ALTER COLUMN id SET DEFAULT nextval('public.menu_items_id_seq'::regclass);


--
-- Data for Name: cafe_tables; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.cafe_tables (id, table_number, zone, status) FROM stdin;
8	8	OUTER	AVAILABLE
9	9	OUTER	AVAILABLE
10	10	OUTER	AVAILABLE
12	12	OUTER	AVAILABLE
13	13	OUTER	AVAILABLE
2	2	INNER	AVAILABLE
4	4	INNER	AVAILABLE
11	11	OUTER	AVAILABLE
1	1	INNER	AVAILABLE
3	3	INNER	AVAILABLE
5	5	INNER	AVAILABLE
6	6	INNER	AVAILABLE
7	7	INNER	AVAILABLE
\.


--
-- Data for Name: customers; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.customers (id, phone, name, total_spent, visit_count, last_visit_at) FROM stdin;
\.


--
-- Data for Name: invoices; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.invoices (id, order_id, invoice_number, customer_id, subtotal, grand_total, payment_method, billed_at) FROM stdin;
e9274605-bbfb-451f-aa7a-64bd57073de7	183d6081-fe62-43c2-99a5-b057aea231bb	INV-2026-0009	\N	130.00	130.00	CASH	2026-12-30 06:15:58.20617+05:30
\.


--
-- Data for Name: login_credentials; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.login_credentials (id, email, password, role, full_name, linked_profile_id) FROM stdin;
1	staff1@cravejunction	staff1	STAFF	Staff 1	\N
2	staff2@cravejunction	staff2	STAFF	Staff 2	\N
3	kitchen@cravejunction	kitchen@cravejunction	KITCHEN	Kitchen	\N
4	kapil@cravejunction	Kapil811	ADMIN	Kapil	\N
5	Apit@cravejunction	Arpit123	ADMIN	Arpit	\N
6	Krishna@cravejunction	Krishna123	ADMIN	Krishna	\N
\.


--
-- Data for Name: menu_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.menu_items (id, display_code, category, name, price, is_available, sort_order) FROM stdin;
1	\N	Tea	Regular Chai	20.00	t	0
2	\N	Tea	Ginger Chai	25.00	t	0
3	\N	Tea	Elaichi Chai	25.00	t	0
4	\N	Tea	Chocolate Chai	25.00	t	0
5	\N	Tea	Rose Chai	25.00	t	0
6	\N	Coffee	Hot Coffee	20.00	t	0
7	\N	Coffee	Strong Coffee	25.00	t	0
8	\N	Coffee	Hazelnut Coffee	25.00	t	0
9	\N	Coffee	Chocolate Coffee	25.00	t	0
10	\N	Cold Coffee	Regular Cold Coffee	100.00	t	0
11	\N	Cold Coffee	Chocolate Cold Coffee	130.00	t	0
12	\N	Cold Coffee	Strong Cold Coffee	150.00	t	0
13	\N	Cold Coffee	Hazelnut Cold Coffee	180.00	t	0
14	\N	Cold Coffee	Cold Coffee with Icecream	170.00	t	0
15	\N	Cold Coffee	Choco Cold Coffee	150.00	t	0
16	\N	Mojito	Blueberry Mojito	110.00	t	0
17	\N	Mojito	Mint Mojito	110.00	t	0
18	\N	Mojito	Peach Mojito	110.00	t	0
19	\N	Mojito	Hazelnut Mojito	120.00	t	0
20	\N	Mojito	 Spicy Mango Mojito	110.00	t	0
21	\N	Mojito	Chilli Guava Mojito	110.00	t	0
22	\N	Milkshake	Strawberry	110.00	t	0
23	\N	Milkshake	KitKat	130.00	t	0
24	\N	Milkshake	Oreo	130.00	t	0
25	\N	Milkshake	Brownie Blast	150.00	t	0
26	\N	Milkshake	Cadbury	150.00	t	0
27	\N	Siders	Veg Cheese Balls	100.00	t	0
28	\N	Siders	Oninon Rings	120.00	t	0
29	\N	Siders	Cheese Pizza Fingers	150.00	t	0
30	\N	Siders	Cheese Corn Nuggets	130.00	t	0
31	\N	Garlic Bread	Cheese Garlic Bread	100.00	t	0
32	\N	Garlic Bread	Paneer Garlic Bread	140.00	t	0
33	\N	Garlic Bread	Supreme Treat Garlic Bread	130.00	t	0
34	\N	Sandwich	Mexican King Sandwich	120.00	t	0
35	\N	Sandwich	Paneer Sandwich	140.00	t	0
36	\N	Sandwich	Cheese Chilli Sandwich	150.00	t	0
37	\N	Burger	Classic OG Burger	90.00	t	0
38	\N	Burger	Mexican King Burger	110.00	t	0
39	\N	Burger	Mexican Salsa Burger	120.00	t	0
40	\N	Burger	Grilled Paneer Burger	150.00	t	0
41	\N	Burger	Double Tikki Burger	130.00	t	0
42	\N	Fries	Salted Fries	100.00	t	0
43	\N	Fries	Peri Peri Fries	120.00	t	0
44	\N	Fries	Cheese Fries	140.00	t	0
45	\N	Pasta	Arrabbiata Pasta (Red Sauce)	150.00	t	0
46	\N	Pasta	Ala Rose Pasta (Pink Sauce)	150.00	t	0
47	\N	Pasta	Peri Peri Pasta (Red Sauce)	130.00	t	0
48	\N	Pasta	Alfredo Pasta (White Sauce)	150.00	t	0
49	\N	Pizza	Margherita Pizza	100.00	t	0
50	\N	Pizza	Corn Pizza	120.00	t	0
51	\N	Pizza	Paneer Barbeque Pizza	240.00	t	0
52	\N	Pizza	Hot to Hell Pizza	160.00	t	0
53	\N	Pizza	Pizza di Sicillia	110.00	t	0
54	\N	Pizza	Onion & Capsicum Pizza	180.00	t	0
55	\N	Pizza	Four Cheese Pizza	200.00	t	0
56	\N	Pizza	The Explode Pizza	210.00	t	0
57	\N	Momos	Veg Steam Momos	130.00	t	0
58	\N	Momos	Veg Fried Momos	130.00	t	0
59	\N	Momos	Veg Cheese Momos	150.00	t	0
60	\N	Momos	Paneer Steamed Momos	150.00	t	0
61	\N	Momos	Paneer Fried Momos	150.00	t	0
62	\N	Momos	Paneer Cheese Momos	180.00	t	0
63	\N	Toasties	Italian Toastie	110.00	t	0
64	\N	Toasties	SPicy Paneer Toastie	130.00	t	0
65	\N	Wrap	Mexican Salsa Wrap	140.00	t	0
66	\N	Wrap	Classic Veg Wrap	120.00	t	0
67	\N	Wrap	Grilled Paneer Wrap	160.00	t	0
68	\N	Maggi	Plain Maggi	70.00	t	0
69	\N	Maggi	Doubble Cheese Maggi	80.00	t	0
70	\N	Maggi	Cheese Chatori Maggi	110.00	t	0
71	\N	Maggi	Veggies Masala Maggi	100.00	t	0
72	\N	Bun	Bun Maska	25.00	t	0
73	\N	Bun	Bun Jam Maska	30.00	t	0
74		Bun	Nutella Bun	35.00	t	0
\.


--
-- Data for Name: order_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.order_items (id, order_id, menu_item_id, quantity, unit_price, notes, kot_status, is_cancelled, created_at, updated_at) FROM stdin;
6832cdb3-5382-48d8-a730-7d9a59dff10b	183d6081-fe62-43c2-99a5-b057aea231bb	64	1	130.00	\N	SERVED	f	2026-12-30 06:15:49.502464+05:30	2026-12-30 06:15:58.20617+05:30
\.


--
-- Data for Name: orders; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.orders (id, table_id, order_type, status, opened_by, created_at, closed_at) FROM stdin;
183d6081-fe62-43c2-99a5-b057aea231bb	\N	TAKEAWAY	COMPLETED	\N	2026-12-30 06:15:39.13456+05:30	2026-12-30 06:15:58.20617+05:30
\.


--
-- Data for Name: profiles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.profiles (id, full_name, role) FROM stdin;
\.


--
-- Name: cafe_tables_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.cafe_tables_id_seq', 13, true);


--
-- Name: invoice_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.invoice_seq', 9, true);


--
-- Name: login_credentials_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.login_credentials_id_seq', 6, true);


--
-- Name: menu_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.menu_items_id_seq', 74, true);


--
-- Name: cafe_tables cafe_tables_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cafe_tables
    ADD CONSTRAINT cafe_tables_pkey PRIMARY KEY (id);


--
-- Name: cafe_tables cafe_tables_table_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cafe_tables
    ADD CONSTRAINT cafe_tables_table_number_key UNIQUE (table_number);


--
-- Name: customers customers_phone_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customers
    ADD CONSTRAINT customers_phone_key UNIQUE (phone);


--
-- Name: customers customers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customers
    ADD CONSTRAINT customers_pkey PRIMARY KEY (id);


--
-- Name: invoices invoices_invoice_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_invoice_number_key UNIQUE (invoice_number);


--
-- Name: invoices invoices_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_order_id_key UNIQUE (order_id);


--
-- Name: invoices invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_pkey PRIMARY KEY (id);


--
-- Name: login_credentials login_credentials_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_credentials
    ADD CONSTRAINT login_credentials_email_key UNIQUE (email);


--
-- Name: login_credentials login_credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_credentials
    ADD CONSTRAINT login_credentials_pkey PRIMARY KEY (id);


--
-- Name: menu_items menu_items_display_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_items
    ADD CONSTRAINT menu_items_display_code_key UNIQUE (display_code);


--
-- Name: menu_items menu_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_items
    ADD CONSTRAINT menu_items_pkey PRIMARY KEY (id);


--
-- Name: order_items order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: one_active_line_per_menu_item; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX one_active_line_per_menu_item ON public.order_items USING btree (order_id, menu_item_id) WHERE (is_cancelled = false);


--
-- Name: one_open_dine_in_order_per_table; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX one_open_dine_in_order_per_table ON public.orders USING btree (table_id) WHERE ((status = 'OPEN'::text) AND (order_type = 'DINE_IN'::text));


--
-- Name: one_open_takeaway_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX one_open_takeaway_order ON public.orders USING btree (order_type) WHERE ((status = 'OPEN'::text) AND (order_type = 'TAKEAWAY'::text));


--
-- Name: order_items_is_cancelled_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_items_is_cancelled_idx ON public.order_items USING btree (is_cancelled);


--
-- Name: order_items_kot_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_items_kot_status_idx ON public.order_items USING btree (kot_status);


--
-- Name: order_items_order_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_items_order_id_idx ON public.order_items USING btree (order_id);


--
-- Name: order_items order_items_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER order_items_set_updated_at BEFORE UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.set_order_item_updated_at();


--
-- Name: invoices invoices_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id);


--
-- Name: invoices invoices_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: login_credentials login_credentials_linked_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_credentials
    ADD CONSTRAINT login_credentials_linked_profile_id_fkey FOREIGN KEY (linked_profile_id) REFERENCES public.profiles(id);


--
-- Name: order_items order_items_menu_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES public.menu_items(id);


--
-- Name: order_items order_items_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: orders orders_opened_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_opened_by_fkey FOREIGN KEY (opened_by) REFERENCES public.profiles(id);


--
-- Name: orders orders_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.cafe_tables(id);


--
-- PostgreSQL database dump complete
--

\unrestrict ki86tOJpWbvk2eenXB1GRLvVy81BHtxP0t5MQf3LT8X9evbXJY0sVaHgOHCmchN

