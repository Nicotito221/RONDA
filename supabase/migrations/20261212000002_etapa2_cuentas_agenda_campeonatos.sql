-- ─────────────────────────────────────────────────────────────
-- RONDA · Etapa 2 · Onboarding, desafíos, agenda versionada,
-- páginas compartibles, catálogo e inscripción a campeonatos.
-- ─────────────────────────────────────────────────────────────

-- ═════════════ Perfil y onboarding ═════════════
alter table public.profiles
  add column interests text[] not null default '{}' check (cardinality(interests) <= 10),
  add column experience text check (experience in ('nuevo', 'intermedio', 'avanzado')),
  add column onboarded_at timestamptz;

alter table public.profile_private
  add column adult_confirmed_at timestamptz,
  add column rules_accepted_version text,
  add column rules_accepted_at timestamptz;

-- Versión vigente de las reglas de la comunidad (se acepta en el onboarding).
create function public.current_rules_version() returns text language sql immutable as $$ select '2026-12' $$;

create function public.complete_onboarding(
  p_alias text, p_country text, p_time_zone text, p_interests text[], p_experience text,
  p_adult boolean, p_rules_version text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  if not coalesce(p_adult, false) then raise exception 'debe_ser_mayor' using errcode = 'P0001'; end if;
  if p_rules_version is distinct from public.current_rules_version() then raise exception 'reglas_no_aceptadas' using errcode = 'P0001'; end if;
  if not public.is_valid_time_zone(p_time_zone) then raise exception 'zona_horaria_invalida' using errcode = 'P0001'; end if;
  if p_alias is null or char_length(p_alias) not between 2 and 24 or p_alias !~ '^[[:alnum:]_.-]+$' then
    raise exception 'alias_invalido' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.profiles where lower(alias) = lower(p_alias) and id <> v_uid) then
    raise exception 'alias_en_uso' using errcode = 'P0001';
  end if;
  update public.profiles
     set alias = p_alias, country = upper(p_country), time_zone = p_time_zone,
         interests = coalesce((select array_agg(distinct i) from unnest(p_interests) i where char_length(i) between 1 and 30), '{}'),
         experience = p_experience, onboarded_at = coalesce(onboarded_at, now())
   where id = v_uid;
  update public.profile_private
     set adult_confirmed_at = coalesce(adult_confirmed_at, now()),
         rules_accepted_version = p_rules_version, rules_accepted_at = now()
   where user_id = v_uid;
  return public.my_profile();
end $$;

-- my_profile ampliado con datos del onboarding.
create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'alias', p.alias, 'country', p.country, 'time_zone', p.time_zone,
    'interests', p.interests, 'experience', p.experience, 'onboarded', p.onboarded_at is not null,
    'is_test_data', p.is_test_data, 'level', r.level, 'rating', r.rating, 'provisional', r.provisional,
    'roles', coalesce((select jsonb_agg(role) from public.user_roles where user_id = p.id), '[]'::jsonb))
  from public.profiles p join public.competitive_ratings r on r.user_id = p.id
  where p.id = auth.uid()
$$;

-- ═════════════ Bloqueos ═════════════
create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

create function public.block_user(p_user_id uuid, p_block boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  if p_block then
    insert into public.user_blocks (blocker_id, blocked_id) values (auth.uid(), p_user_id) on conflict do nothing;
  else
    delete from public.user_blocks where blocker_id = auth.uid() and blocked_id = p_user_id;
  end if;
end $$;

-- Búsqueda de artistas (datos públicos; excluye bloqueos en ambos sentidos).
create function public.search_artists(p_query text default null, p_level smallint default null, p_country text default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'alias'), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'alias', p.alias, 'country', p.country, 'level', r.level,
      'provisional', r.provisional, 'experience', p.experience, 'interests', p.interests, 'is_test_data', p.is_test_data) x
    from public.profiles p join public.competitive_ratings r on r.user_id = p.id
    where p.onboarded_at is not null
      and p.id is distinct from auth.uid()
      and (auth.uid() is null or not public.is_blocked_between(auth.uid(), p.id))
      and (p_query is null or p_query = '' or p.alias ilike '%' || replace(replace(p_query, '%', ''), '_', '\_') || '%')
      and (p_level is null or r.level = p_level)
      and (p_country is null or p_country = '' or p.country = upper(p_country))
    limit 50
  ) s
$$;

-- ═════════════ Batallas: datos de agenda ═════════════
alter table public.battles
  add column duration_minutes smallint not null default 15 check (duration_minutes between 5 and 120),
  add column format jsonb not null default '{"rounds": 2, "seconds_per_turn": 30}'::jsonb,
  add column cancelled_reason text;

-- Qué eligió cada persona: «Batallar ahora» o «Programar batalla».
create table public.battle_mode_choices (
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  choice text not null check (choice in ('ahora', 'programar')),
  chosen_at timestamptz not null default now(),
  primary key (battle_id, user_id)
);

-- Márgenes de agenda (configuración inicial de prueba, §6).
create function public.schedule_prep_minutes() returns integer language sql immutable as $$ select 10 $$;
create function public.schedule_post_minutes() returns integer language sql immutable as $$ select 10 $$;
create function public.checkin_open_minutes() returns integer language sql immutable as $$ select 10 $$;
create function public.no_show_tolerance_minutes() returns integer language sql immutable as $$ select 5 $$;

create function public.battle_live_statuses() returns public.battle_status[] language sql immutable as $$
  select array['preparacion_inmediata', 'check_in', 'preparacion', 'cuenta_regresiva', 'en_curso']::public.battle_status[]
$$;

