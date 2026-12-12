-- ─────────────────────────────────────────────────────────────
-- RONDA · Etapa 1 · Identidad, batallas (sala de prueba de medios)
-- y facturación. Todas las tablas expuestas tienen RLS. Las
-- decisiones sensibles se ejecutan en funciones del servidor.
-- ─────────────────────────────────────────────────────────────

-- ═════════════ Tipos ═════════════
create type public.app_role as enum ('jurado', 'scout', 'moderador', 'administrador');
create type public.battle_kind as enum ('casual', 'campeonato', 'prueba_medios');
create type public.battle_status as enum (
  'rival_confirmado', 'programacion_pendiente', 'preparacion_inmediata', 'programada',
  'check_in', 'preparacion', 'cuenta_regresiva', 'en_curso', 'evaluacion',
  'finalizada', 'cancelada', 'suspendida', 'sin_resultado'
);
create type public.visibility as enum ('publica', 'privada');
create type public.subscription_status as enum ('pendiente', 'autorizada', 'cancelacion_programada', 'pausada', 'finalizada');
create type public.payment_status as enum ('pendiente', 'aprobado', 'rechazado', 'reembolsado', 'contracargo', 'cancelado');
create type public.provider_event_status as enum ('recibido', 'procesado', 'ignorado', 'rechazado', 'error');

-- ═════════════ Utilidades ═════════════
create function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Identificador público impredecible (64 bits) para URLs compartibles.
-- No sustituye la autorización: los eventos privados se controlan con RLS.
create function public.new_public_id() returns text
language sql volatile as $$
  select substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 16)
$$;

-- Zona horaria IANA válida; rechaza desplazamientos fijos.
create function public.is_valid_time_zone(tz text) returns boolean
language sql stable as $$
  select tz is not null
    and tz !~ '^[+-][0-9]'
    and tz !~* '^(utc|gmt)[+-]'
    and exists (select 1 from pg_catalog.pg_timezone_names where name = tz)
$$;

-- ═════════════ Identidad ═════════════
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  alias text not null check (char_length(alias) between 2 and 24 and alias ~ '^[[:alnum:]_.-]+$'),
  country text not null default 'AR' check (country ~ '^[A-Z]{2}$'),
  time_zone text not null default 'America/Argentina/Buenos_Aires',
  bio text check (bio is null or char_length(bio) <= 280),
  is_test_data boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_time_zone_iana check (public.is_valid_time_zone(time_zone))
);
create unique index profiles_alias_lower_key on public.profiles (lower(alias));
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

-- Datos privados: solo los ve su dueño (nunca el público ni un scout).
create table public.profile_private (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  contact_email text,
  birth_date date,
  updated_at timestamptz not null default now()
);
create trigger profile_private_touch before update on public.profile_private for each row execute function public.touch_updated_at();

-- Roles con permisos: solo se otorgan desde el servidor (service_role).
create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references public.profiles (id),
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

-- Puntuación competitiva: nunca editable por el usuario.
create table public.competitive_ratings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  rating integer not null default 1200,
  level smallint not null default 1 check (level between 1 and 10),
  provisional boolean not null default true,
  games_played integer not null default 0 check (games_played >= 0),
  updated_at timestamptz not null default now()
);

create function public.has_role(r public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = r)
$$;

-- Alta automática de perfil y puntuación al crear la cuenta.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_alias text := coalesce(nullif(new.raw_user_meta_data ->> 'alias', ''), 'mc_' || substr(replace(new.id::text, '-', ''), 1, 8));
  v_tz text := coalesce(nullif(new.raw_user_meta_data ->> 'time_zone', ''), 'America/Argentina/Buenos_Aires');
