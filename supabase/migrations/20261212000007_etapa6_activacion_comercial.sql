-- ─────────────────────────────────────────────────────────────
-- RONDA · Etapa 6 · Activación comercial:
-- versiones de plan, políticas con versión y aceptación,
-- aviso de lanzamiento, franjas de comunidad, evidencias y
-- lista de lanzamiento. Los cobros reales quedan bloqueados
-- hasta que haya autorización explícita y todo verificado.
-- ─────────────────────────────────────────────────────────────

-- ═════════════ Configuración de lanzamiento (fila única) ═════════════
create table public.launch_settings (
  id boolean primary key default true check (id),
  real_charges_enabled boolean not null default false,
  enabled_by uuid references public.profiles (id),
  enabled_at timestamptz,
  scope text not null default 'Piloto acotado: Argentina, +18, cupos limitados por campeonato'
);
insert into public.launch_settings (id) values (true);

-- ═════════════ Políticas con versión ═════════════
create table public.legal_policies (
  code text not null check (code in ('terminos', 'reembolsos', 'privacidad', 'reglas')),
  version text not null,
  title text not null,
  status text not null default 'borrador' check (status in ('borrador', 'vigente', 'reemplazada')),
  published_at timestamptz,
  published_by uuid references public.profiles (id),
  review_note text,
  primary key (code, version)
);
create unique index legal_policies_one_current on public.legal_policies (code) where status = 'vigente';
insert into public.legal_policies (code, version, title) values
  ('terminos', '2026-12', 'Términos y condiciones'),
  ('reembolsos', '2026-12', 'Cancelaciones, reembolsos y compensaciones'),
  ('privacidad', '2026-12', 'Política de privacidad'),
  ('reglas', '2026-12', 'Reglas de la comunidad');

create table public.policy_acceptances (
  user_id uuid not null references public.profiles (id) on delete cascade,
  code text not null,
  version text not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, code, version),
  foreign key (code, version) references public.legal_policies (code, version)
);

-- Versión que corresponde mostrar: la vigente o, si no hay, el último borrador.
create function public.policy_current_version(p_code text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select version from public.legal_policies where code = p_code and status = 'vigente'),
    (select version from public.legal_policies where code = p_code and status = 'borrador' order by version desc limit 1))
$$;

create function public.legal_policies_current() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'version', l.version, 'title', l.title, 'status', l.status,
      'published_at', l.published_at,
      'accepted', exists (select 1 from public.policy_acceptances a where a.user_id = auth.uid() and a.code = l.code and a.version = l.version))
    order by l.code), '[]'::jsonb)
  from public.legal_policies l where l.version = public.policy_current_version(l.code)
$$;

create function public.policies_accept(p_codes text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  foreach c in array p_codes loop
    if public.policy_current_version(c) is null then raise exception 'opcion_invalida' using errcode = 'P0001'; end if;
    insert into public.policy_acceptances (user_id, code, version) values (auth.uid(), c, public.policy_current_version(c))
    on conflict do nothing;
  end loop;
end $$;

create function public.policies_accepted_for_checkout(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from unnest(array['terminos', 'reembolsos']) c
    where not exists (select 1 from public.policy_acceptances a
                      where a.user_id = p_user and a.code = c and a.version = public.policy_current_version(c)))
$$;

-- ═════════════ Evidencias para el lanzamiento ═════════════
create table public.launch_evidence (
  key text primary key,
  label text not null,
  detail text not null,
  sort smallint not null,
  status text not null default 'pendiente' check (status in ('pendiente', 'verificada')),
  note text,
  verified_by uuid references public.profiles (id),
  verified_at timestamptz
);
insert into public.launch_evidence (key, label, detail, sort) values
  ('dispositivos_reales', 'Batalla en dos celulares reales', 'Android y iPhone en redes distintas, con voz y beat comprensibles. Anotar latencia y cortes medidos.', 1),
  ('medios_gestionados', 'Medios en servidor gestionado', 'LiveKit (u otro) fuera del modo --dev, con TURN y claves propias.', 2),
  ('pagos_sandbox', 'Pagos de prueba de punta a punta', 'Mercado Pago en modo prueba: alta, renovación fallida, cancelación, reembolso y webhook firmado.', 3),
  ('revision_legal', 'Revisión legal de las políticas', 'Términos, reembolsos, privacidad y reglas revisados por un profesional para Argentina.', 4),
  ('datos_fiscales', 'Datos fiscales y cuenta receptora', 'Facturación, impuestos aplicables y cuenta receptora del cobro confirmados.', 5),
  ('soporte', 'Canal de soporte y respuesta', 'Correo o formulario de soporte atendido, con tiempo de respuesta comprometido.', 6),
  ('respaldo', 'Respaldo y recuperación', 'Copias de la base, prueba de restauración y guía de reconciliación de pagos.', 7);

-- ═════════════ Aviso de lanzamiento y franjas de comunidad ═════════════
create table public.launch_waitlist (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.community_slots (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 60),
  weekday smallint not null check (weekday between 0 and 6),  -- 0 = domingo
  start_time time not null,
  duration_minutes smallint not null default 120 check (duration_minutes between 30 and 360),
  time_zone text not null default 'America/Argentina/Buenos_Aires',
  active boolean not null default true
);
insert into public.community_slots (title, weekday, start_time) values
  ('Noche de batallas', 3, '21:00'),
  ('Ronda abierta del sábado', 6, '19:00');

-- Próximas franjas (incluye la que está en curso) en hora absoluta.
create function public.community_slots_upcoming(p_count integer default 3) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('title', s.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
      'time_zone', s.time_zone, 'live', s.starts_at <= now()) order by s.starts_at), '[]'::jsonb)
  from (
    select c.title, c.time_zone, st as starts_at, st + make_interval(mins => c.duration_minutes) as ends_at
    from public.community_slots c
    cross join lateral generate_series(0, 7) d
    cross join lateral (select (((now() at time zone c.time_zone)::date + d) + c.start_time) at time zone c.time_zone as st) x
    where c.active and extract(dow from ((now() at time zone c.time_zone)::date + d)) = c.weekday
      and st + make_interval(mins => c.duration_minutes) > now()
    order by st limit greatest(1, least(p_count, 10))
  ) s