-- ¿El usuario tiene una cita confirmada que se superpone con [start, start+duration) más márgenes?
create function public.has_schedule_conflict(p_user uuid, p_start timestamptz, p_duration_minutes integer, p_exclude_battle uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.battle_participants bp join public.battles b on b.id = bp.battle_id
    where bp.user_id = p_user
      and b.id is distinct from p_exclude_battle
      and b.scheduled_start_at is not null
      and b.status in ('programada', 'check_in', 'preparacion', 'cuenta_regresiva', 'en_curso')
      and b.scheduled_start_at - make_interval(mins => public.schedule_prep_minutes())
          < p_start + make_interval(mins => p_duration_minutes + public.schedule_post_minutes())
      and p_start - make_interval(mins => public.schedule_prep_minutes())
          < b.scheduled_start_at + make_interval(mins => b.duration_minutes + public.schedule_post_minutes())
  )
$$;

create function public.battle_log(p_battle public.battles, p_to public.battle_status, p_event text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.battles set status = p_to, version = version + 1 where id = p_battle.id;
  insert into public.battle_transitions (battle_id, from_status, to_status, event, actor_id, reason, version)
  values (p_battle.id, p_battle.status, p_to, p_event, auth.uid(), p_reason, p_battle.version + 1);
end $$;

-- ═════════════ Desafíos (rival elegido; el emparejamiento aleatorio llega en la etapa 3) ═════════════
create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references public.profiles (id) on delete cascade,
  to_user uuid not null references public.profiles (id) on delete cascade,
  visibility public.visibility not null default 'publica',
  status text not null default 'pendiente' check (status in ('pendiente', 'aceptado', 'rechazado', 'retirado', 'vencido')),
  battle_id uuid references public.battles (id),
  expires_at timestamptz not null default now() + interval '24 hours',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (from_user <> to_user)
);
-- Un solo desafío pendiente entre dos personas (en cualquier sentido).
create unique index challenges_one_pending_pair on public.challenges
  (least(from_user, to_user), greatest(from_user, to_user)) where status = 'pendiente';

create function public.challenge_create(p_rival_id uuid, p_visibility public.visibility default 'publica') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  if v_uid = p_rival_id then raise exception 'no_podes_desafiarte' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.profiles where id = v_uid and onboarded_at is not null) then
    raise exception 'completa_tu_perfil' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_rival_id and onboarded_at is not null) then
    raise exception 'rival_no_disponible' using errcode = 'P0002';
  end if;
  if public.is_blocked_between(v_uid, p_rival_id) then raise exception 'rival_no_disponible' using errcode = 'P0002'; end if;
  update public.challenges set status = 'vencido', decided_at = now()
   where status = 'pendiente' and expires_at <= now()
     and least(from_user, to_user) = least(v_uid, p_rival_id) and greatest(from_user, to_user) = greatest(v_uid, p_rival_id);
  if (select count(*) from public.challenges where from_user = v_uid and status = 'pendiente' and expires_at > now()) >= 5 then
    raise exception 'demasiados_desafios_pendientes' using errcode = 'P0001';
  end if;
  begin
    insert into public.challenges (from_user, to_user, visibility) values (v_uid, p_rival_id, p_visibility) returning id into v_id;
  exception when unique_violation then
    raise exception 'desafio_ya_pendiente' using errcode = 'P0001';
  end;
  return jsonb_build_object('challenge_id', v_id);
end $$;

-- Aceptar crea la batalla con rival confirmado. Rechazar o retirar la cierra.
create function public.challenge_respond(p_challenge_id uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_c public.challenges;
  v_battle public.battles;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_c from public.challenges where id = p_challenge_id for update;
  if not found or v_c.to_user <> v_uid then raise exception 'desafio_no_encontrado' using errcode = 'P0002'; end if;
  if v_c.status <> 'pendiente' then
    if v_c.status = 'aceptado' and p_accept then
      return jsonb_build_object('public_id', (select public_id from public.battles where id = v_c.battle_id), 'ya_estaba', true);
    end if;
    raise exception 'desafio_cerrado' using errcode = 'P0001';
  end if;
  if v_c.expires_at <= now() then
    update public.challenges set status = 'vencido', decided_at = now() where id = v_c.id;
    raise exception 'desafio_vencido' using errcode = 'P0001';
  end if;
  if not p_accept then
    update public.challenges set status = 'rechazado', decided_at = now() where id = v_c.id;
    return jsonb_build_object('status', 'rechazado');
  end if;
  insert into public.battles (kind, status, visibility, created_by, is_test_data)
  values ('casual', 'rival_confirmado', v_c.visibility, v_c.from_user,
          (select bool_or(is_test_data) from public.profiles where id in (v_c.from_user, v_c.to_user)))
  returning * into v_battle;
  insert into public.battle_participants (battle_id, user_id, slot) values (v_battle.id, v_c.from_user, 1), (v_battle.id, v_c.to_user, 2);
  insert into public.battle_transitions (battle_id, from_status, to_status, event, actor_id, reason, version)
  values (v_battle.id, null, 'rival_confirmado', 'desafio_aceptado', v_uid, null, v_battle.version);
  update public.challenges set status = 'aceptado', battle_id = v_battle.id, decided_at = now() where id = v_c.id;
  return jsonb_build_object('public_id', v_battle.public_id, 'ya_estaba', false);
end $$;

create function public.challenge_withdraw(p_challenge_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.challenges set status = 'retirado', decided_at = now()
   where id = p_challenge_id and from_user = auth.uid() and status = 'pendiente';
  if not found then raise exception 'desafio_no_encontrado' using errcode = 'P0002'; end if;
end $$;

create function public.my_challenges() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'direction', case when c.from_user = auth.uid() then 'enviado' else 'recibido' end,
    'rival_alias', p.alias, 'rival_level', r.level, 'visibility', c.visibility,
    'status', case when c.status = 'pendiente' and c.expires_at <= now() then 'vencido' else c.status end,
    'expires_at', c.expires_at, 'created_at', c.created_at,
    'battle_public_id', (select public_id from public.battles where id = c.battle_id)
  ) order by c.created_at desc), '[]'::jsonb)
  from public.challenges c
  join public.profiles p on p.id = case when c.from_user = auth.uid() then c.to_user else c.from_user end
  join public.competitive_ratings r on r.user_id = p.id
  where auth.uid() in (c.from_user, c.to_user) and c.created_at > now() - interval '30 days'