begin
  if not public.is_valid_time_zone(v_tz) then v_tz := 'America/Argentina/Buenos_Aires'; end if;
  insert into public.profiles (id, alias, time_zone, is_test_data)
  values (new.id, v_alias, v_tz, coalesce((new.raw_user_meta_data ->> 'is_test_data')::boolean, false));
  insert into public.profile_private (user_id, contact_email) values (new.id, new.email);
  insert into public.competitive_ratings (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ═════════════ Batallas ═════════════
create table public.battles (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique default public.new_public_id(),
  kind public.battle_kind not null,
  status public.battle_status not null,
  visibility public.visibility not null default 'publica',
  created_by uuid references public.profiles (id),
  scheduled_start_at timestamptz,
  reference_time_zone text check (reference_time_zone is null or public.is_valid_time_zone(reference_time_zone)),
  started_at timestamptz,
  ended_at timestamptz,
  version integer not null default 1,
  is_test_data boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger battles_touch before update on public.battles for each row execute function public.touch_updated_at();

create table public.battle_participants (
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  slot smallint not null check (slot in (1, 2)),
  joined_at timestamptz not null default now(),
  primary key (battle_id, slot),
  unique (battle_id, user_id)
);
create index battle_participants_user_idx on public.battle_participants (user_id);

-- Auditoría de transiciones (actor, motivo, versión y fecha del servidor).
create table public.battle_transitions (
  id bigint generated always as identity primary key,
  battle_id uuid not null references public.battles (id) on delete cascade,
  from_status public.battle_status,
  to_status public.battle_status not null,
  event text not null,
  actor_id uuid references public.profiles (id),
  reason text,
  version integer not null,
  at timestamptz not null default now()
);
create index battle_transitions_battle_idx on public.battle_transitions (battle_id, at);

-- Registro de credenciales de medios emitidas (quién, qué función, cuándo).
create table public.media_access_grants (
  id bigint generated always as identity primary key,
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid references public.profiles (id),
  identity text not null,
  role text not null check (role in ('competidor', 'espectador')),
  issued_at timestamptz not null default now()
);
create index media_access_grants_battle_idx on public.media_access_grants (battle_id, issued_at);

create function public.is_battle_participant(p_battle uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.battle_participants where battle_id = p_battle and user_id = auth.uid())
$$;

-- Sala de prueba de medios: la crea quien la pide y ocupa el lugar 1.
create function public.lab_create_media_test(p_visibility public.visibility default 'publica') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_battle public.battles;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  insert into public.battles (kind, status, visibility, created_by, is_test_data)
  values ('prueba_medios', 'preparacion_inmediata', p_visibility, v_uid, true)
  returning * into v_battle;
  insert into public.battle_participants (battle_id, user_id, slot) values (v_battle.id, v_uid, 1);
  insert into public.battle_transitions (battle_id, from_status, to_status, event, actor_id, reason, version)
  values (v_battle.id, null, v_battle.status, 'crear_sala_prueba', v_uid, 'Sala de prueba de medios', v_battle.version);
  return jsonb_build_object('public_id', v_battle.public_id, 'slot', 1);
end $$;

-- Ocupar el lugar 2 de forma atómica: el bloqueo de la fila y la clave
-- (battle_id, slot) impiden que dos personas obtengan el mismo lugar.
create function public.lab_join_media_test(p_public_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_battle public.battles;
  v_slot smallint;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_battle from public.battles where public_id = p_public_id for update;
  if not found or v_battle.kind <> 'prueba_medios' then raise exception 'sala_no_encontrada' using errcode = 'P0002'; end if;
  if v_battle.status in ('finalizada', 'cancelada', 'sin_resultado') then raise exception 'sala_cerrada' using errcode = 'P0001'; end if;
  select slot into v_slot from public.battle_participants where battle_id = v_battle.id and user_id = v_uid;
  if found then return jsonb_build_object('public_id', p_public_id, 'slot', v_slot, 'ya_estaba', true); end if;
  if exists (select 1 from public.battle_participants where battle_id = v_battle.id and slot = 2) then
    raise exception 'sala_completa' using errcode = 'P0001';
  end if;
  insert into public.battle_participants (battle_id, user_id, slot) values (v_battle.id, v_uid, 2);
  return jsonb_build_object('public_id', p_public_id, 'slot', 2, 'ya_estaba', false);
end $$;

-- Decide la función de medios en la base de datos: competidor solo si
-- participa; espectador solo si el evento es público y está abierto.
-- El servidor firma la credencial con exactamente estos valores.
create function public.media_request_access(p_public_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_battle public.battles;
  v_slot smallint;
  v_identity text;
  v_role text;
begin
  select * into v_battle from public.battles where public_id = p_public_id;
  if not found then return jsonb_build_object('allowed', false, 'error', 'no_encontrada'); end if;
  if v_battle.status in ('finalizada', 'cancelada', 'sin_resultado') then
    return jsonb_build_object('allowed', false, 'error', 'sala_cerrada');
  end if;
  if v_uid is not null then
    select slot into v_slot from public.battle_participants where battle_id = v_battle.id and user_id = v_uid;
  end if;
  if v_slot is not null then
    v_role := 'competidor';
    v_identity := v_uid::text;
  elsif v_battle.visibility = 'publica' then
    v_role := 'espectador';
    v_identity := 'espectador-' || coalesce(v_uid::text, gen_random_uuid()::text);
  else
    return jsonb_build_object('allowed', false, 'error', 'privada');
  end if;
  insert into public.media_access_grants (battle_id, user_id, identity, role) values (v_battle.id, v_uid, v_identity, v_role);
  return jsonb_build_object(
    'allowed', true,
    'role', v_role,
    'slot', v_slot,
    'identity', v_identity,
    'room', 'ronda-' || v_battle.id::text,
    'battle_status', v_battle.status
  );
end $$;

-- Vista de una sala para la interfaz (respeta la visibilidad).
create function public.battle_room_view(p_public_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_battle public.battles;
  v_my_slot smallint;
begin
  select * into v_battle from public.battles where public_id = p_public_id;
  if not found then return null; end if;
  select slot into v_my_slot from public.battle_participants where battle_id = v_battle.id and user_id = v_uid;
  if v_battle.visibility = 'privada' and v_my_slot is null then return null; end if;
  return jsonb_build_object(
    'public_id', v_battle.public_id,
    'kind', v_battle.kind,
    'status', v_battle.status,
    'visibility', v_battle.visibility,
    'is_test_data', v_battle.is_test_data,
    'created_at', v_battle.created_at,
    'my_slot', v_my_slot,
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object('slot', bp.slot, 'alias', p.alias) order by bp.slot)
      from public.battle_participants bp join public.profiles p on p.id = bp.user_id
      where bp.battle_id = v_battle.id
    ), '[]'::jsonb)
  );
end $$;

-- ═════════════ Facturación ═════════════
-- Plan comercial versionado. Precio, moneda y límites son configuración:
-- un plan is_test nunca debe convertirse en una oferta real.
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  version integer not null default 1,
  name text not null,
  description text not null,
  price_amount numeric(12, 2) not null check (price_amount > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  interval_months smallint not null default 1 check (interval_months between 1 and 12),
  max_active_tournaments smallint not null check (max_active_tournaments > 0),
  max_registrations_per_period smallint not null check (max_registrations_per_period > 0),
  is_test boolean not null default true,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (code, version)
);
create unique index plans_one_active_per_code on public.plans (code) where active;

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  plan_id uuid not null references public.plans (id),
  provider text not null,
  provider_subscription_id text,
  provider_status text,
  provider_payer_id text,
  provider_updated_at timestamptz,
  status public.subscription_status not null default 'pendiente',
  checkout_url text,
  cancel_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_subscription_id)
);
-- Una sola suscripción abierta por persona.
create unique index subscriptions_one_open_per_user on public.subscriptions (user_id)
  where status in ('pendiente', 'autorizada', 'pausada');