$$;

create function public.launch_waitlist_toggle() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  if exists (select 1 from public.launch_waitlist where user_id = auth.uid()) then
    delete from public.launch_waitlist where user_id = auth.uid();
    return jsonb_build_object('subscribed', false);
  end if;
  insert into public.launch_waitlist (user_id) values (auth.uid());
  return jsonb_build_object('subscribed', true);
end $$;

-- Lo que ve /suscripcion: oferta disponible, aviso de lanzamiento y políticas.
create function public.commercial_offer() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plan_active', exists (select 1 from public.plans where active),
    'real_charges', (select real_charges_enabled from public.launch_settings),
    'waitlisted', exists (select 1 from public.launch_waitlist where user_id = auth.uid()),
    'checkout_policies_ok', coalesce(public.policies_accepted_for_checkout(auth.uid()), false),
    'policies', public.legal_policies_current())
$$;

-- Checkout: con un plan real, exigir la aceptación de las políticas vigentes.
create or replace function public.billing_begin_checkout(p_plan_code text, p_provider text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_plan public.plans;
  v_sub public.subscriptions;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_plan from public.plans where code = p_plan_code and active;
  if not found then raise exception 'plan_no_disponible' using errcode = 'P0002'; end if;
  if not v_plan.is_test then
    if not (select real_charges_enabled from public.launch_settings) then raise exception 'plan_no_disponible' using errcode = 'P0002'; end if;
    if not public.policies_accepted_for_checkout(v_uid) then raise exception 'aceptar_politicas' using errcode = 'P0001'; end if;
  end if;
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

-- ═════════════ Administración: planes ═════════════
create function public.admin_plans() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'version', p.version, 'name', p.name,
      'description', p.description, 'price_amount', p.price_amount, 'currency', p.currency, 'interval_months', p.interval_months,
      'max_active_tournaments', p.max_active_tournaments, 'max_registrations_per_period', p.max_registrations_per_period,
      'is_test', p.is_test, 'active', p.active, 'created_at', p.created_at,
      'subscribers', (select count(*) from public.subscriptions s where s.plan_id = p.id and s.status in ('autorizada', 'cancelacion_programada', 'pausada')))
    order by p.code, p.version desc) from public.plans p), '[]'::jsonb);
end $$;