$$;

-- ═════════════ «Batallar ahora» o «Programar batalla» ═════════════
create function public.battle_choose_mode(p_public_id text, p_choice text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_b public.battles;
  v_n_now integer;
  v_n_prog integer;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  if p_choice not in ('ahora', 'programar') then raise exception 'opcion_invalida' using errcode = 'P0001'; end if;
  select * into v_b from public.battles where public_id = p_public_id for update;
  if not found or not exists (select 1 from public.battle_participants where battle_id = v_b.id and user_id = v_uid) then
    raise exception 'batalla_no_encontrada' using errcode = 'P0002';
  end if;
  if v_b.status <> 'rival_confirmado' then raise exception 'ya_decidido' using errcode = 'P0001'; end if;
  insert into public.battle_mode_choices (battle_id, user_id, choice) values (v_b.id, v_uid, p_choice)
  on conflict (battle_id, user_id) do update set choice = excluded.choice, chosen_at = now();
  select count(*) filter (where choice = 'ahora'), count(*) filter (where choice = 'programar')
    into v_n_now, v_n_prog from public.battle_mode_choices where battle_id = v_b.id;
  if v_n_now = 2 then
    -- Nadie puede estar en dos batallas en vivo a la vez.
    if exists (
      select 1 from public.battle_participants bp join public.battles b on b.id = bp.battle_id
      where bp.user_id in (select user_id from public.battle_participants where battle_id = v_b.id)
        and b.id <> v_b.id and b.kind <> 'prueba_medios' and b.status = any (public.battle_live_statuses())
    ) then
      raise exception 'alguien_ya_esta_en_vivo' using errcode = 'P0001';
    end if;
    perform public.battle_log(v_b, 'preparacion_inmediata', 'elegir_ahora', 'Ambos eligieron batallar ahora');
    return jsonb_build_object('status', 'preparacion_inmediata');
  elsif v_n_prog = 2 then
    perform public.battle_log(v_b, 'programacion_pendiente', 'elegir_programar', 'Ambos eligieron programar');
    return jsonb_build_object('status', 'programacion_pendiente');
  end if;
  return jsonb_build_object('status', 'rival_confirmado');
end $$;

-- ═════════════ Agenda: propuestas versionadas ═════════════
create table public.battle_proposals (
  id uuid primary key default gen_random_uuid(),
  battle_id uuid not null references public.battles (id) on delete cascade,
  version integer not null,
  proposed_by uuid not null references public.profiles (id),
  start_at timestamptz not null,
  duration_minutes smallint not null check (duration_minutes between 5 and 120),
  reference_time_zone text not null check (public.is_valid_time_zone(reference_time_zone)),
  expires_at timestamptz not null,
  state text not null default 'pendiente' check (state in ('pendiente', 'aceptada', 'rechazada', 'reemplazada', 'vencida', 'retirada')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (battle_id, version),
  check (expires_at <= start_at)
);
create unique index battle_proposals_one_pending on public.battle_proposals (battle_id) where state = 'pendiente';

create table public.proposal_acceptances (
  proposal_id uuid not null references public.battle_proposals (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  accepted_at timestamptz not null default now(),
  primary key (proposal_id, user_id)
);

-- Bloquea a los dos participantes en orden fijo (evita interbloqueos) para
-- que la comprobación de solapes y la confirmación sean atómicas.
create function public.lock_participants(p_battle uuid) returns void
language sql security definer set search_path = '' as $$
  select 1 from public.profiles
  where id in (select user_id from public.battle_participants where battle_id = p_battle)
  order by id for update
$$;

create function public.propose_schedule(p_public_id text, p_start_at timestamptz, p_time_zone text, p_duration_minutes smallint default 15)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_b public.battles;
  v_version integer;
  v_id uuid;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_b from public.battles where public_id = p_public_id for update;
  if not found or not exists (select 1 from public.battle_participants where battle_id = v_b.id and user_id = v_uid) then
    raise exception 'batalla_no_encontrada' using errcode = 'P0002';
  end if;
  if v_b.status not in ('programacion_pendiente', 'programada') then raise exception 'no_se_puede_programar' using errcode = 'P0001'; end if;
  if v_b.status = 'programada' and v_b.scheduled_start_at - make_interval(mins => public.checkin_open_minutes()) <= now() then
    raise exception 'check_in_abierto' using errcode = 'P0001';
  end if;
  if not public.is_valid_time_zone(p_time_zone) then raise exception 'zona_horaria_invalida' using errcode = 'P0001'; end if;
  if p_start_at < now() + interval '15 minutes' then raise exception 'horario_muy_cercano' using errcode = 'P0001'; end if;
  if p_start_at > now() + interval '60 days' then raise exception 'horario_muy_lejano' using errcode = 'P0001'; end if;
  if public.has_schedule_conflict(v_uid, p_start_at, p_duration_minutes, v_b.id) then
    raise exception 'solapa_con_tu_agenda' using errcode = 'P0001';
  end if;
  -- La propuesta anterior queda reemplazada; la cita vigente (si la hay) se conserva.
  update public.battle_proposals set state = 'reemplazada', decided_at = now() where battle_id = v_b.id and state = 'pendiente';
  select coalesce(max(version), 0) + 1 into v_version from public.battle_proposals where battle_id = v_b.id;
  insert into public.battle_proposals (battle_id, version, proposed_by, start_at, duration_minutes, reference_time_zone, expires_at)
  values (v_b.id, v_version, v_uid, p_start_at, p_duration_minutes, p_time_zone, least(now() + interval '24 hours', p_start_at))
  returning id into v_id;
  insert into public.proposal_acceptances (proposal_id, user_id) values (v_id, v_uid);
  return jsonb_build_object('version', v_version);
end $$;

create function public.respond_schedule(p_public_id text, p_version integer, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_b public.battles;
  v_p public.battle_proposals;
  v_other uuid;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_b from public.battles where public_id = p_public_id for update;
  if not found or not exists (select 1 from public.battle_participants where battle_id = v_b.id and user_id = v_uid) then
    raise exception 'batalla_no_encontrada' using errcode = 'P0002';
  end if;
  select * into v_p from public.battle_proposals where battle_id = v_b.id and state = 'pendiente' for update;
  if not found or v_p.version <> p_version then raise exception 'version_desactualizada' using errcode = 'P0001'; end if;
  if v_p.expires_at <= now() then
    update public.battle_proposals set state = 'vencida', decided_at = now() where id = v_p.id;
    raise exception 'propuesta_vencida' using errcode = 'P0001';
  end if;
  if v_p.proposed_by = v_uid then raise exception 'esperando_al_rival' using errcode = 'P0001'; end if;
  if not p_accept then
    update public.battle_proposals set state = 'rechazada', decided_at = now() where id = v_p.id;
    return jsonb_build_object('status', v_b.status, 'proposal', 'rechazada');
  end if;

  perform public.lock_participants(v_b.id);
  for v_other in select user_id from public.battle_participants where battle_id = v_b.id loop
    if public.has_schedule_conflict(v_other, v_p.start_at, v_p.duration_minutes, v_b.id) then
      raise exception 'solapa_con_la_agenda_de_un_participante' using errcode = 'P0001';
    end if;
  end loop;
  insert into public.proposal_acceptances (proposal_id, user_id) values (v_p.id, v_uid) on conflict do nothing;
  -- Confirmada solo si ambos aceptaron ESTA versión.
  if (select count(*) from public.proposal_acceptances where proposal_id = v_p.id) < 2 then
    return jsonb_build_object('status', v_b.status, 'proposal', 'pendiente');
  end if;
  update public.battle_proposals set state = 'aceptada', decided_at = now() where id = v_p.id;
  update public.battles
     set scheduled_start_at = v_p.start_at, reference_time_zone = v_p.reference_time_zone, duration_minutes = v_p.duration_minutes
   where id = v_b.id;
  perform public.battle_log(v_b, 'programada',
    case when v_b.status = 'programada' then 'reprogramar_confirmado' else 'confirmar_horario' end,
    'Versión ' || v_p.version || ' aceptada por ambos');
  return jsonb_build_object('status', 'programada', 'proposal', 'aceptada', 'start_at', v_p.start_at);
end $$;

create function public.withdraw_proposal(p_public_id text, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.battle_proposals bp set state = 'retirada', decided_at = now()
    from public.battles b
   where b.id = bp.battle_id and b.public_id = p_public_id and bp.version = p_version
     and bp.state = 'pendiente' and bp.proposed_by = auth.uid();
  if not found then raise exception 'propuesta_no_encontrada' using errcode = 'P0002'; end if;
end $$;

create function public.cancel_battle(p_public_id text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_b public.battles;
begin
  select * into v_b from public.battles where public_id = p_public_id for update;
  if not found or not exists (select 1 from public.battle_participants where battle_id = v_b.id and user_id = auth.uid()) then
    raise exception 'batalla_no_encontrada' using errcode = 'P0002';
  end if;
  if v_b.status not in ('rival_confirmado', 'programacion_pendiente', 'programada', 'preparacion_inmediata', 'check_in') then
    raise exception 'no_se_puede_cancelar' using errcode = 'P0001';
  end if;
  update public.battle_proposals set state = 'retirada', decided_at = now() where battle_id = v_b.id and state = 'pendiente';
  update public.battles set cancelled_reason = left(coalesce(p_reason, ''), 280) where id = v_b.id;
  perform public.battle_log(v_b, 'cancelada', 'cancelar', p_reason);
end $$;

-- ═════════════ Asistencia («Voy a estar») ═════════════
create table public.battle_attendance (
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (battle_id, user_id)
);

create function public.toggle_attendance(p_public_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_b public.battles;
  v_going boolean;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_b from public.battles where public_id = p_public_id;
  if not found or (v_b.visibility = 'privada' and not public.is_battle_participant(v_b.id)) then
    raise exception 'batalla_no_encontrada' using errcode = 'P0002';
  end if;
  if v_b.status in ('finalizada', 'cancelada', 'sin_resultado') then raise exception 'evento_cerrado' using errcode = 'P0001'; end if;
  delete from public.battle_attendance where battle_id = v_b.id and user_id = auth.uid();
  v_going := not found;
  if v_going then insert into public.battle_attendance (battle_id, user_id) values (v_b.id, auth.uid()); end if;
  return jsonb_build_object('going', v_going, 'count', (select count(*) from public.battle_attendance where battle_id = v_b.id));
end $$;

-- ═════════════ Acceso a la sala según agenda ═════════════
-- La sala de una batalla programada abre con el check-in (10 min antes) y
-- cierra tras la duración más una tolerancia. Las salas de prueba, siempre.
create or replace function public.media_request_access(p_public_id text) returns jsonb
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
  if v_battle.kind <> 'prueba_medios' then
    if v_battle.status in ('rival_confirmado', 'programacion_pendiente') then
      return jsonb_build_object('allowed', false, 'error', 'sala_no_abierta');
    end if;
    if v_battle.status = 'programada' and (
         now() < v_battle.scheduled_start_at - make_interval(mins => public.checkin_open_minutes())
      or now() > v_battle.scheduled_start_at + make_interval(mins => v_battle.duration_minutes + 30)) then
      return jsonb_build_object('allowed', false, 'error', 'sala_no_abierta', 'opens_at',
        v_battle.scheduled_start_at - make_interval(mins => public.checkin_open_minutes()));
    end if;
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
  return jsonb_build_object('allowed', true, 'role', v_role, 'slot', v_slot, 'identity', v_identity,
    'room', 'ronda-' || v_battle.id::text, 'battle_status', v_battle.status);
end $$;

-- ═════════════ Vista de la página del encuentro (/b/…) ═════════════
create function public.battle_event_view(p_public_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_b public.battles;
  v_my_slot smallint;
  v_proposal jsonb;
begin
  select * into v_b from public.battles where public_id = p_public_id;
  if not found then return null; end if;
  select slot into v_my_slot from public.battle_participants where battle_id = v_b.id and user_id = v_uid;
  if v_b.visibility = 'privada' and v_my_slot is null then return null; end if;
  if v_my_slot is not null then
    select jsonb_build_object('version', p.version, 'start_at', p.start_at, 'duration_minutes', p.duration_minutes,
      'reference_time_zone', p.reference_time_zone, 'expires_at', p.expires_at,
      'proposed_by_me', p.proposed_by = v_uid,
      'proposed_by_alias', (select alias from public.profiles where id = p.proposed_by),
      'expired', p.expires_at <= now())
      into v_proposal
      from public.battle_proposals p where p.battle_id = v_b.id and p.state = 'pendiente';
  end if;
  return jsonb_build_object(
    'public_id', v_b.public_id, 'kind', v_b.kind, 'status', v_b.status, 'visibility', v_b.visibility,
    'is_test_data', v_b.is_test_data, 'scheduled_start_at', v_b.scheduled_start_at,
    'reference_time_zone', v_b.reference_time_zone, 'duration_minutes', v_b.duration_minutes,
    'format', v_b.format, 'cancelled_reason', v_b.cancelled_reason, 'version', v_b.version,
    'server_now', now(), 'checkin_open_minutes', public.checkin_open_minutes(),
    'my_slot', v_my_slot,
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object('slot', bp.slot, 'alias', p.alias, 'country', p.country,
        'level', r.level, 'provisional', r.provisional,
        'choice', (select choice from public.battle_mode_choices c where c.battle_id = v_b.id and c.user_id = bp.user_id),
        'is_me', bp.user_id = v_uid) order by bp.slot)
      from public.battle_participants bp join public.profiles p on p.id = bp.user_id
      join public.competitive_ratings r on r.user_id = bp.user_id
      where bp.battle_id = v_b.id), '[]'::jsonb),
    'attendance_count', (select count(*) from public.battle_attendance where battle_id = v_b.id),
    'i_attend', exists (select 1 from public.battle_attendance where battle_id = v_b.id and user_id = v_uid),
    'pending_proposal', v_proposal,
    'history', case when v_my_slot is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('version', p.version, 'start_at', p.start_at, 'state',
        case when p.state = 'pendiente' and p.expires_at <= now() then 'vencida' else p.state end,
        'by', (select alias from public.profiles where id = p.proposed_by)) order by p.version desc)
      from public.battle_proposals p where p.battle_id = v_b.id), '[]'::jsonb) end
  );
end $$;

-- Mi agenda: batallas activas, propuestas que esperan mi respuesta y conflictos.
create function public.my_agenda() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'public_id', b.public_id, 'status', b.status, 'kind', b.kind, 'visibility', b.visibility,
    'scheduled_start_at', b.scheduled_start_at, 'reference_time_zone', b.reference_time_zone,
    'duration_minutes', b.duration_minutes,
    'rival_alias', (select p.alias from public.battle_participants o join public.profiles p on p.id = o.user_id
                    where o.battle_id = b.id and o.user_id <> auth.uid()),
    'awaiting_me', exists (select 1 from public.battle_proposals bp where bp.battle_id = b.id and bp.state = 'pendiente'
                           and bp.expires_at > now() and bp.proposed_by <> auth.uid()),
    'my_choice_needed', b.status = 'rival_confirmado' and not exists (
        select 1 from public.battle_mode_choices c where c.battle_id = b.id and c.user_id = auth.uid())
  ) order by b.scheduled_start_at nulls first, b.created_at desc), '[]'::jsonb)
  from public.battles b join public.battle_participants me on me.battle_id = b.id and me.user_id = auth.uid()
  where b.kind <> 'prueba_medios'
    and (b.status not in ('finalizada', 'cancelada', 'sin_resultado') or b.updated_at > now() - interval '7 days')