create trigger subscriptions_touch before update on public.subscriptions for each row execute function public.touch_updated_at();

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  provider text not null,
  provider_payment_id text not null,
  provider_status text,
  status public.payment_status not null,
  amount numeric(12, 2) not null,
  currency char(3) not null,
  paid_at timestamptz,
  covers_from timestamptz,
  covers_until timestamptz,
  provider_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Un procesamiento por pago del proveedor.
  unique (provider, provider_payment_id),
  constraint payments_coverage_consistent check (
    (covers_from is null and covers_until is null) or (covers_from < covers_until)
  )
);
create index payments_user_idx on public.payments (user_id, status);
create trigger payments_touch before update on public.payments for each row execute function public.touch_updated_at();

-- Eventos del proveedor: se persisten antes de procesar. Uno por clave.
create table public.payment_provider_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_key text not null,
  topic text not null,
  resource_id text not null,
  payload jsonb not null,
  status public.provider_event_status not null default 'recibido',
  attempts integer not null default 1,
  last_error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_key)
);
create index payment_provider_events_pending_idx on public.payment_provider_events (status, received_at);

create table public.billing_audit (
  id bigint generated always as identity primary key,
  subscription_id uuid references public.subscriptions (id),
  payment_id uuid references public.payments (id),
  kind text not null,
  from_value text,
  to_value text,
  source_event_id bigint references public.payment_provider_events (id),
  at timestamptz not null default now()
);

