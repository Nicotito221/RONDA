-- ─────────────────────────────────────────────────────────────
-- RONDA · Etapa 3 · Batalla casual completa:
-- búsqueda aleatoria por nivel, confirmación bilateral, check-in,
-- «Estoy listo», cuenta regresiva y turnos del servidor, voto del
-- público con visualización mínima y resultado persistido.
-- ─────────────────────────────────────────────────────────────

-- ═════════════ Configuración (valores iniciales de prueba) ═════════════
create function public.match_search_minutes() returns integer language sql immutable as $$ select 10 $$;
create function public.match_confirm_seconds() returns integer language sql immutable as $$ select 90 $$;
create function public.immediate_prep_minutes() returns integer language sql immutable as $$ select 10 $$;
create function public.countdown_seconds() returns integer language sql immutable as $$ select 10 $$;
create function public.vote_window_seconds() returns integer language sql immutable as $$ select 60 $$;
create function public.vote_min_watch_seconds() returns integer language sql immutable as $$ select 20 $$;

-- Temáticas con reglas equivalentes para ambos (misma palabra para los dos).
create function public.battle_themes() returns text[] language sql immutable as $$
  select array['Calle', 'Tiempo', 'Espejo', 'Fuego', 'Ciudad', 'Silencio', 'Río', 'Máscara', 'Tren', 'Raíces',
               'Luna', 'Frontera', 'Reloj', 'Barrio', 'Viento', 'Sombra']
$$;

-- ═════════════ Búsqueda aleatoria por nivel (§5) ═════════════
create table public.match_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  availability text not null check (availability in ('ahora', 'acordar_horario')),
  level smallint not null,
  accepts_wider boolean not null default false,
  status text not null default 'buscando' check (status in ('buscando', 'reservada', 'confirmada', 'vencida', 'cancelada')),
  rival_search_id uuid references public.match_searches (id),
  confirmed_at timestamptz,
  battle_id uuid references public.battles (id),
  expires_at timestamptz not null,
  reserved_until timestamptz,
  ended_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger match_searches_touch before update on public.match_searches for each row execute function public.touch_updated_at();
-- Una sola búsqueda activa por usuario.
create unique index match_searches_one_active on public.match_searches (user_id) where status in ('buscando', 'reservada');
create index match_searches_pool on public.match_searches (status, availability, level);

-- Vencimientos perezosos: cada comando de búsqueda los aplica primero.
create function public.match_expire() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- Reservas sin confirmación bilateral a tiempo: quien confirmó vuelve a buscar; quien no, vence.
  for r in select * from public.match_searches where status = 'reservada' and reserved_until <= now() for update loop
    if r.confirmed_at is not null and r.expires_at > now() then
      update public.match_searches set status = 'buscando', rival_search_id = null, reserved_until = null, confirmed_at = null where id = r.id;
    else
      update public.match_searches set status = 'vencida', ended_reason = 'sin_confirmacion' where id = r.id;
    end if;
  end loop;
  update public.match_searches set status = 'vencida', ended_reason = 'sin_rival' where status = 'buscando' and expires_at <= now();
end $$;

create function public.user_in_live_battle(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.battle_participants bp join public.battles b on b.id = bp.battle_id
    where bp.user_id = p_user and b.kind <> 'prueba_medios' and b.status = any (public.battle_live_statuses()))
$$;