$$;

-- ═════════════ Campeonatos ═════════════
create type public.tournament_status as enum (
  'borrador', 'publicado', 'inscripcion_abierta', 'inscripcion_cerrada', 'en_curso', 'finalizado', 'cancelado'
);
create type public.registration_status as enum ('confirmada', 'lista_espera', 'cancelada');

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  name text not null check (char_length(name) between 3 and 80),
  description text not null default '',
  organizer_id uuid references public.profiles (id),
  organizer_name text not null default 'RONDA',
  status public.tournament_status not null default 'borrador',
  level_min smallint not null check (level_min between 1 and 10),
  level_max smallint not null check (level_max between 1 and 10),
  size smallint not null check (size in (8, 16)),
  min_participants smallint not null,
  registration_opens_at timestamptz not null,
  registration_closes_at timestamptz not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_zone text not null default 'America/Argentina/Buenos_Aires' check (public.is_valid_time_zone(time_zone)),
  round_windows jsonb not null default '[]'::jsonb,
  battle_format jsonb not null default '{"rounds": 2, "seconds_per_turn": 30}'::jsonb,
  rules_version text not null default '1',
  rules_text text not null default '',
  tiebreak text not null default 'Réplica de una ronda; si persiste, decide el criterio de técnica.',
  absence_policy text not null default 'Tolerancia de 5 minutos; luego avance administrativo sin puntos.',
  seeding_method text not null default 'Sorteo con semilla publicada',
  judges_required smallint not null default 3,
  is_test_data boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (level_min <= level_max),
  check (min_participants between 2 and size),
  check (registration_opens_at < registration_closes_at),
  check (registration_closes_at <= starts_at),
  check (starts_at < ends_at)
);
create trigger tournaments_touch before update on public.tournaments for each row execute function public.touch_updated_at();