-- Misma tabla de transiciones que src/lib/domain/billing.ts.
create function public.subscription_transition_ok(p_from public.subscription_status, p_to public.subscription_status) returns boolean
language sql immutable as $$
  select p_from = p_to or case p_from
    when 'pendiente' then p_to in ('autorizada', 'finalizada')
    when 'autorizada' then p_to in ('cancelacion_programada', 'pausada', 'finalizada')
    when 'pausada' then p_to in ('autorizada', 'cancelacion_programada', 'finalizada')
    when 'cancelacion_programada' then p_to in ('finalizada')
    else false
  end
$$;

create function public.payment_status_rank(p public.payment_status) returns integer
language sql immutable as $$
  select case p
    when 'pendiente' then 0
    when 'rechazado' then 1
    when 'cancelado' then 1
    when 'aprobado' then 2
    when 'reembolsado' then 3
    when 'contracargo' then 4
  end
$$;

-- Fin de la cobertura paga vigente en p_at (cadena contigua de cobros aprobados).
create function public.coverage_until(p_user uuid, p_at timestamptz default now()) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  v_until timestamptz;
  r record;
begin
  for r in
    select covers_from, covers_until from public.payments
    where user_id = p_user and status = 'aprobado' and covers_from is not null
    order by covers_from
  loop
    if ((v_until is null and r.covers_from <= p_at) or (v_until is not null and r.covers_from <= v_until))
       and r.covers_until > p_at then
      v_until := greatest(coalesce(v_until, r.covers_until), r.covers_until);
    end if;
  end loop;
  return v_until;
end $$;