-- Una versión nueva nunca cambia a quienes ya pagaron otra: su suscripción sigue apuntando a su versión.
create function public.admin_plan_create_version(p_code text, p_name text, p_description text, p_price numeric, p_currency text,
  p_max_active integer, p_max_registrations integer, p_is_test boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_version int;
begin
  perform public.require_admin();
  if p_code !~ '^[a-z0-9_]{3,30}$' then raise exception 'datos_invalidos' using errcode = 'P0001'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.plans where code = p_code;
  begin
    insert into public.plans (code, version, name, description, price_amount, currency, interval_months,
                              max_active_tournaments, max_registrations_per_period, is_test, active)
    values (p_code, v_version, btrim(p_name), btrim(p_description), p_price, upper(p_currency), 1, p_max_active, p_max_registrations, p_is_test, false)
    returning id into v_id;
  exception when check_violation or not_null_violation then raise exception 'datos_invalidos' using errcode = 'P0001';
  end;
  insert into public.moderation_actions (actor_id, action, reason)
  values (auth.uid(), 'plan_version_creada', p_code || ' v' || v_version || case when p_is_test then ' (prueba)' else ' (real)' end);
  return jsonb_build_object('id', v_id, 'version', v_version);
end $$;

create function public.admin_plan_activate(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_p public.plans;
begin
  perform public.require_admin();
  if char_length(coalesce(btrim(p_reason), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  select * into v_p from public.plans where id = p_id for update;
  if not found then raise exception 'plan_no_disponible' using errcode = 'P0002'; end if;
  -- Un plan con importe real solo se vende con los cobros reales autorizados.
  if not v_p.is_test and not (select real_charges_enabled from public.launch_settings) then
    raise exception 'cobros_reales_no_autorizados' using errcode = 'P0001';
  end if;
  update public.plans set active = false where code = v_p.code and active and id <> v_p.id;
  update public.plans set active = true where id = v_p.id;
  insert into public.moderation_actions (actor_id, action, reason)
  values (auth.uid(), 'plan_activado', v_p.code || ' v' || v_p.version || ': ' || btrim(p_reason));
  return jsonb_build_object('active', v_p.code || ' v' || v_p.version);
end $$;

-- ═════════════ Administración: políticas y evidencias ═════════════
create function public.admin_policy_publish(p_code text, p_version text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if char_length(coalesce(btrim(p_note), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  if (select status from public.launch_evidence where key = 'revision_legal') <> 'verificada' then
    raise exception 'falta_revision_legal' using errcode = 'P0001';
  end if;
  update public.legal_policies set status = 'reemplazada' where code = p_code and status = 'vigente';
  update public.legal_policies set status = 'vigente', published_at = now(), published_by = auth.uid(), review_note = btrim(p_note)
   where code = p_code and version = p_version and status = 'borrador';
  if not found then raise exception 'opcion_invalida' using errcode = 'P0001'; end if;
  insert into public.moderation_actions (actor_id, action, reason) values (auth.uid(), 'politica_publicada', p_code || ' ' || p_version || ': ' || btrim(p_note));
end $$;

create function public.admin_evidence_mark(p_key text, p_verified boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if p_verified and char_length(coalesce(btrim(p_note), '')) < 10 then raise exception 'evidencia_requerida' using errcode = 'P0001'; end if;
  update public.launch_evidence set
    status = case when p_verified then 'verificada' else 'pendiente' end,
    note = case when p_verified then btrim(p_note) end,
    verified_by = case when p_verified then auth.uid() end,
    verified_at = case when p_verified then now() end
   where key = p_key;
  if not found then raise exception 'opcion_invalida' using errcode = 'P0001'; end if;
  insert into public.moderation_actions (actor_id, action, reason)
  values (auth.uid(), case when p_verified then 'evidencia_verificada' else 'evidencia_reabierta' end, p_key || coalesce(': ' || btrim(p_note), ''));
end $$;

-- ═════════════ Lista de lanzamiento ═════════════
create function public.launch_checks() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_array(
    jsonb_build_object('key', 'politicas_vigentes', 'label', 'Políticas publicadas',
      'ok', (select count(*) = 4 from public.legal_policies where status = 'vigente'),
      'detail', (select count(*) || ' de 4 vigentes' from public.legal_policies where status = 'vigente')),
    jsonb_build_object('key', 'jurados', 'label', 'Al menos 3 jurados',
      'ok', (select count(*) >= 3 from public.user_roles where role = 'jurado'),
      'detail', (select count(*) || ' con rol de jurado' from public.user_roles where role = 'jurado')),
    jsonb_build_object('key', 'moderacion', 'label', 'Moderación asignada',
      'ok', (select count(*) >= 1 from public.user_roles where role = 'moderador'),
      'detail', (select count(*) || ' con rol de moderación' from public.user_roles where role = 'moderador')),
    jsonb_build_object('key', 'campeonato_real', 'label', 'Campeonato real anunciado',
      'ok', exists (select 1 from public.tournaments where not is_test_data and status in ('publicado', 'inscripcion_abierta') and starts_at > now()),
      'detail', 'Publicado o con inscripción abierta, sin datos de prueba'),
    jsonb_build_object('key', 'franjas', 'label', 'Franjas de comunidad',
      'ok', exists (select 1 from public.community_slots where active),
      'detail', (select count(*) || ' franjas activas' from public.community_slots where active)),
    jsonb_build_object('key', 'evidencias', 'label', 'Evidencias verificadas',
      'ok', not exists (select 1 from public.launch_evidence where status <> 'verificada'),
      'detail', (select count(*) filter (where status = 'verificada') || ' de ' || count(*) from public.launch_evidence)))
$$;

create function public.admin_launch_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'settings', (select jsonb_build_object('real_charges_enabled', real_charges_enabled, 'enabled_at', enabled_at, 'scope', scope,
                   'enabled_by', (select alias from public.profiles where id = enabled_by)) from public.launch_settings),
    'checks', public.launch_checks(),
    'evidence', coalesce((select jsonb_agg(jsonb_build_object('key', e.key, 'label', e.label, 'detail', e.detail, 'status', e.status,
        'note', e.note, 'verified_at', e.verified_at, 'verified_by', (select alias from public.profiles where id = e.verified_by)) order by e.sort)
      from public.launch_evidence e), '[]'::jsonb),
    'policies', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'version', version, 'title', title, 'status', status,
        'published_at', published_at) order by code, version desc) from public.legal_policies), '[]'::jsonb),
    'active_plan', (select jsonb_build_object('code', code, 'version', version, 'name', name, 'is_test', is_test,
        'price_amount', price_amount, 'currency', currency) from public.plans where active order by created_at desc limit 1),
    'waitlist', (select count(*) from public.launch_waitlist));
end $$;

-- Activar cobros reales: solo servidor (service_role), después de que la app verifique
-- la configuración del proveedor en el entorno, y con todo lo demás verificado.
create function public.launch_enable_real_charges(p_admin uuid, p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.user_roles where user_id = p_admin and role = 'administrador') then
    raise exception 'permiso_insuficiente' using errcode = '42501';
  end if;
  if p_confirm <> 'ACTIVAR COBROS REALES' then raise exception 'confirmacion_invalida' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(public.launch_checks()) c
             where c->>'key' <> 'campeonato_real' and not (c->>'ok')::boolean) then
    raise exception 'lanzamiento_incompleto' using errcode = 'P0001';
  end if;
  update public.launch_settings set real_charges_enabled = true, enabled_by = p_admin, enabled_at = now();
  insert into public.moderation_actions (actor_id, action, reason) values (p_admin, 'cobros_reales_activados', 'Lista de lanzamiento completa');
end $$;

-- ═════════════ RLS y privilegios ═════════════
alter table public.launch_settings enable row level security;
alter table public.legal_policies enable row level security;
alter table public.policy_acceptances enable row level security;
alter table public.launch_evidence enable row level security;
alter table public.launch_waitlist enable row level security;
alter table public.community_slots enable row level security;

create policy legal_policies_read on public.legal_policies for select to anon, authenticated using (true);
create policy policy_acceptances_own on public.policy_acceptances for select to authenticated using (user_id = auth.uid());
create policy launch_waitlist_own on public.launch_waitlist for select to authenticated using (user_id = auth.uid());
create policy community_slots_read on public.community_slots for select to anon, authenticated using (active);

revoke all on public.launch_settings, public.legal_policies, public.policy_acceptances, public.launch_evidence,
  public.launch_waitlist, public.community_slots from anon, authenticated;
grant select on public.legal_policies, public.community_slots to anon, authenticated;
grant select on public.policy_acceptances, public.launch_waitlist to authenticated;

revoke execute on function public.policy_current_version(text), public.legal_policies_current(), public.policies_accept(text[]),
  public.policies_accepted_for_checkout(uuid), public.community_slots_upcoming(integer), public.launch_waitlist_toggle(),
  public.commercial_offer(), public.billing_begin_checkout(text, text), public.admin_plans(),
  public.admin_plan_create_version(text, text, text, numeric, text, integer, integer, boolean), public.admin_plan_activate(uuid, text),
  public.admin_policy_publish(text, text, text), public.admin_evidence_mark(text, boolean, text), public.launch_checks(),
  public.admin_launch_status(), public.launch_enable_real_charges(uuid, text)
  from public, anon, authenticated;
grant execute on function public.legal_policies_current(), public.community_slots_upcoming(integer) to anon, authenticated;
grant execute on function public.policies_accept(text[]), public.launch_waitlist_toggle(), public.commercial_offer(),
  public.billing_begin_checkout(text, text), public.admin_plans(),
  public.admin_plan_create_version(text, text, text, numeric, text, integer, integer, boolean), public.admin_plan_activate(uuid, text),
  public.admin_policy_publish(text, text, text), public.admin_evidence_mark(text, boolean, text), public.admin_launch_status()
  to authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