create table public.tournament_transitions (
  id bigint generated always as identity primary key,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  from_status public.tournament_status,
  to_status public.tournament_status not null,
  actor_id uuid references public.profiles (id),
  reason text,
  at timestamptz not null default now()
);

create table public.tournament_registrations (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status public.registration_status not null,
  waitlist_position integer,
  coverage_until_at_confirmation timestamptz,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  -- Una inscripción por persona y campeonato.
  unique (tournament_id, user_id),
  check ((status = 'lista_espera') = (waitlist_position is not null))
);
create index tournament_registrations_user_idx on public.tournament_registrations (user_id, status);

-- Transiciones de campeonato: misma tabla que src/lib/domain/tournament.ts.
create function public.tournament_next_status(p_from public.tournament_status, p_event text) returns public.tournament_status
language sql immutable as $$
  select case
    when p_event = 'cancelar' and p_from not in ('finalizado', 'cancelado') then 'cancelado'::public.tournament_status
    when p_from = 'borrador' and p_event = 'publicar' then 'publicado'
    when p_from = 'publicado' and p_event = 'abrir_inscripcion' then 'inscripcion_abierta'
    when p_from = 'inscripcion_abierta' and p_event = 'cerrar_inscripcion' then 'inscripcion_cerrada'
    when p_from = 'inscripcion_cerrada' and p_event = 'abrir_inscripcion' then 'inscripcion_abierta'
    when p_from = 'inscripcion_cerrada' and p_event = 'iniciar' then 'en_curso'
    when p_from = 'en_curso' and p_event = 'finalizar' then 'finalizado'
  end