-- Intenta reservar un rival para una búsqueda. Serializado con un candado
-- transaccional: dos pedidos simultáneos nunca reservan al mismo rival.
create function public.match_try_pair(p_search_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_s public.match_searches;
  v_last uuid;
  v_rival public.match_searches;
begin
  perform pg_advisory_xact_lock(hashtext('ronda.matchmaking'));
  select * into v_s from public.match_searches where id = p_search_id for update;
  if v_s.status <> 'buscando' then return v_s.rival_search_id; end if;
  -- Último rival (para reducir repeticiones consecutivas).
  select bp2.user_id into v_last
    from public.battle_participants bp join public.battles b on b.id = bp.battle_id
    join public.battle_participants bp2 on bp2.battle_id = b.id and bp2.user_id <> bp.user_id
   where bp.user_id = v_s.user_id and b.kind = 'casual' order by b.created_at desc limit 1;
  select m.* into v_rival
    from public.match_searches m
   where m.status = 'buscando' and m.id <> v_s.id and m.user_id <> v_s.user_id and m.expires_at > now()
     and m.availability = v_s.availability
     and (m.level = v_s.level or (abs(m.level - v_s.level) = 1 and m.accepts_wider and v_s.accepts_wider))
     and not public.is_blocked_between(m.user_id, v_s.user_id)
     and not public.user_in_live_battle(m.user_id)
   order by (m.user_id = v_last), random()  -- primero quien no fue el último rival; al azar dentro del grupo
   limit 1
   for update;
  if not found then return null; end if;
  update public.match_searches set status = 'reservada', rival_search_id = v_rival.id,
    reserved_until = now() + make_interval(secs => public.match_confirm_seconds()) where id = v_s.id;
  update public.match_searches set status = 'reservada', rival_search_id = v_s.id,
    reserved_until = now() + make_interval(secs => public.match_confirm_seconds()) where id = v_rival.id;
  return v_rival.id;
end $$;

create function public.match_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_s public.match_searches;
  v_r public.match_searches;
  v_rival jsonb;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  perform public.match_expire();
  select * into v_s from public.match_searches where user_id = v_uid order by created_at desc limit 1;
  if not found then return jsonb_build_object('status', 'sin_busqueda'); end if;
  if v_s.status = 'buscando' then
    perform public.match_try_pair(v_s.id);
    select * into v_s from public.match_searches where id = v_s.id;
  end if;
  if v_s.rival_search_id is not null then
    select * into v_r from public.match_searches where id = v_s.rival_search_id;
    select jsonb_build_object('alias', p.alias, 'country', p.country, 'level', r.level, 'provisional', r.provisional,
        'confirmed', v_r.confirmed_at is not null)
      into v_rival from public.profiles p join public.competitive_ratings r on r.user_id = p.id where p.id = v_r.user_id;
  end if;
  return jsonb_build_object(
    'id', v_s.id, 'status', v_s.status, 'availability', v_s.availability, 'level', v_s.level,
    'accepts_wider', v_s.accepts_wider, 'expires_at', v_s.expires_at, 'reserved_until', v_s.reserved_until,
    'i_confirmed', v_s.confirmed_at is not null, 'rival', v_rival, 'ended_reason', v_s.ended_reason,
    'battle_public_id', (select public_id from public.battles where id = v_s.battle_id),
    'created_at', v_s.created_at, 'updated_at', v_s.updated_at, 'server_now', now(),
    -- Dato real: cuántas otras personas buscan ahora en tu nivel (nunca inventado).
    'searching_same_level', (select count(*) from public.match_searches m
      where m.status = 'buscando' and m.user_id <> v_uid and m.level = v_s.level and m.expires_at > now())
  );
end $$;

create function public.match_search_start(p_availability text, p_accepts_wider boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_level smallint;
  v_id uuid;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = v_uid and onboarded_at is not null) then
    raise exception 'completa_tu_perfil' using errcode = 'P0001';
  end if;
  if p_availability not in ('ahora', 'acordar_horario') then raise exception 'opcion_invalida' using errcode = 'P0001'; end if;
  if p_availability = 'ahora' and public.user_in_live_battle(v_uid) then
    raise exception 'alguien_ya_esta_en_vivo' using errcode = 'P0001';
  end if;
  perform public.match_expire();
  -- Idempotente: si ya hay una búsqueda activa, se devuelve esa.
  if exists (select 1 from public.match_searches where user_id = v_uid and status in ('buscando', 'reservada')) then
    return public.match_status();
  end if;
  select level into v_level from public.competitive_ratings where user_id = v_uid;
  insert into public.match_searches (user_id, availability, level, accepts_wider, expires_at)
  values (v_uid, p_availability, v_level, coalesce(p_accepts_wider, false), now() + make_interval(mins => public.match_search_minutes()))
  returning id into v_id;
  perform public.match_try_pair(v_id);
  return public.match_status();
end $$;

-- Ampliar a ±1 nivel requiere aceptación explícita (de ambos lados).
create function public.match_search_widen() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  update public.match_searches set accepts_wider = true where user_id = auth.uid() and status = 'buscando';
  return public.match_status();
end $$;

-- Cancelación idempotente. Si había una reserva, el rival vuelve a buscar.
create function public.match_search_cancel() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_s public.match_searches;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtext('ronda.matchmaking'));
  select * into v_s from public.match_searches where user_id = auth.uid() and status in ('buscando', 'reservada') for update;
  if found then
    update public.match_searches set status = 'cancelada', ended_reason = 'cancelada_por_usuario' where id = v_s.id;
    if v_s.rival_search_id is not null then
      update public.match_searches set status = 'buscando', rival_search_id = null, reserved_until = null, confirmed_at = null
       where id = v_s.rival_search_id and status = 'reservada' and expires_at > now();
    end if;
  end if;
  return jsonb_build_object('status', 'cancelada');