-- Inicia el checkout de la persona autenticada (o reutiliza el pendiente).
create function public.billing_begin_checkout(p_plan_code text, p_provider text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_plan public.plans;
  v_sub public.subscriptions;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_plan from public.plans where code = p_plan_code and active;
  if not found then raise exception 'plan_no_disponible' using errcode = 'P0002'; end if;
  select * into v_sub from public.subscriptions where user_id = v_uid and status in ('pendiente', 'autorizada', 'pausada') for update;
  if found and v_sub.status <> 'pendiente' then raise exception 'ya_suscripto' using errcode = 'P0001'; end if;
  if not found then
    insert into public.subscriptions (user_id, plan_id, provider) values (v_uid, v_plan.id, p_provider) returning * into v_sub;
  end if;
  return jsonb_build_object(
    'subscription_id', v_sub.id,
    'provider_subscription_id', v_sub.provider_subscription_id,
    'checkout_url', v_sub.checkout_url,
    'plan', jsonb_build_object('code', v_plan.code, 'name', v_plan.name, 'price_amount', v_plan.price_amount,
      'currency', v_plan.currency, 'interval_months', v_plan.interval_months, 'is_test', v_plan.is_test)
  );
end $$;

-- Solo servidor: guarda la referencia del proveedor tras crear el checkout.
create function public.billing_attach_provider_subscription(
  p_subscription_id uuid, p_provider_subscription_id text, p_checkout_url text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.subscriptions
     set provider_subscription_id = p_provider_subscription_id, checkout_url = p_checkout_url
   where id = p_subscription_id and status = 'pendiente'
     and (provider_subscription_id is null or provider_subscription_id = p_provider_subscription_id);
  if not found then raise exception 'suscripcion_no_adjuntable' using errcode = 'P0001'; end if;
end $$;

-- Solo servidor: persistir un evento del proveedor (idempotente por clave).
create function public.billing_record_event(
  p_provider text, p_event_key text, p_topic text, p_resource_id text, p_payload jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_event public.payment_provider_events;
begin
  insert into public.payment_provider_events (provider, event_key, topic, resource_id, payload)
  values (p_provider, p_event_key, p_topic, p_resource_id, p_payload)
  on conflict (provider, event_key) do nothing
  returning * into v_event;
  if found then
    return jsonb_build_object('event_id', v_event.id, 'duplicate', false, 'status', v_event.status);
  end if;
  update public.payment_provider_events set attempts = attempts + 1
   where provider = p_provider and event_key = p_event_key
  returning * into v_event;
  return jsonb_build_object('event_id', v_event.id, 'duplicate', true, 'status', v_event.status);
end $$;

create function public.billing_finish_event(p_event_id bigint, p_status public.provider_event_status, p_error text default null) returns void
language sql security definer set search_path = '' as $$
  update public.payment_provider_events
     set status = p_status, last_error = p_error, processed_at = now()
   where id = p_event_id
$$;

-- Solo servidor: aplicar el estado de una suscripción consultado al proveedor.
-- Ignora eventos más viejos que el último aplicado y transiciones inválidas.
create function public.billing_apply_subscription_snapshot(
  p_subscription_id uuid,
  p_provider_subscription_id text,
  p_status public.subscription_status,
  p_provider_status text,
  p_payer_id text,
  p_provider_updated_at timestamptz,
  p_event_id bigint default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sub public.subscriptions;
begin
  select * into v_sub from public.subscriptions where id = p_subscription_id for update;
  if not found then return jsonb_build_object('applied', false, 'reason', 'suscripcion_inexistente'); end if;
  if v_sub.provider_subscription_id is distinct from p_provider_subscription_id then
    return jsonb_build_object('applied', false, 'reason', 'referencia_no_coincide');
  end if;
  if v_sub.provider_payer_id is not null and p_payer_id is not null and v_sub.provider_payer_id <> p_payer_id then
    return jsonb_build_object('applied', false, 'reason', 'pagador_no_coincide');
  end if;
  if v_sub.provider_updated_at is not null and p_provider_updated_at <= v_sub.provider_updated_at then
    return jsonb_build_object('applied', false, 'reason', 'evento_desactualizado');
  end if;
  if not public.subscription_transition_ok(v_sub.status, p_status) then
    return jsonb_build_object('applied', false, 'reason', 'transicion_invalida', 'from', v_sub.status, 'to', p_status);
  end if;
  update public.subscriptions
     set status = p_status,
         provider_status = p_provider_status,
         provider_payer_id = coalesce(provider_payer_id, p_payer_id),
         provider_updated_at = p_provider_updated_at
   where id = v_sub.id;
  if v_sub.status <> p_status then
    insert into public.billing_audit (subscription_id, kind, from_value, to_value, source_event_id)
    values (v_sub.id, 'suscripcion_estado', v_sub.status, p_status, p_event_id);
  end if;
  return jsonb_build_object('applied', true, 'from', v_sub.status, 'to', p_status);
end $$;

-- Solo servidor: aplicar el estado de un cobro consultado al proveedor.
-- Verifica importe y moneda contra el plan, es idempotente por pago y no
-- retrocede de estado ante eventos desordenados. La cobertura se calcula
-- una sola vez, al aprobarse, encadenada a la cobertura vigente.
create function public.billing_apply_payment_snapshot(
  p_subscription_id uuid,
  p_provider_payment_id text,
  p_status public.payment_status,
  p_provider_status text,
  p_amount numeric,
  p_currency text,
  p_paid_at timestamptz,
  p_provider_updated_at timestamptz,
  p_event_id bigint default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sub public.subscriptions;
  v_plan public.plans;
  v_pay public.payments;
  v_from timestamptz;
  v_until timestamptz;
  v_paid_at timestamptz := coalesce(p_paid_at, p_provider_updated_at, now());
begin
  -- Bloquear la suscripción serializa el cálculo de cobertura por persona.
  select * into v_sub from public.subscriptions where id = p_subscription_id for update;
  if not found then return jsonb_build_object('applied', false, 'reason', 'suscripcion_inexistente'); end if;
  select * into v_plan from public.plans where id = v_sub.plan_id;
  if p_amount <> v_plan.price_amount or upper(p_currency) <> v_plan.currency then
    return jsonb_build_object('applied', false, 'reason', 'importe_o_moneda_no_coincide');
  end if;

  select * into v_pay from public.payments where provider = v_sub.provider and provider_payment_id = p_provider_payment_id for update;
  if found then
    if v_pay.subscription_id <> v_sub.id then
      return jsonb_build_object('applied', false, 'reason', 'pago_de_otra_suscripcion');
    end if;
    if public.payment_status_rank(p_status) <= public.payment_status_rank(v_pay.status) then
      return jsonb_build_object('applied', false, 'reason', 'estado_no_avanza', 'status', v_pay.status);
    end if;
  end if;

  if p_status = 'aprobado' and (v_pay.id is null or v_pay.covers_from is null) then
    select max(covers_until) into v_from from public.payments
     where user_id = v_sub.user_id and status = 'aprobado' and covers_until > v_paid_at;
    v_from := coalesce(v_from, v_paid_at);
    v_until := v_from + make_interval(months => v_plan.interval_months);
  end if;

  if v_pay.id is null then
    insert into public.payments (subscription_id, user_id, provider, provider_payment_id, provider_status, status,
                                 amount, currency, paid_at, covers_from, covers_until, provider_updated_at)
    values (v_sub.id, v_sub.user_id, v_sub.provider, p_provider_payment_id, p_provider_status, p_status,
            p_amount, upper(p_currency), case when p_status = 'aprobado' then v_paid_at end, v_from, v_until, p_provider_updated_at)
    returning * into v_pay;
    insert into public.billing_audit (subscription_id, payment_id, kind, from_value, to_value, source_event_id)
    values (v_sub.id, v_pay.id, 'pago_estado', null, p_status, p_event_id);
  else
    insert into public.billing_audit (subscription_id, payment_id, kind, from_value, to_value, source_event_id)
    values (v_sub.id, v_pay.id, 'pago_estado', v_pay.status, p_status, p_event_id);
    update public.payments
       set status = p_status,
           provider_status = p_provider_status,
           provider_updated_at = p_provider_updated_at,
           paid_at = coalesce(paid_at, case when p_status = 'aprobado' then v_paid_at end),
           covers_from = coalesce(covers_from, v_from),
           covers_until = coalesce(covers_until, v_until)
     where id = v_pay.id
    returning * into v_pay;
  end if;
  return jsonb_build_object('applied', true, 'payment_id', v_pay.id, 'status', v_pay.status,
                            'covers_from', v_pay.covers_from, 'covers_until', v_pay.covers_until);
end $$;

-- La persona pide cancelar la renovación. El estado cambia recién cuando el
-- proveedor lo confirma (webhook); la cobertura paga se conserva.
create function public.billing_request_cancel() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_sub public.subscriptions;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  update public.subscriptions set cancel_requested_at = coalesce(cancel_requested_at, now())
   where user_id = v_uid and status in ('autorizada', 'pausada')
  returning * into v_sub;
  if not found then raise exception 'sin_suscripcion_activa' using errcode = 'P0002'; end if;
  return jsonb_build_object('subscription_id', v_sub.id, 'provider', v_sub.provider,
                            'provider_subscription_id', v_sub.provider_subscription_id);
end $$;

-- Resumen de facturación de la persona autenticada (fuente de verdad para la UI).
create function public.my_billing_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_sub public.subscriptions;
  v_plan public.plans;
begin
  if v_uid is null then return null; end if;
  select * into v_sub from public.subscriptions where user_id = v_uid order by created_at desc limit 1;
  select * into v_plan from public.plans where active order by created_at desc limit 1;
  return jsonb_build_object(
    'plan', case when v_plan.id is null then null else jsonb_build_object(
      'code', v_plan.code, 'name', v_plan.name, 'description', v_plan.description,
      'price_amount', v_plan.price_amount, 'currency', v_plan.currency, 'interval_months', v_plan.interval_months,
      'max_active_tournaments', v_plan.max_active_tournaments,
      'max_registrations_per_period', v_plan.max_registrations_per_period, 'is_test', v_plan.is_test) end,
    'subscription', case when v_sub.id is null then null else jsonb_build_object(
      'id', v_sub.id, 'status', v_sub.status, 'provider', v_sub.provider,
      'cancel_requested_at', v_sub.cancel_requested_at, 'created_at', v_sub.created_at) end,
    'coverage_until', public.coverage_until(v_uid, now()),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('status', p.status, 'amount', p.amount, 'currency', p.currency,
        'paid_at', p.paid_at, 'covers_from', p.covers_from, 'covers_until', p.covers_until) order by p.created_at desc)
      from public.payments p where p.user_id = v_uid
    ), '[]'::jsonb)
  );
end $$;

create function public.my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'alias', p.alias, 'country', p.country, 'time_zone', p.time_zone,
    'is_test_data', p.is_test_data, 'level', r.level, 'rating', r.rating, 'provisional', r.provisional,
    'roles', coalesce((select jsonb_agg(role) from public.user_roles where user_id = p.id), '[]'::jsonb))
  from public.profiles p join public.competitive_ratings r on r.user_id = p.id
  where p.id = auth.uid()
$$;

-- ═════════════ RLS ═════════════
alter table public.profiles enable row level security;
alter table public.profile_private enable row level security;
alter table public.user_roles enable row level security;
alter table public.competitive_ratings enable row level security;
alter table public.battles enable row level security;
alter table public.battle_participants enable row level security;
alter table public.battle_transitions enable row level security;
alter table public.media_access_grants enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payments enable row level security;
alter table public.payment_provider_events enable row level security;
alter table public.billing_audit enable row level security;

create policy profiles_public_read on public.profiles for select to anon, authenticated using (true);
create policy profiles_own_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy profile_private_own_read on public.profile_private for select to authenticated using (user_id = auth.uid());
create policy profile_private_own_update on public.profile_private for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy user_roles_own_read on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role('administrador'));