$$;

-- Plan que rige los límites de la persona (su suscripción, o el plan activo).
create function public.user_plan(p_user uuid) returns public.plans
language sql stable security definer set search_path = '' as $$
  select pl.* from public.plans pl
  where pl.id = coalesce(
    (select s.plan_id from public.subscriptions s where s.user_id = p_user order by s.created_at desc limit 1),
    (select id from public.plans where active order by created_at desc limit 1))
$$;

-- Diagnóstico de elegibilidad (sin efectos): lo usa la UI y la inscripción.
create function public.tournament_eligibility(p_t public.tournaments, p_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_level smallint;
  v_plan public.plans;
  v_cov timestamptz;
begin
  if p_user is null then return 'no_autenticado'; end if;
  if not exists (select 1 from public.profiles where id = p_user and onboarded_at is not null) then return 'completa_tu_perfil'; end if;
  if p_t.status <> 'inscripcion_abierta' or now() < p_t.registration_opens_at or now() >= p_t.registration_closes_at then
    return 'inscripcion_cerrada';
  end if;
  select level into v_level from public.competitive_ratings where user_id = p_user;
  if v_level not between p_t.level_min and p_t.level_max then return 'no_elegible_nivel'; end if;
  v_cov := public.coverage_until(p_user, now());
  if v_cov is null or v_cov <= p_t.starts_at then return 'sin_cobertura_para_el_inicio'; end if;
  v_plan := public.user_plan(p_user);
  if (select count(*) from public.tournament_registrations r join public.tournaments t on t.id = r.tournament_id
      where r.user_id = p_user and r.status = 'confirmada' and t.status not in ('finalizado', 'cancelado'))
     >= coalesce(v_plan.max_active_tournaments, 0) then
    return 'limite_de_torneos';
  end if;
  return 'ok';
end $$;

-- Inscripción atómica: cupo, elegibilidad y cobertura se verifican con el
-- campeonato bloqueado. Sin cupo → lista de espera (no es plaza confirmada).
create function public.tournament_register(p_slug text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_reg public.tournament_registrations;
  v_check text;
  v_taken integer;
  v_pos integer;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_t from public.tournaments where slug = p_slug and status <> 'borrador' for update;
  if not found then raise exception 'campeonato_no_encontrado' using errcode = 'P0002'; end if;
  select * into v_reg from public.tournament_registrations where tournament_id = v_t.id and user_id = v_uid;
  if found and v_reg.status <> 'cancelada' then raise exception 'ya_inscripto' using errcode = 'P0001'; end if;
  v_check := public.tournament_eligibility(v_t, v_uid);
  if v_check <> 'ok' then raise exception '%', v_check using errcode = 'P0001'; end if;
  select count(*) into v_taken from public.tournament_registrations where tournament_id = v_t.id and status = 'confirmada';
  if v_taken < v_t.size then
    insert into public.tournament_registrations (tournament_id, user_id, status, coverage_until_at_confirmation, confirmed_at)
    values (v_t.id, v_uid, 'confirmada', public.coverage_until(v_uid, now()), now())
    on conflict (tournament_id, user_id) do update
      set status = 'confirmada', waitlist_position = null, coverage_until_at_confirmation = excluded.coverage_until_at_confirmation,
          confirmed_at = now(), cancelled_at = null;
    return jsonb_build_object('status', 'confirmada');
  end if;
  select coalesce(max(waitlist_position), 0) + 1 into v_pos from public.tournament_registrations where tournament_id = v_t.id;
  insert into public.tournament_registrations (tournament_id, user_id, status, waitlist_position)
  values (v_t.id, v_uid, 'lista_espera', v_pos)
  on conflict (tournament_id, user_id) do update set status = 'lista_espera', waitlist_position = v_pos, cancelled_at = null, confirmed_at = null;
  return jsonb_build_object('status', 'lista_espera', 'position', v_pos);
end $$;

-- Retirarse antes del inicio. Si libera una plaza, pasa el primero de la
-- lista de espera que siga teniendo cobertura para el inicio.
create function public.tournament_withdraw(p_slug text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_reg public.tournament_registrations;
  r record;
  v_promoted uuid;
begin
  if v_uid is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_t from public.tournaments where slug = p_slug for update;
  if not found then raise exception 'campeonato_no_encontrado' using errcode = 'P0002'; end if;
  if v_t.status in ('en_curso', 'finalizado', 'cancelado') then raise exception 'ya_no_se_puede_retirar' using errcode = 'P0001'; end if;
  select * into v_reg from public.tournament_registrations where tournament_id = v_t.id and user_id = v_uid and status <> 'cancelada' for update;
  if not found then raise exception 'no_inscripto' using errcode = 'P0002'; end if;
  update public.tournament_registrations set status = 'cancelada', waitlist_position = null, cancelled_at = now() where id = v_reg.id;
  if v_reg.status = 'confirmada' then
    for r in select * from public.tournament_registrations
             where tournament_id = v_t.id and status = 'lista_espera' order by waitlist_position for update loop
      if coalesce(public.coverage_until(r.user_id, now()), '-infinity') > v_t.starts_at then
        update public.tournament_registrations
           set status = 'confirmada', waitlist_position = null, confirmed_at = now(),
               coverage_until_at_confirmation = public.coverage_until(r.user_id, now())
         where id = r.id;
        v_promoted := r.user_id;
        exit;
      end if;
    end loop;
  end if;
  return jsonb_build_object('status', 'cancelada', 'promoted', v_promoted is not null);
end $$;

create function public.tournament_card(t public.tournaments) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', t.slug, 'name', t.name, 'status', t.status, 'level_min', t.level_min, 'level_max', t.level_max,
    'size', t.size, 'starts_at', t.starts_at, 'registration_closes_at', t.registration_closes_at, 'time_zone', t.time_zone,
    'organizer_name', t.organizer_name, 'is_test_data', t.is_test_data,
    'seats_taken', (select count(*) from public.tournament_registrations r where r.tournament_id = t.id and r.status = 'confirmada'),
    'my_status', (select status from public.tournament_registrations r where r.tournament_id = t.id and r.user_id = auth.uid() and r.status <> 'cancelada'))
$$;

create function public.tournaments_catalog(p_level smallint default null, p_status text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.tournament_card(t) order by
      case t.status when 'inscripcion_abierta' then 0 when 'publicado' then 1 when 'inscripcion_cerrada' then 2
                    when 'en_curso' then 3 else 4 end, t.starts_at), '[]'::jsonb)
  from public.tournaments t
  where t.status <> 'borrador'
    and (p_level is null or p_level between t.level_min and t.level_max)
    and (p_status is null or p_status = '' or t.status::text = p_status)
$$;

create function public.tournament_detail(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_t public.tournaments;
  v_reg public.tournament_registrations;
begin
  select * into v_t from public.tournaments where slug = p_slug;
  if not found or (v_t.status = 'borrador' and not public.has_role('administrador')) then return null; end if;
  select * into v_reg from public.tournament_registrations where tournament_id = v_t.id and user_id = auth.uid() and status <> 'cancelada';
  return public.tournament_card(v_t) || jsonb_build_object(
    'description', v_t.description, 'min_participants', v_t.min_participants,
    'registration_opens_at', v_t.registration_opens_at, 'ends_at', v_t.ends_at,
    'round_windows', v_t.round_windows, 'battle_format', v_t.battle_format,
    'rules_version', v_t.rules_version, 'rules_text', v_t.rules_text, 'tiebreak', v_t.tiebreak,
    'absence_policy', v_t.absence_policy, 'seeding_method', v_t.seeding_method, 'judges_required', v_t.judges_required,
    'waitlist_count', (select count(*) from public.tournament_registrations where tournament_id = v_t.id and status = 'lista_espera'),
    'my_waitlist_position', v_reg.waitlist_position,
    'eligibility', case when v_reg.id is not null then 'ya_inscripto' else public.tournament_eligibility(v_t, auth.uid()) end,
    'participants', coalesce((select jsonb_agg(jsonb_build_object('alias', p.alias, 'level', cr.level) order by r.confirmed_at)
      from public.tournament_registrations r join public.profiles p on p.id = r.user_id
      join public.competitive_ratings cr on cr.user_id = r.user_id
      where r.tournament_id = v_t.id and r.status = 'confirmada'), '[]'::jsonb)
  );
end $$;

create function public.my_registrations() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.tournament_card(t) || jsonb_build_object('waitlist_position', r.waitlist_position)
                            order by t.starts_at), '[]'::jsonb)
  from public.tournament_registrations r join public.tournaments t on t.id = r.tournament_id
  where r.user_id = auth.uid() and r.status <> 'cancelada'