end $$;

-- Confirmación bilateral. Con las dos confirmaciones se crea la batalla:
-- «ahora» + «ahora» pasa directo a preparación inmediata; «acordar horario»
-- abre la agenda. Rechazar libera al rival, que sigue buscando.
create function public.match_confirm(p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_s public.match_searches;
  v_r public.match_searches;
  v_b public.battles;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtext('ronda.matchmaking'));
  perform public.match_expire();
  select * into v_s from public.match_searches where user_id = v_uid and status = 'reservada' for update;
  if not found then raise exception 'sin_reserva' using errcode = 'P0001'; end if;
  select * into v_r from public.match_searches where id = v_s.rival_search_id for update;
  if not coalesce(p_accept, false) then
    update public.match_searches set status = 'cancelada', ended_reason = 'rival_rechazado' where id = v_s.id;
    update public.match_searches set status = 'buscando', rival_search_id = null, reserved_until = null, confirmed_at = null
     where id = v_r.id and expires_at > now();
    return jsonb_build_object('status', 'cancelada');
  end if;
  update public.match_searches set confirmed_at = coalesce(confirmed_at, now()) where id = v_s.id;
  if v_r.confirmed_at is null then return public.match_status(); end if;
  -- Ambos confirmaron: reserva atómica de los dos y batalla nueva.
  if v_s.availability = 'ahora' and (public.user_in_live_battle(v_s.user_id) or public.user_in_live_battle(v_r.user_id)) then
    raise exception 'alguien_ya_esta_en_vivo' using errcode = 'P0001';
  end if;
  insert into public.battles (kind, status, visibility, created_by, is_test_data)
  values ('casual', 'rival_confirmado', 'publica', v_r.user_id,
          (select bool_or(is_test_data) from public.profiles where id in (v_s.user_id, v_r.user_id)))
  returning * into v_b;
  insert into public.battle_participants (battle_id, user_id, slot) values (v_b.id, v_r.user_id, 1), (v_b.id, v_s.user_id, 2);
  insert into public.battle_transitions (battle_id, from_status, to_status, event, actor_id, reason, version)
  values (v_b.id, null, 'rival_confirmado', 'emparejamiento', v_uid, 'Búsqueda por nivel: confirmación bilateral', 1);
  insert into public.battle_mode_choices (battle_id, user_id, choice)
  select v_b.id, u, case when v_s.availability = 'ahora' then 'ahora' else 'programar' end from unnest(array[v_s.user_id, v_r.user_id]) u;
  if v_s.availability = 'ahora' then
    perform public.battle_log(v_b, 'preparacion_inmediata', 'elegir_ahora', 'Ambos buscaban batallar ahora');
  else
    perform public.battle_log(v_b, 'programacion_pendiente', 'elegir_programar', 'Ambos buscaban acordar un horario');
  end if;
  update public.match_searches set status = 'confirmada', battle_id = v_b.id where id in (v_s.id, v_r.id);
  return public.match_status();
end $$;

-- ═════════════ Batalla en vivo ═════════════
alter table public.battles
  add column countdown_ends_at timestamptz,
  add column first_slot smallint check (first_slot in (1, 2)),
  add column theme text,
  add column vote_closes_at timestamptz;

-- Presencia (check-in) y «Estoy listo» con la comprobación técnica declarada.
create table public.battle_readiness (
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  checked_in_at timestamptz,
  ready_at timestamptz,
  checks jsonb not null default '{}'::jsonb,
  primary key (battle_id, user_id)
);