create policy ratings_public_read on public.competitive_ratings for select to anon, authenticated using (true);

create policy battles_visible_read on public.battles for select to anon, authenticated
  using (visibility = 'publica' or public.is_battle_participant(id));
create policy battle_participants_visible_read on public.battle_participants for select to anon, authenticated
  using (exists (select 1 from public.battles b where b.id = battle_id
                 and (b.visibility = 'publica' or public.is_battle_participant(b.id))));
create policy battle_transitions_participant_read on public.battle_transitions for select to authenticated
  using (public.is_battle_participant(battle_id) or public.has_role('moderador') or public.has_role('administrador'));
-- media_access_grants, payment_provider_events y billing_audit: sin políticas = sin acceso desde el cliente.

create policy plans_active_read on public.plans for select to anon, authenticated using (active);
create policy subscriptions_own_read on public.subscriptions for select to authenticated using (user_id = auth.uid());
create policy payments_own_read on public.payments for select to authenticated using (user_id = auth.uid());

-- ═════════════ Privilegios ═════════════
-- Supabase concede por defecto todo a anon/authenticated: lo revocamos y
-- otorgamos solo lo necesario. Ninguna tabla admite escritura directa del
-- cliente salvo las columnas editables del propio perfil.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select on public.profiles, public.competitive_ratings, public.plans, public.battles, public.battle_participants to anon, authenticated;
grant update (alias, country, time_zone, bio) on public.profiles to authenticated;
grant select on public.profile_private, public.user_roles, public.battle_transitions, public.subscriptions, public.payments to authenticated;
grant update (contact_email, birth_date) on public.profile_private to authenticated;

-- Funciones que la RLS o el cliente necesitan.
grant execute on function public.is_valid_time_zone(text), public.touch_updated_at(), public.new_public_id() to anon, authenticated;
grant execute on function public.has_role(public.app_role), public.is_battle_participant(uuid) to anon, authenticated;
grant execute on function public.media_request_access(text), public.battle_room_view(text) to anon, authenticated;
grant execute on function public.lab_create_media_test(public.visibility), public.lab_join_media_test(text) to authenticated;
grant execute on function public.billing_begin_checkout(text, text), public.billing_request_cancel(),
  public.my_billing_summary(), public.my_profile() to authenticated;

-- Servidor (service_role, salta RLS): todo, incluido el procesamiento de pagos.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