$$;

-- ═════════════ Administración de campeonatos (rol administrador) ═════════════
create function public.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role('administrador') then raise exception 'permiso_insuficiente' using errcode = '42501'; end if;
end $$;

create function public.admin_tournament_create(
  p_slug text, p_name text, p_description text, p_level_min smallint, p_level_max smallint, p_size smallint,
  p_min_participants smallint, p_registration_opens_at timestamptz, p_registration_closes_at timestamptz,
  p_starts_at timestamptz, p_ends_at timestamptz, p_rules_text text, p_is_test_data boolean default true
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform public.require_admin();
  begin
    insert into public.tournaments (slug, name, description, organizer_id, level_min, level_max, size, min_participants,
      registration_opens_at, registration_closes_at, starts_at, ends_at, rules_text, is_test_data)
    values (p_slug, p_name, coalesce(p_description, ''), auth.uid(), p_level_min, p_level_max, p_size, p_min_participants,
      p_registration_opens_at, p_registration_closes_at, p_starts_at, p_ends_at, coalesce(p_rules_text, ''), coalesce(p_is_test_data, true))
    returning id into v_id;
  exception
    when unique_violation then raise exception 'slug_en_uso' using errcode = 'P0001';
    when check_violation then raise exception 'datos_invalidos' using errcode = 'P0001';
  end;
  insert into public.tournament_transitions (tournament_id, from_status, to_status, actor_id, reason)
  values (v_id, null, 'borrador', auth.uid(), 'Creación');
  return jsonb_build_object('slug', p_slug);
end $$;

create function public.admin_tournament_transition(p_slug text, p_event text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_t public.tournaments;
  v_to public.tournament_status;
begin
  perform public.require_admin();
  select * into v_t from public.tournaments where slug = p_slug for update;
  if not found then raise exception 'campeonato_no_encontrado' using errcode = 'P0002'; end if;
  v_to := public.tournament_next_status(v_t.status, p_event);
  if v_to is null then raise exception 'transicion_invalida' using errcode = 'P0001'; end if;
  if p_event = 'iniciar' and (select count(*) from public.tournament_registrations where tournament_id = v_t.id and status = 'confirmada') < v_t.min_participants then
    raise exception 'cupo_minimo_no_alcanzado' using errcode = 'P0001';
  end if;
  if p_event = 'cancelar' and coalesce(btrim(p_reason), '') = '' then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  update public.tournaments set status = v_to where id = v_t.id;
  insert into public.tournament_transitions (tournament_id, from_status, to_status, actor_id, reason)
  values (v_t.id, v_t.status, v_to, auth.uid(), p_reason);
  return jsonb_build_object('status', v_to);
end $$;

create function public.admin_tournaments() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(public.tournament_card(t) || jsonb_build_object(
      'waitlist_count', (select count(*) from public.tournament_registrations r where r.tournament_id = t.id and r.status = 'lista_espera'),
      'min_participants', t.min_participants) order by t.created_at desc), '[]'::jsonb)
    from public.tournaments t);