-- Visualización registrada por lado (no prueba atención; solo habilita el voto).
create table public.battle_watch (
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seconds_slot1 integer not null default 0,
  seconds_slot2 integer not null default 0,
  last_ping_at timestamptz not null default now(),
  primary key (battle_id, user_id)
);

-- Un voto por usuario y batalla (§13).
create table public.battle_votes (
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  slot smallint not null check (slot in (1, 2)),
  created_at timestamptz not null default now(),
  primary key (battle_id, user_id)
);

-- Un resultado vigente por batalla.
create table public.battle_results (
  battle_id uuid primary key references public.battles (id) on delete cascade,
  outcome text not null check (outcome in ('ganador', 'empate', 'sin_votos', 'ausencia', 'sin_resultado')),
  winner_slot smallint check (winner_slot in (1, 2)),
  official boolean not null default false,  -- casual: nunca cambia la clasificación oficial
  method text not null,
  public_votes jsonb not null default '{"1": 0, "2": 0}'::jsonb,
  detail text,
  decided_at timestamptz not null default now()
);

-- Reloj de turnos en SQL (misma regla que src/lib/domain/battle.ts turnClock).
create function public.battle_turn_at(p_b public.battles, p_at timestamptz) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_turn_ms bigint := ((p_b.format ->> 'seconds_per_turn')::int) * 1000;
  v_total int := ((p_b.format ->> 'rounds')::int) * 2;
  v_elapsed bigint;
  v_idx int;
  v_first smallint := coalesce(p_b.first_slot, 1);
begin
  if p_b.started_at is null then return jsonb_build_object('phase', 'antes'); end if;
  v_elapsed := floor(extract(epoch from (p_at - p_b.started_at)) * 1000);
  if v_elapsed < 0 then return jsonb_build_object('phase', 'antes', 'starts_in_ms', -v_elapsed); end if;
  v_idx := (v_elapsed / v_turn_ms)::int;
  if v_idx >= v_total then return jsonb_build_object('phase', 'terminado'); end if;
  return jsonb_build_object('phase', 'turno', 'turn_index', v_idx, 'round', v_idx / 2 + 1,
    'active_slot', case when v_idx % 2 = 0 then v_first else 3 - v_first end,
    'remaining_ms', v_turn_ms - (v_elapsed % v_turn_ms));
end $$;

create function public.battle_total_seconds(p_b public.battles) returns integer language sql immutable as $$
  select ((p_b.format ->> 'rounds')::int) * 2 * ((p_b.format ->> 'seconds_per_turn')::int)
$$;

-- Visualización mínima por lado para votar: 20 s, o el 60 % de lo que dura cada lado si el formato es más corto.
create function public.battle_min_watch(p_b public.battles) returns integer language sql immutable as $$
  select least(public.vote_min_watch_seconds(),
    floor(((p_b.format ->> 'rounds')::int) * ((p_b.format ->> 'seconds_per_turn')::int) * 0.6)::int)
$$;

-- Cierra una batalla sin evaluación artística (ausencia, vencimiento).
create function public.battle_close_without_result(p_b public.battles, p_outcome text, p_detail text, p_status public.battle_status)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.battle_log(p_b, p_status, case when p_status = 'cancelada' then 'cancelar' else 'ausencia_un_participante' end, p_detail);
  update public.battles set ended_at = now(), cancelled_reason = case when p_status = 'cancelada' then p_detail else cancelled_reason end where id = p_b.id;
  if p_status <> 'cancelada' then
    insert into public.battle_results (battle_id, outcome, official, method, detail)
    values (p_b.id, p_outcome, false, 'regla_de_ausencia', p_detail) on conflict (battle_id) do nothing;
  end if;
end $$;

-- Resultado del voto del público. Idempotente: el resultado existe una sola vez.
create function public.battle_finalize_casual(p_b public.battles) returns void
language plpgsql security definer set search_path = '' as $$
declare v1 int; v2 int;
begin
  select count(*) filter (where slot = 1), count(*) filter (where slot = 2) into v1, v2 from public.battle_votes where battle_id = p_b.id;
  insert into public.battle_results (battle_id, outcome, winner_slot, official, method, public_votes)
  values (p_b.id,
          case when v1 + v2 = 0 then 'sin_votos' when v1 = v2 then 'empate' else 'ganador' end,
          case when v1 > v2 then 1 when v2 > v1 then 2 end,
          false, 'voto_del_publico', jsonb_build_object('1', v1, '2', v2))
  on conflict (battle_id) do nothing;
  if found then
    perform public.battle_log(p_b, 'finalizada', 'resultado_definitivo', 'Cierre del voto del público');
    update public.battles set ended_at = now() where id = p_b.id;
  end if;
end $$;

-- Avance perezoso según plazos persistidos. Lo llama cualquier vista o
-- comando: recargar no reinicia nada y un reinicio del proceso no pierde la batalla.
create function public.battle_tick(p_public_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_b public.battles;
  v_since timestamptz;
  v_present int;
  v_ready int;
begin
  select * into v_b from public.battles where public_id = p_public_id for update;
  if not found or v_b.kind = 'prueba_medios' then return null; end if;

  if v_b.status = 'programada' and v_b.scheduled_start_at - make_interval(mins => public.checkin_open_minutes()) <= now() then
    perform public.battle_log(v_b, 'check_in', 'abrir_check_in', 'Abre el check-in');
    select * into v_b from public.battles where id = v_b.id;
  end if;

  if v_b.status = 'check_in' and now() > v_b.scheduled_start_at + make_interval(mins => public.no_show_tolerance_minutes()) then
    select count(*) filter (where checked_in_at is not null) into v_present from public.battle_readiness where battle_id = v_b.id;
    perform public.battle_close_without_result(v_b, 'ausencia',
      case when coalesce(v_present, 0) = 0 then 'Ningún competidor hizo check-in a tiempo'
           else 'Un competidor no hizo check-in dentro de la tolerancia' end, 'sin_resultado');
    if v_b.kind = 'campeonato' and v_present = 1 then
      -- Avance administrativo de quien se presentó: sin puntuación artística ni puntos (etapa 4).
      perform public.championship_absence_advance(v_b.id);
    end if;
    return 'sin_resultado';
  end if;

  if v_b.status = 'preparacion' and now() > v_b.scheduled_start_at + make_interval(mins => public.no_show_tolerance_minutes() + 5) then
    perform public.battle_close_without_result(v_b, 'ausencia', 'Los competidores no confirmaron «Estoy listo» a tiempo', 'sin_resultado');
    return 'sin_resultado';
  end if;

  if v_b.status = 'preparacion_inmediata' then
    select max(at) into v_since from public.battle_transitions where battle_id = v_b.id and to_status = 'preparacion_inmediata';
    if now() > v_since + make_interval(mins => public.immediate_prep_minutes()) then
      perform public.battle_close_without_result(v_b, 'sin_resultado', 'Venció la preparación: no estuvieron listos los dos', 'cancelada');
      return 'cancelada';
    end if;
  end if;

  if v_b.status = 'cuenta_regresiva' and now() >= v_b.countdown_ends_at then
    update public.battles set started_at = countdown_ends_at where id = v_b.id;
    perform public.battle_log(v_b, 'en_curso', 'cuenta_regresiva_terminada', null);
    select * into v_b from public.battles where id = v_b.id;
  end if;

  if v_b.status = 'en_curso' and now() >= v_b.started_at + make_interval(secs => public.battle_total_seconds(v_b)) then
    update public.battles set vote_closes_at = started_at + make_interval(secs => public.battle_total_seconds(v_b) + public.vote_window_seconds())
     where id = v_b.id;
    perform public.battle_log(v_b, 'evaluacion', 'ultimo_turno_terminado', null);
    select * into v_b from public.battles where id = v_b.id;
  end if;

  if v_b.status = 'evaluacion' and v_b.kind = 'casual' and now() >= v_b.vote_closes_at then
    perform public.battle_finalize_casual(v_b);
    return 'finalizada';
  end if;
  if v_b.status = 'evaluacion' and v_b.kind = 'campeonato' and now() >= v_b.vote_closes_at then
    -- Oficial solo con todas las evaluaciones de jurado y sin impugnación activa (etapa 4).
    return public.championship_try_finalize(v_b.id);
  end if;
  return v_b.status::text;
end $$;

-- Check-in (programadas): con los dos presentes pasa a preparación.
create function public.battle_check_in(p_public_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_b public.battles; v_n int;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  perform public.battle_tick(p_public_id);
  select * into v_b from public.battles where public_id = p_public_id for update;
  if not found or not public.is_battle_participant(v_b.id) then raise exception 'batalla_no_encontrada' using errcode = 'P0002'; end if;
  if v_b.status <> 'check_in' then raise exception 'check_in_no_disponible' using errcode = 'P0001'; end if;
  insert into public.battle_readiness (battle_id, user_id, checked_in_at) values (v_b.id, auth.uid(), now())
  on conflict (battle_id, user_id) do update set checked_in_at = coalesce(public.battle_readiness.checked_in_at, now());
  select count(*) into v_n from public.battle_readiness where battle_id = v_b.id and checked_in_at is not null;
  if v_n = 2 then perform public.battle_log(v_b, 'preparacion', 'ambos_presentes', null); end if;
  return jsonb_build_object('present', v_n);
end $$;

-- «Estoy listo» tras la comprobación técnica. Con los dos listos, el servidor
-- fija la cuenta regresiva, quién empieza y la temática.
create function public.battle_set_ready(p_public_id text, p_ready boolean, p_checks jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_b public.battles; v_n int;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  perform public.battle_tick(p_public_id);
  select * into v_b from public.battles where public_id = p_public_id for update;
  if not found or not public.is_battle_participant(v_b.id) then raise exception 'batalla_no_encontrada' using errcode = 'P0002'; end if;
  if v_b.status not in ('preparacion_inmediata', 'preparacion') then raise exception 'preparacion_no_disponible' using errcode = 'P0001'; end if;
  if p_ready and not (coalesce((p_checks ->> 'camara')::boolean, false) and coalesce((p_checks ->> 'microfono')::boolean, false)
                      and coalesce((p_checks ->> 'auriculares')::boolean, false)) then
    raise exception 'comprobacion_incompleta' using errcode = 'P0001';
  end if;
  insert into public.battle_readiness (battle_id, user_id, checked_in_at, ready_at, checks)
  values (v_b.id, auth.uid(), now(), case when p_ready then now() end, coalesce(p_checks, '{}'::jsonb))
  on conflict (battle_id, user_id) do update set ready_at = case when p_ready then now() end, checks = coalesce(p_checks, '{}'::jsonb);
  select count(*) into v_n from public.battle_readiness where battle_id = v_b.id and ready_at is not null;
  if v_n = 2 then
    -- Procedimiento publicado: empieza el lugar 1 + (hash del enlace mod 2); temática por el mismo método.
    update public.battles set
      countdown_ends_at = now() + make_interval(secs => public.countdown_seconds()),
      first_slot = 1 + (abs(hashtext(public_id || ':inicio')) % 2),
      theme = (public.battle_themes())[1 + abs(hashtext(public_id || ':tema')) % cardinality(public.battle_themes())]
    where id = v_b.id;
    perform public.battle_log(v_b, 'cuenta_regresiva', 'ambos_listos', null);
  end if;
  return jsonb_build_object('ready', v_n);
end $$;

-- Señal de visualización del público durante los turnos.
create function public.battle_watch_ping(p_public_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_b public.battles;
  v_turn jsonb;
  v_w public.battle_watch;
  v_add int;
begin
  if auth.uid() is null then return jsonb_build_object('counted', false); end if;
  perform public.battle_tick(p_public_id);
  select * into v_b from public.battles where public_id = p_public_id;
  if not found or v_b.status <> 'en_curso' or public.is_battle_participant(v_b.id) then return jsonb_build_object('counted', false); end if;
  v_turn := public.battle_turn_at(v_b, now());
  if v_turn ->> 'phase' <> 'turno' then return jsonb_build_object('counted', false); end if;
  select * into v_w from public.battle_watch where battle_id = v_b.id and user_id = auth.uid() for update;
  if not found then
    insert into public.battle_watch (battle_id, user_id) values (v_b.id, auth.uid());
    return jsonb_build_object('counted', true, 'seconds', jsonb_build_array(0, 0));
  end if;
  v_add := least(20, greatest(0, floor(extract(epoch from now() - v_w.last_ping_at))))::int;
  update public.battle_watch set
    seconds_slot1 = seconds_slot1 + case when (v_turn ->> 'active_slot')::int = 1 then v_add else 0 end,
    seconds_slot2 = seconds_slot2 + case when (v_turn ->> 'active_slot')::int = 2 then v_add else 0 end,
    last_ping_at = now()
  where battle_id = v_b.id and user_id = auth.uid() returning * into v_w;
  return jsonb_build_object('counted', true, 'seconds', jsonb_build_array(v_w.seconds_slot1, v_w.seconds_slot2));
end $$;

-- Voto del público: cuenta con perfil, no competidor, visualización mínima de
-- ambos lados, dentro de la ventana y una sola vez.
create function public.battle_vote(p_public_id text, p_slot smallint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_b public.battles; v_w public.battle_watch;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  perform public.battle_tick(p_public_id);
  select * into v_b from public.battles where public_id = p_public_id;
  if not found or (v_b.visibility = 'privada' and not public.is_battle_participant(v_b.id)) then
    raise exception 'batalla_no_encontrada' using errcode = 'P0002';
  end if;
  if public.is_battle_participant(v_b.id) then raise exception 'competidor_no_vota' using errcode = '42501'; end if;
  -- Los jurados asignados (etapa 4) tampoco votan la distinción del público.
  if v_b.kind = 'campeonato' and exists (select 1 from public.judge_assignments where battle_id = v_b.id and judge_id = auth.uid()) then
    raise exception 'jurado_no_vota' using errcode = '42501';
  end if;
  if v_b.kind not in ('casual', 'campeonato') then raise exception 'voto_no_disponible' using errcode = 'P0001'; end if;
  if v_b.status <> 'evaluacion' or now() >= v_b.vote_closes_at then raise exception 'votacion_cerrada' using errcode = 'P0001'; end if;
  if p_slot not in (1, 2) then raise exception 'opcion_invalida' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and onboarded_at is not null) then
    raise exception 'completa_tu_perfil' using errcode = 'P0001';
  end if;
  select * into v_w from public.battle_watch where battle_id = v_b.id and user_id = auth.uid();
  if not found or v_w.seconds_slot1 < public.battle_min_watch(v_b) or v_w.seconds_slot2 < public.battle_min_watch(v_b) then
    raise exception 'visualizacion_insuficiente' using errcode = 'P0001';
  end if;
  insert into public.battle_votes (battle_id, user_id, slot) values (v_b.id, auth.uid(), p_slot);
  return jsonb_build_object('voted', true);
exception when unique_violation then
  raise exception 'voto_duplicado' using errcode = 'P0001';
end $$;

-- Vista en vivo (reloj, preparación, voto y resultado). Los votos parciales
-- nunca se muestran antes del cierre.
create function public.battle_live_view(p_public_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_b public.battles;
  v_my_slot smallint;
  v_w public.battle_watch;
  v_res public.battle_results;
begin
  select * into v_b from public.battles where public_id = p_public_id;
  if not found then return null; end if;
  select slot into v_my_slot from public.battle_participants where battle_id = v_b.id and user_id = v_uid;
  if v_b.visibility = 'privada' and v_my_slot is null then return null; end if;
  select * into v_w from public.battle_watch where battle_id = v_b.id and user_id = v_uid;
  select * into v_res from public.battle_results where battle_id = v_b.id;
  return jsonb_build_object(
    'status', v_b.status, 'server_now', now(), 'countdown_ends_at', v_b.countdown_ends_at,
    'started_at', v_b.started_at, 'first_slot', v_b.first_slot, 'theme', case when v_b.countdown_ends_at is not null then v_b.theme end,
    'total_seconds', public.battle_total_seconds(v_b), 'turn', public.battle_turn_at(v_b, now()),
    'vote_closes_at', v_b.vote_closes_at, 'vote_min_watch_seconds', public.battle_min_watch(v_b),
    'readiness', coalesce((select jsonb_agg(jsonb_build_object('slot', bp.slot, 'checked_in', r.checked_in_at is not null,
        'ready', r.ready_at is not null) order by bp.slot)
      from public.battle_participants bp left join public.battle_readiness r on r.battle_id = bp.battle_id and r.user_id = bp.user_id
      where bp.battle_id = v_b.id), '[]'::jsonb),
    'my_watch', case when v_w.user_id is null then jsonb_build_array(0, 0) else jsonb_build_array(v_w.seconds_slot1, v_w.seconds_slot2) end,
    'my_vote', (select slot from public.battle_votes where battle_id = v_b.id and user_id = v_uid),
    'can_vote_account', v_uid is not null and v_my_slot is null
      and exists (select 1 from public.profiles where id = v_uid and onboarded_at is not null)
      and not (v_b.kind = 'campeonato' and exists (select 1 from public.judge_assignments where battle_id = v_b.id and judge_id = v_uid)),
    'result', case when v_res.battle_id is null then null else jsonb_build_object(
      'outcome', v_res.outcome, 'winner_slot', v_res.winner_slot, 'official', v_res.official, 'method', v_res.method,
      'public_votes', v_res.public_votes, 'detail', v_res.detail, 'decided_at', v_res.decided_at) end
  );
end $$;

-- Historial casual de una persona (para su perfil).
create function public.my_battle_history() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
    select jsonb_build_object('public_id', b.public_id, 'kind', b.kind, 'status', b.status,
      'at', coalesce(b.ended_at, b.scheduled_start_at, b.created_at),
      'rival', (select p.alias from public.battle_participants o join public.profiles p on p.id = o.user_id
                 where o.battle_id = b.id and o.user_id <> auth.uid()),
      'outcome', r.outcome, 'won', r.winner_slot = bp.slot, 'official', r.official) x
    from public.battle_participants bp join public.battles b on b.id = bp.battle_id
    left join public.battle_results r on r.battle_id = b.id
    where bp.user_id = auth.uid() and b.kind <> 'prueba_medios'
    order by b.created_at desc limit 30
  ) s
$$;

-- ═════════════ RLS y privilegios ═════════════
alter table public.match_searches enable row level security;
alter table public.battle_readiness enable row level security;
alter table public.battle_watch enable row level security;
alter table public.battle_votes enable row level security;
alter table public.battle_results enable row level security;

create policy match_searches_own on public.match_searches for select to authenticated using (user_id = auth.uid());
create policy battle_votes_own on public.battle_votes for select to authenticated using (user_id = auth.uid());
create policy battle_watch_own on public.battle_watch for select to authenticated using (user_id = auth.uid());
create policy battle_readiness_participants on public.battle_readiness for select to authenticated using (public.is_battle_participant(battle_id));
create policy battle_results_visible on public.battle_results for select to anon, authenticated
  using (exists (select 1 from public.battles b where b.id = battle_id and (b.visibility = 'publica' or public.is_battle_participant(b.id))));

revoke all on public.match_searches, public.battle_readiness, public.battle_watch, public.battle_votes, public.battle_results from anon, authenticated;
grant select on public.battle_results to anon, authenticated;
grant select on public.match_searches, public.battle_readiness, public.battle_watch, public.battle_votes to authenticated;

revoke execute on function
  public.match_search_minutes(), public.match_confirm_seconds(), public.immediate_prep_minutes(), public.countdown_seconds(),
  public.vote_window_seconds(), public.vote_min_watch_seconds(), public.battle_themes(), public.match_expire(),
  public.user_in_live_battle(uuid), public.match_try_pair(uuid), public.match_status(), public.match_search_start(text, boolean),
  public.match_search_widen(), public.match_search_cancel(), public.match_confirm(boolean),
  public.battle_turn_at(public.battles, timestamptz), public.battle_total_seconds(public.battles), public.battle_min_watch(public.battles),
  public.battle_close_without_result(public.battles, text, text, public.battle_status), public.battle_finalize_casual(public.battles),
  public.battle_tick(text), public.battle_check_in(text), public.battle_set_ready(text, boolean, jsonb),
  public.battle_watch_ping(text), public.battle_vote(text, smallint), public.battle_live_view(text), public.my_battle_history()
  from public, anon, authenticated;

grant execute on function public.battle_tick(text), public.battle_live_view(text), public.battle_watch_ping(text)
  to anon, authenticated;
grant execute on function public.match_status(), public.match_search_start(text, boolean), public.match_search_widen(),
  public.match_search_cancel(), public.match_confirm(boolean), public.battle_check_in(text),
  public.battle_set_ready(text, boolean, jsonb), public.battle_vote(text, smallint), public.my_battle_history()
  to authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