end $$;

-- ═════════════ RLS y privilegios ═════════════
alter table public.user_blocks enable row level security;
alter table public.battle_mode_choices enable row level security;
alter table public.challenges enable row level security;
alter table public.battle_proposals enable row level security;
alter table public.proposal_acceptances enable row level security;
alter table public.battle_attendance enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_transitions enable row level security;
alter table public.tournament_registrations enable row level security;

create policy user_blocks_own on public.user_blocks for select to authenticated using (blocker_id = auth.uid());
create policy challenges_own on public.challenges for select to authenticated using (auth.uid() in (from_user, to_user));
create policy battle_mode_choices_visible on public.battle_mode_choices for select to anon, authenticated
  using (exists (select 1 from public.battles b where b.id = battle_id and (b.visibility = 'publica' or public.is_battle_participant(b.id))));
create policy battle_proposals_participants on public.battle_proposals for select to authenticated using (public.is_battle_participant(battle_id));
create policy proposal_acceptances_participants on public.proposal_acceptances for select to authenticated
  using (exists (select 1 from public.battle_proposals p where p.id = proposal_id and public.is_battle_participant(p.battle_id)));
create policy battle_attendance_own on public.battle_attendance for select to authenticated using (user_id = auth.uid());
create policy tournaments_public on public.tournaments for select to anon, authenticated using (status <> 'borrador');
create policy tournament_registrations_own on public.tournament_registrations for select to authenticated using (user_id = auth.uid());

revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- Lectura directa (todo cambio pasa por funciones).
grant select on public.profiles, public.competitive_ratings, public.plans, public.battles, public.battle_participants,
  public.battle_mode_choices, public.tournaments to anon, authenticated;
grant select on public.profile_private, public.user_roles, public.battle_transitions, public.subscriptions, public.payments,
  public.user_blocks, public.challenges, public.battle_proposals, public.proposal_acceptances, public.battle_attendance,
  public.tournament_registrations to authenticated;
grant update (alias, country, time_zone, bio) on public.profiles to authenticated;
grant update (contact_email, birth_date) on public.profile_private to authenticated;

-- Funciones usadas por políticas o llamadas desde el cliente.
grant execute on function public.is_valid_time_zone(text), public.touch_updated_at(), public.new_public_id(),
  public.has_role(public.app_role), public.is_battle_participant(uuid),
  public.media_request_access(text), public.battle_room_view(text), public.battle_event_view(text),
  public.search_artists(text, smallint, text), public.tournaments_catalog(smallint, text), public.tournament_detail(text),
  public.current_rules_version()
  to anon, authenticated;
grant execute on function public.lab_create_media_test(public.visibility), public.lab_join_media_test(text),
  public.billing_begin_checkout(text, text), public.billing_request_cancel(), public.my_billing_summary(), public.my_profile(),
  public.complete_onboarding(text, text, text, text[], text, boolean, text), public.block_user(uuid, boolean),
  public.challenge_create(uuid, public.visibility), public.challenge_respond(uuid, boolean), public.challenge_withdraw(uuid),
  public.my_challenges(), public.battle_choose_mode(text, text), public.propose_schedule(text, timestamptz, text, smallint),
  public.respond_schedule(text, integer, boolean), public.withdraw_proposal(text, integer), public.cancel_battle(text, text),
  public.toggle_attendance(text), public.my_agenda(), public.tournament_register(text), public.tournament_withdraw(text),
  public.my_registrations(),
  public.admin_tournament_create(text, text, text, smallint, smallint, smallint, smallint, timestamptz, timestamptz, timestamptz, timestamptz, text, boolean),
  public.admin_tournament_transition(text, text, text), public.admin_tournaments()
  to authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
