-- ─────────────────────────────────────────────────────────────
-- RONDA · Etapa 4 · Campeonato completo: sorteo publicado, llave,
-- cruces con página propia, jurados con rúbrica congelada,
-- impugnaciones, avance exactamente una vez, Elo auditable,
-- ausencias, incidencias y compensaciones por cancelación.
-- ─────────────────────────────────────────────────────────────

alter table public.tournaments
  add column rubric jsonb not null default '{
    "scale": [1, 10],
    "criteria": [
      {"key": "tecnica", "name": "Técnica", "weight": 25},
      {"key": "flow", "name": "Flow", "weight": 25},
      {"key": "creatividad", "name": "Creatividad", "weight": 25},
      {"key": "respuesta", "name": "Respuesta al rival", "weight": 25}
    ],
    "tiebreak_criterion": "tecnica"
  }'::jsonb,
  add column rubric_frozen_at timestamptz,
  add column allow_immediate boolean not null default true,
  add column champion_id uuid references public.profiles (id);

-- ═════════════ Sorteo y llave ═════════════
-- Método publicado: participantes confirmados ordenados por md5(semilla || id).
-- Cualquiera puede reproducir el orden con la semilla y la lista de ids.
create table public.tournament_draws (
  tournament_id uuid primary key references public.tournaments (id) on delete cascade,
  seed text not null,
  method text not null,
  participants uuid[] not null,
  drawn_order uuid[] not null,
  drawn_by uuid references public.profiles (id),
  drawn_at timestamptz not null default now()
);

create table public.tournament_matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  round smallint not null check (round between 1 and 4),
  position smallint not null check (position >= 0),
  slot_a uuid references public.profiles (id),
  slot_b uuid references public.profiles (id),
  battle_id uuid unique references public.battles (id),
  winner_id uuid references public.profiles (id),
  decided_by text check (decided_by in ('jurado', 'ausencia', 'bye', 'administrativo')),
  decided_at timestamptz,
  window_opens_at timestamptz,
  window_closes_at timestamptz,
  unique (tournament_id, round, position),
  check (winner_id is null or winner_id in (slot_a, slot_b))
);

-- Registro de la llave y de toda intervención (motivo y actor).
create table public.bracket_audit (
  id bigint generated always as identity primary key,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  match_id uuid references public.tournament_matches (id) on delete cascade,
  action text not null,
  detail text,
  reason text,
  actor_id uuid references public.profiles (id),
  at timestamptz not null default now()
);

-- ═════════════ Jurados, evaluaciones e impugnaciones ═════════════
create table public.judge_assignments (
  battle_id uuid not null references public.battles (id) on delete cascade,
  judge_id uuid not null references public.profiles (id) on delete cascade,
  assigned_by uuid references public.profiles (id),
  assigned_at timestamptz not null default now(),
  primary key (battle_id, judge_id)
);

create table public.judge_evaluations (
  battle_id uuid not null references public.battles (id) on delete cascade,
  judge_id uuid not null references public.profiles (id) on delete cascade,
  scores jsonb not null,
  totals jsonb not null,
  winner_slot smallint not null check (winner_slot in (1, 2)),
  submitted_at timestamptz not null default now(),
  primary key (battle_id, judge_id)  -- una evaluación por jurado y batalla
);

create table public.battle_disputes (
  id uuid primary key default gen_random_uuid(),
  battle_id uuid not null references public.battles (id) on delete cascade,
  opened_by uuid not null references public.profiles (id),
  reason text not null check (char_length(reason) between 5 and 500),
  status text not null default 'abierta' check (status in ('abierta', 'resuelta')),
  resolution text,
  resolved_by uuid references public.profiles (id),
  opened_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index battle_disputes_one_open on public.battle_disputes (battle_id) where status = 'abierta';

-- ═════════════ Puntuación competitiva (Elo versionado) ═════════════
create table public.rating_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  battle_id uuid not null references public.battles (id) on delete cascade,
  rating_before integer not null,
  rating_after integer not null,
  level_before smallint not null,
  level_after smallint not null,
  k smallint not null,
  version text not null,
  reason text not null,
  at timestamptz not null default now(),
  unique (user_id, battle_id)  -- una aplicación de puntos por usuario y resultado
);

-- Compensación por campeonato cancelado (se resuelve según la política aceptada).
create table public.tournament_compensations (
  registration_id uuid primary key references public.tournament_registrations (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pendiente' check (status in ('pendiente', 'resuelta')),
  resolution text check (resolution in ('restitucion_de_cupo', 'credito', 'reembolso', 'sin_compensacion')),
  note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- Bandas de nivel (elo-v1): publicadas en /ranking.
create function public.rating_version() returns text language sql immutable as $$ select 'elo-v1' $$;
create function public.level_for_rating(p_rating integer) returns smallint language sql immutable as $$
  select case when p_rating < 1250 then 1 when p_rating < 1400 then 2 when p_rating < 1550 then 3
              when p_rating < 1700 then 4 else 5 end::smallint
$$;

-- ═════════════ Núcleo de la llave ═════════════
create function public.match_of_battle(p_battle uuid) returns public.tournament_matches
language sql stable security definer set search_path = '' as $$
  select * from public.tournament_matches where battle_id = p_battle
$$;

create function public.championship_create_match_battle(p_match uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.tournament_matches;
  v_t public.tournaments;
  v_b public.battles;
begin
  select * into v_m from public.tournament_matches where id = p_match for update;
  select * into v_t from public.tournaments where id = v_m.tournament_id;
  insert into public.battles (kind, status, visibility, created_by, format, is_test_data)
  values ('campeonato', 'rival_confirmado', 'publica', v_t.organizer_id, v_t.battle_format, v_t.is_test_data)
  returning * into v_b;
  insert into public.battle_participants (battle_id, user_id, slot) values (v_b.id, v_m.slot_a, 1), (v_b.id, v_m.slot_b, 2);
  insert into public.battle_transitions (battle_id, from_status, to_status, event, actor_id, reason, version)
  values (v_b.id, null, 'rival_confirmado', 'cruce_de_llave', auth.uid(), 'Cruce de la llave: ronda ' || v_m.round, 1);
  update public.tournament_matches set battle_id = v_b.id where id = v_m.id;
  insert into public.bracket_audit (tournament_id, match_id, action, detail, actor_id)
  values (v_t.id, v_m.id, 'cruce_creado', 'Página del cruce: /b/' || v_b.public_id, auth.uid());
  return v_b.id;
end $$;

-- Avanza al ganador exactamente una vez (idempotente ante recargas y reintentos).
create function public.championship_advance(p_match uuid, p_winner uuid, p_decided_by text, p_reason text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.tournament_matches;
  v_parent public.tournament_matches;
  v_t public.tournaments;
begin
  select * into v_m from public.tournament_matches where id = p_match for update;
  if not found then raise exception 'cruce_inexistente' using errcode = 'P0002'; end if;
  if v_m.winner_id is not null then return false; end if;
  if p_winner is null or p_winner not in (v_m.slot_a, v_m.slot_b) then raise exception 'ganador_no_participa' using errcode = 'P0001'; end if;
  update public.tournament_matches set winner_id = p_winner, decided_by = p_decided_by, decided_at = now() where id = v_m.id;
  insert into public.bracket_audit (tournament_id, match_id, action, detail, reason, actor_id)
  values (v_m.tournament_id, v_m.id, 'avance', (select alias from public.profiles where id = p_winner) || ' avanza (' || p_decided_by || ')', p_reason, auth.uid());
  select * into v_parent from public.tournament_matches
   where tournament_id = v_m.tournament_id and round = v_m.round + 1 and position = v_m.position / 2 for update;
  if not found then
    -- Final decidida: campeón y cierre del campeonato.
    select * into v_t from public.tournaments where id = v_m.tournament_id for update;
    update public.tournaments set champion_id = p_winner, status = 'finalizado' where id = v_t.id;
    insert into public.tournament_transitions (tournament_id, from_status, to_status, actor_id, reason)
    values (v_t.id, v_t.status, 'finalizado', auth.uid(), 'Final decidida');
    return true;
  end if;
  if v_m.position % 2 = 0 then
    update public.tournament_matches set slot_a = p_winner where id = v_parent.id returning * into v_parent;
  else
    update public.tournament_matches set slot_b = p_winner where id = v_parent.id returning * into v_parent;
  end if;
  if v_parent.slot_a is not null and v_parent.slot_b is not null and v_parent.battle_id is null then
    perform public.championship_create_match_battle(v_parent.id);
  end if;
  return true;
end $$;

-- Inicio: sorteo con semilla publicada, llave completa, byes y rúbrica congelada.
create function public.admin_tournament_start(p_slug text, p_seed text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_t public.tournaments;
  v_ids uuid[];
  v_order uuid[];
  v_n int;
  v_half int;
  v_rounds int;
  v_r int;
  v_p int;
  v_win jsonb;
  v_m public.tournament_matches;
begin
  perform public.require_admin();
  if coalesce(btrim(p_seed), '') = '' or char_length(p_seed) > 64 then raise exception 'semilla_invalida' using errcode = 'P0001'; end if;
  select * into v_t from public.tournaments where slug = p_slug for update;
  if not found then raise exception 'campeonato_no_encontrado' using errcode = 'P0002'; end if;
  if v_t.status <> 'inscripcion_cerrada' then raise exception 'transicion_invalida' using errcode = 'P0001'; end if;
  select array_agg(user_id order by user_id) into v_ids from public.tournament_registrations
   where tournament_id = v_t.id and status = 'confirmada';
  v_n := coalesce(cardinality(v_ids), 0);
  v_half := v_t.size / 2;
  if v_n < greatest(v_t.min_participants, v_half) then raise exception 'cupo_minimo_no_alcanzado' using errcode = 'P0001'; end if;
  select array_agg(u order by md5(p_seed || u::text)) into v_order from unnest(v_ids) u;
  insert into public.tournament_draws (tournament_id, seed, method, participants, drawn_order, drawn_by)
  values (v_t.id, p_seed, 'Orden por md5(semilla || id) de los confirmados; los primeros ocupan la esquina A de cada cruce y el resto la B; sin rival = pase directo', v_ids, v_order, auth.uid());
  v_rounds := case v_t.size when 8 then 3 else 4 end;
  for v_r in 1..v_rounds loop
    v_win := (select w from jsonb_array_elements(v_t.round_windows) w where (w ->> 'round')::int = v_r limit 1);
    for v_p in 0..(v_t.size / (2 ^ v_r))::int - 1 loop
      insert into public.tournament_matches (tournament_id, round, position, window_opens_at, window_closes_at)
      values (v_t.id, v_r, v_p, (v_win ->> 'opens_at')::timestamptz, (v_win ->> 'closes_at')::timestamptz);
    end loop;
  end loop;
  for v_p in 1..v_n loop
    if v_p <= v_half then
      update public.tournament_matches set slot_a = v_order[v_p] where tournament_id = v_t.id and round = 1 and position = v_p - 1;
    else
      update public.tournament_matches set slot_b = v_order[v_p] where tournament_id = v_t.id and round = 1 and position = v_p - 1 - v_half;
    end if;
  end loop;
  update public.tournaments set status = 'en_curso', rubric_frozen_at = now() where id = v_t.id;
  insert into public.tournament_transitions (tournament_id, from_status, to_status, actor_id, reason)
  values (v_t.id, v_t.status, 'en_curso', auth.uid(), 'Sorteo publicado con semilla ' || p_seed);
  insert into public.bracket_audit (tournament_id, action, detail, actor_id)
  values (v_t.id, 'sorteo', 'Semilla ' || p_seed || ', ' || v_n || ' participantes', auth.uid());
  for v_m in select * from public.tournament_matches where tournament_id = v_t.id and round = 1 order by position loop
    if v_m.slot_b is null then
      perform public.championship_advance(v_m.id, v_m.slot_a, 'bye', 'Pase directo por cupo incompleto');
    else
      perform public.championship_create_match_battle(v_m.id);
    end if;
  end loop;
  return jsonb_build_object('status', 'en_curso', 'participants', v_n);
end $$;

-- Iniciar o finalizar a mano no reemplaza al sorteo ni a la llave.
create function public.tournaments_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'en_curso' and old.status <> 'en_curso'
     and not exists (select 1 from public.tournament_draws where tournament_id = new.id) then
    raise exception 'usar_sorteo' using errcode = 'P0001';
  end if;
  if new.status = 'finalizado' and old.status <> 'finalizado' and new.champion_id is null then
    raise exception 'llave_incompleta' using errcode = 'P0001';
  end if;
  if new.status = 'cancelado' and old.status <> 'cancelado' then
    insert into public.tournament_compensations (registration_id, tournament_id, user_id)
    select r.id, r.tournament_id, r.user_id from public.tournament_registrations r
     where r.tournament_id = new.id and r.status = 'confirmada'
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger tournaments_guard before update of status on public.tournaments
for each row execute function public.tournaments_guard();

-- Cruces: «ahora» solo con jurados asignados y si el reglamento lo permite;
-- horarios dentro de la ventana de la ronda.
create function public.championship_mode_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_m public.tournament_matches; v_t public.tournaments;
begin
  v_m := public.match_of_battle(new.battle_id);
  if v_m.id is null or new.choice <> 'ahora' then return new; end if;
  select * into v_t from public.tournaments where id = v_m.tournament_id;
  if not v_t.allow_immediate then raise exception 'reglamento_no_permite_ahora' using errcode = 'P0001'; end if;
  if (select count(*) from public.judge_assignments where battle_id = new.battle_id) < v_t.judges_required then
    raise exception 'jurados_no_disponibles' using errcode = 'P0001';
  end if;
  if (v_m.window_opens_at is not null and now() < v_m.window_opens_at) or (v_m.window_closes_at is not null and now() > v_m.window_closes_at) then
    raise exception 'fuera_de_la_ventana_de_ronda' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger battle_mode_choices_championship before insert or update on public.battle_mode_choices
for each row execute function public.championship_mode_guard();

create function public.championship_proposal_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_m public.tournament_matches;
begin
  v_m := public.match_of_battle(new.battle_id);
  if v_m.id is null then return new; end if;
  if (v_m.window_opens_at is not null and new.start_at < v_m.window_opens_at)
     or (v_m.window_closes_at is not null and new.start_at + make_interval(mins => new.duration_minutes) > v_m.window_closes_at) then
    raise exception 'fuera_de_la_ventana_de_ronda' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger battle_proposals_championship before insert on public.battle_proposals
for each row execute function public.championship_proposal_guard();

-- ═════════════ Elo ═════════════
create function public.apply_elo(p_battle uuid, p_winner_slot smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_w uuid; v_l uuid;
  rw public.competitive_ratings; rl public.competitive_ratings;
  kw int; kl int; ew numeric; nw int; nl int;
begin
  select user_id into v_w from public.battle_participants where battle_id = p_battle and slot = p_winner_slot;
  select user_id into v_l from public.battle_participants where battle_id = p_battle and slot = 3 - p_winner_slot;
  if exists (select 1 from public.rating_changes where battle_id = p_battle) then return; end if;
  select * into rw from public.competitive_ratings where user_id = v_w for update;
  select * into rl from public.competitive_ratings where user_id = v_l for update;
  kw := case when rw.provisional then 48 else 32 end;
  kl := case when rl.provisional then 48 else 32 end;
  ew := 1 / (1 + power(10::numeric, (rl.rating - rw.rating) / 400.0));
  nw := rw.rating + round(kw * (1 - ew));
  nl := rl.rating + round(kl * (0 - (1 - ew)));
  insert into public.rating_changes (user_id, battle_id, rating_before, rating_after, level_before, level_after, k, version, reason)
  values (v_w, p_battle, rw.rating, nw, rw.level, public.level_for_rating(nw), kw, public.rating_version(), 'Victoria oficial de campeonato'),
         (v_l, p_battle, rl.rating, nl, rl.level, public.level_for_rating(nl), kl, public.rating_version(), 'Derrota oficial de campeonato');
  update public.competitive_ratings set rating = nw, level = public.level_for_rating(nw), games_played = games_played + 1,
    provisional = games_played + 1 < 5, updated_at = now() where user_id = v_w;
  update public.competitive_ratings set rating = nl, level = public.level_for_rating(nl), games_played = games_played + 1,
    provisional = games_played + 1 < 5, updated_at = now() where user_id = v_l;
end $$;

-- ═════════════ Evaluación y cierre oficial ═════════════
create function public.judge_submit_evaluation(p_public_id text, p_scores jsonb, p_tiebreak_slot smallint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_b public.battles;
  v_m public.tournament_matches;
  v_t public.tournaments;
  v_c jsonb;
  v_s text;
  v_val numeric;
  v_tot1 numeric := 0;
  v_tot2 numeric := 0;
  v_tb text;
  v_winner smallint;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  perform public.battle_tick(p_public_id);
  select * into v_b from public.battles where public_id = p_public_id;
  if not found then raise exception 'batalla_no_encontrada' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.judge_assignments where battle_id = v_b.id and judge_id = auth.uid()) then
    raise exception 'jurado_no_asignado' using errcode = '42501';
  end if;
  if v_b.status <> 'evaluacion' then raise exception 'evaluacion_no_disponible' using errcode = 'P0001'; end if;
  v_m := public.match_of_battle(v_b.id);
  select * into v_t from public.tournaments where id = v_m.tournament_id;
  for v_c in select * from jsonb_array_elements(v_t.rubric -> 'criteria') loop
    foreach v_s in array array['1', '2'] loop
      begin
        v_val := (p_scores -> v_s ->> (v_c ->> 'key'))::numeric;
      exception when others then v_val := null;
      end;
      if v_val is null or v_val <> trunc(v_val) or v_val < (v_t.rubric -> 'scale' ->> 0)::int or v_val > (v_t.rubric -> 'scale' ->> 1)::int then
        raise exception 'puntaje_invalido' using errcode = 'P0001';
      end if;
      if v_s = '1' then v_tot1 := v_tot1 + v_val * (v_c ->> 'weight')::numeric / 100;
      else v_tot2 := v_tot2 + v_val * (v_c ->> 'weight')::numeric / 100; end if;
    end loop;
  end loop;
  v_tb := v_t.rubric ->> 'tiebreak_criterion';
  v_winner := case when v_tot1 > v_tot2 then 1 when v_tot2 > v_tot1 then 2
                   when (p_scores -> '1' ->> v_tb)::int > (p_scores -> '2' ->> v_tb)::int then 1
                   when (p_scores -> '2' ->> v_tb)::int > (p_scores -> '1' ->> v_tb)::int then 2
                   else p_tiebreak_slot end;
  if v_winner is null or v_winner not in (1, 2) then raise exception 'empate_requiere_desempate' using errcode = 'P0001'; end if;
  begin
    insert into public.judge_evaluations (battle_id, judge_id, scores, totals, winner_slot)
    values (v_b.id, auth.uid(), p_scores, jsonb_build_object('1', round(v_tot1, 2), '2', round(v_tot2, 2)), v_winner);
  exception when unique_violation then
    raise exception 'evaluacion_duplicada' using errcode = 'P0001';
  end;
  perform public.battle_tick(p_public_id);
  return jsonb_build_object('winner_slot', v_winner, 'totals', jsonb_build_object('1', round(v_tot1, 2), '2', round(v_tot2, 2)));
end $$;

-- Cierre oficial: todas las evaluaciones, voto del público cerrado y sin
-- impugnación activa. El resultado, los puntos y el avance ocurren una sola vez.
create function public.championship_try_finalize(p_battle uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_b public.battles;
  v_m public.tournament_matches;
  v_t public.tournaments;
  v_n int; j1 int; j2 int; v1 int; v2 int;
  v_winner smallint;
begin
  select * into v_b from public.battles where id = p_battle for update;
  if v_b.status <> 'evaluacion' or now() < v_b.vote_closes_at then return v_b.status::text; end if;
  v_m := public.match_of_battle(v_b.id);
  if v_m.id is null then return v_b.status::text; end if;
  select * into v_t from public.tournaments where id = v_m.tournament_id;
  select count(*), count(*) filter (where winner_slot = 1), count(*) filter (where winner_slot = 2)
    into v_n, j1, j2 from public.judge_evaluations where battle_id = v_b.id;
  if v_n < v_t.judges_required then return 'evaluacion'; end if;  -- «Resultado pendiente»
  if exists (select 1 from public.battle_disputes where battle_id = v_b.id and status = 'abierta') then return 'evaluacion'; end if;
  v_winner := case when j1 > j2 then 1 when j2 > j1 then 2 end;
  if v_winner is null then return 'evaluacion'; end if;  -- empate de jurados: incidencia (réplica)
  select count(*) filter (where slot = 1), count(*) filter (where slot = 2) into v1, v2 from public.battle_votes where battle_id = v_b.id;
  insert into public.battle_results (battle_id, outcome, winner_slot, official, method, public_votes, detail)
  values (v_b.id, 'ganador', v_winner, true, 'jurado', jsonb_build_object('1', v1, '2', v2),
          'Jurados ' || j1 || ' a ' || j2 || '. Distinción del público: ' ||
          case when v1 + v2 = 0 then 'sin votos' when v1 = v2 then 'empate' when v1 > v2 then 'esquina A' else 'esquina B' end)
  on conflict (battle_id) do nothing;
  if not found then return 'finalizada'; end if;
  perform public.battle_log(v_b, 'finalizada', 'resultado_definitivo', 'Evaluación de jurados completa');
  update public.battles set ended_at = now() where id = v_b.id;
  perform public.apply_elo(v_b.id, v_winner);
  perform public.championship_advance(v_m.id,
    (select user_id from public.battle_participants where battle_id = v_b.id and slot = v_winner), 'jurado');
  return 'finalizada';
end $$;

-- Ausencia de un competidor: avance administrativo sin puntuación ni puntos.
create function public.championship_absence_advance(p_battle uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_m public.tournament_matches; v_present uuid;
begin
  v_m := public.match_of_battle(p_battle);
  if v_m.id is null then return; end if;
  select r.user_id into v_present from public.battle_readiness r where r.battle_id = p_battle and r.checked_in_at is not null;
  if v_present is not null then
    perform public.championship_advance(v_m.id, v_present, 'ausencia', 'Ausencia del rival dentro de la tolerancia publicada');
  end if;
end $$;

-- ═════════════ Impugnaciones ═════════════
create function public.battle_dispute_open(p_public_id text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_b public.battles; v_id uuid;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_b from public.battles where public_id = p_public_id;
  if not found or not public.is_battle_participant(v_b.id) then raise exception 'batalla_no_encontrada' using errcode = 'P0002'; end if;
  if v_b.kind <> 'campeonato' or v_b.status not in ('en_curso', 'evaluacion') then raise exception 'impugnacion_no_disponible' using errcode = 'P0001'; end if;
  if char_length(coalesce(btrim(p_reason), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  begin
    insert into public.battle_disputes (battle_id, opened_by, reason) values (v_b.id, auth.uid(), btrim(p_reason)) returning id into v_id;
  exception when unique_violation then raise exception 'impugnacion_ya_abierta' using errcode = 'P0001';
  end;
  return jsonb_build_object('id', v_id);
end $$;

create function public.admin_dispute_resolve(p_id uuid, p_resolution text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_d public.battle_disputes;
begin
  perform public.require_admin();
  if char_length(coalesce(btrim(p_resolution), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  update public.battle_disputes set status = 'resuelta', resolution = btrim(p_resolution), resolved_by = auth.uid(), resolved_at = now()
   where id = p_id and status = 'abierta' returning * into v_d;
  if not found then raise exception 'impugnacion_no_encontrada' using errcode = 'P0002'; end if;
  perform public.battle_tick((select public_id from public.battles where id = v_d.battle_id));
  return jsonb_build_object('status', 'resuelta');
end $$;

-- ═════════════ Administración de cruces ═════════════
create function public.admin_assign_judge(p_public_id text, p_judge uuid, p_assign boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_b public.battles; v_m public.tournament_matches;
begin
  perform public.require_admin();
  select * into v_b from public.battles where public_id = p_public_id;
  v_m := public.match_of_battle(v_b.id);
  if v_m.id is null then raise exception 'batalla_no_encontrada' using errcode = 'P0002'; end if;
  if not p_assign then
    if v_b.status in ('evaluacion', 'finalizada') then raise exception 'jurado_ya_evaluando' using errcode = 'P0001'; end if;
    delete from public.judge_assignments where battle_id = v_b.id and judge_id = p_judge;
  else
    if not exists (select 1 from public.user_roles where user_id = p_judge and role = 'jurado') then raise exception 'no_es_jurado' using errcode = 'P0001'; end if;
    if exists (select 1 from public.battle_participants where battle_id = v_b.id and user_id = p_judge) then raise exception 'conflicto_de_interes' using errcode = 'P0001'; end if;
    insert into public.judge_assignments (battle_id, judge_id, assigned_by) values (v_b.id, p_judge, auth.uid()) on conflict do nothing;
  end if;
  insert into public.bracket_audit (tournament_id, match_id, action, detail, actor_id)
  values (v_m.tournament_id, v_m.id, case when p_assign then 'jurado_asignado' else 'jurado_quitado' end,
          (select alias from public.profiles where id = p_judge), auth.uid());
  return jsonb_build_object('judges', (select count(*) from public.judge_assignments where battle_id = v_b.id));
end $$;

-- Intervención excepcional con motivo: avance administrativo (sin puntos).
create function public.admin_match_advance(p_match uuid, p_winner uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_m public.tournament_matches; v_b public.battles;
begin
  perform public.require_admin();
  if char_length(coalesce(btrim(p_reason), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  select * into v_m from public.tournament_matches where id = p_match for update;
  if not found then raise exception 'cruce_inexistente' using errcode = 'P0002'; end if;
  if v_m.winner_id is not null then raise exception 'resultado_ya_aplicado' using errcode = 'P0001'; end if;
  select * into v_b from public.battles where id = v_m.battle_id for update;
  if found and v_b.status not in ('finalizada', 'cancelada', 'sin_resultado') then
    perform public.battle_log(v_b, 'sin_resultado', 'evaluacion_incompleta', 'Resolución administrativa: ' || btrim(p_reason));
    insert into public.battle_results (battle_id, outcome, official, method, detail)
    values (v_b.id, 'sin_resultado', false, 'administrativo', btrim(p_reason)) on conflict do nothing;
  end if;
  perform public.championship_advance(v_m.id, p_winner, 'administrativo', btrim(p_reason));
  return jsonb_build_object('advanced', true);
end $$;

-- Falla verificada de la plataforma: el cruce se vuelve a jugar en una batalla nueva.
create function public.admin_match_rebattle(p_match uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_m public.tournament_matches; v_b public.battles; v_new uuid;
begin
  perform public.require_admin();
  if char_length(coalesce(btrim(p_reason), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  select * into v_m from public.tournament_matches where id = p_match for update;
  if not found then raise exception 'cruce_inexistente' using errcode = 'P0002'; end if;
  if v_m.winner_id is not null then raise exception 'resultado_ya_aplicado' using errcode = 'P0001'; end if;
  select * into v_b from public.battles where id = v_m.battle_id for update;
  if found and v_b.status not in ('cancelada', 'sin_resultado', 'suspendida') then raise exception 'batalla_en_juego' using errcode = 'P0001'; end if;
  if found and v_b.status = 'suspendida' then
    perform public.battle_log(v_b, 'cancelada', 'cancelar', 'Se reprograma por incidencia: ' || btrim(p_reason));
  end if;
  update public.tournament_matches set battle_id = null where id = v_m.id;
  v_new := public.championship_create_match_battle(v_m.id);
  -- Los jurados asignados se conservan en la batalla nueva.
  insert into public.judge_assignments (battle_id, judge_id, assigned_by)
  select v_new, judge_id, auth.uid() from public.judge_assignments where battle_id = v_b.id on conflict do nothing;
  insert into public.bracket_audit (tournament_id, match_id, action, detail, reason, actor_id)
  values (v_m.tournament_id, v_m.id, 'cruce_reprogramado', 'Nueva batalla para el cruce', btrim(p_reason), auth.uid());
  return jsonb_build_object('public_id', (select public_id from public.battles where id = v_new));
end $$;

create function public.admin_compensation_resolve(p_registration uuid, p_resolution text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  update public.tournament_compensations set status = 'resuelta', resolution = p_resolution, note = p_note, resolved_at = now()
   where registration_id = p_registration and status = 'pendiente';
  if not found then raise exception 'compensacion_no_encontrada' using errcode = 'P0002'; end if;
  return jsonb_build_object('status', 'resuelta');
end $$;

-- ═════════════ Vistas ═════════════
create function public.match_json(m public.tournament_matches) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'round', m.round, 'position', m.position,
    'a', (select jsonb_build_object('alias', p.alias, 'level', r.level) from public.profiles p join public.competitive_ratings r on r.user_id = p.id where p.id = m.slot_a),
    'b', (select jsonb_build_object('alias', p.alias, 'level', r.level) from public.profiles p join public.competitive_ratings r on r.user_id = p.id where p.id = m.slot_b),
    'winner', case when m.winner_id is null then null when m.winner_id = m.slot_a then 'a' else 'b' end,
    'decided_by', m.decided_by, 'window_opens_at', m.window_opens_at, 'window_closes_at', m.window_closes_at,
    'battle', (select jsonb_build_object('public_id', b.public_id, 'status', b.status, 'scheduled_start_at', b.scheduled_start_at,
                 'judges', (select count(*) from public.judge_assignments j where j.battle_id = b.id))
               from public.battles b where b.id = m.battle_id),
    'mine', auth.uid() in (m.slot_a, m.slot_b))
$$;

create function public.tournament_bracket(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_t public.tournaments; v_d public.tournament_draws;
begin
  select * into v_t from public.tournaments where slug = p_slug;
  if not found or v_t.status = 'borrador' then return null; end if;
  select * into v_d from public.tournament_draws where tournament_id = v_t.id;
  return jsonb_build_object(
    'rubric', v_t.rubric, 'rubric_frozen_at', v_t.rubric_frozen_at, 'judges_required', v_t.judges_required,
    'champion', (select alias from public.profiles where id = v_t.champion_id),
    'draw', case when v_d.tournament_id is null then null else jsonb_build_object('seed', v_d.seed, 'method', v_d.method,
      'drawn_at', v_d.drawn_at, 'participant_ids', to_jsonb(v_d.participants)) end,
    'matches', coalesce((select jsonb_agg(public.match_json(m) order by m.round, m.position)
      from public.tournament_matches m where m.tournament_id = v_t.id), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'detail', a.detail, 'reason', a.reason, 'at', a.at) order by a.at desc)
      from (select * from public.bracket_audit where tournament_id = v_t.id order by at desc limit 30) a), '[]'::jsonb)
  );
end $$;

-- «Tu próximo cruce» (sale de la llave, nunca de la cola aleatoria).
create function public.my_next_matches() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.match_json(m) || jsonb_build_object('tournament', t.name, 'slug', t.slug,
      'rival', (select alias from public.profiles where id = case when m.slot_a = auth.uid() then m.slot_b else m.slot_a end))
    order by m.round), '[]'::jsonb)
  from public.tournament_matches m join public.tournaments t on t.id = m.tournament_id
  where auth.uid() in (m.slot_a, m.slot_b) and m.winner_id is null and t.status = 'en_curso'
$$;

-- Información de campeonato para la página del cruce.
create function public.championship_battle_info(p_public_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_b public.battles; v_m public.tournament_matches; v_t public.tournaments; v_rounds int;
begin
  select * into v_b from public.battles where public_id = p_public_id;
  if not found then return null; end if;
  v_m := public.match_of_battle(v_b.id);
  if v_m.id is null then return null; end if;
  select * into v_t from public.tournaments where id = v_m.tournament_id;
  v_rounds := case v_t.size when 8 then 3 else 4 end;
  return jsonb_build_object(
    'tournament', v_t.name, 'slug', v_t.slug, 'round', v_m.round,
    'round_name', case v_rounds - v_m.round when 0 then 'Final' when 1 then 'Semifinal' when 2 then 'Cuartos' else 'Octavos' end,
    'window_opens_at', v_m.window_opens_at, 'window_closes_at', v_m.window_closes_at,
    'judges_required', v_t.judges_required,
    'judges_assigned', (select count(*) from public.judge_assignments where battle_id = v_b.id),
    'evaluations', (select count(*) from public.judge_evaluations where battle_id = v_b.id),
    'i_am_judge', exists (select 1 from public.judge_assignments where battle_id = v_b.id and judge_id = auth.uid()),
    'my_evaluation', (select jsonb_build_object('scores', e.scores, 'totals', e.totals, 'winner_slot', e.winner_slot)
                       from public.judge_evaluations e where e.battle_id = v_b.id and e.judge_id = auth.uid()),
    'rubric', v_t.rubric, 'allow_immediate', v_t.allow_immediate,
    'open_dispute', exists (select 1 from public.battle_disputes where battle_id = v_b.id and status = 'abierta'),
    'my_open_dispute', exists (select 1 from public.battle_disputes where battle_id = v_b.id and status = 'abierta' and opened_by = auth.uid()),
    -- Evaluaciones visibles solo tras el resultado oficial.
    'evaluations_detail', case when v_b.status = 'finalizada' then coalesce((select jsonb_agg(jsonb_build_object(
        'judge', p.alias, 'totals', e.totals, 'winner_slot', e.winner_slot) order by p.alias)
        from public.judge_evaluations e join public.profiles p on p.id = e.judge_id where e.battle_id = v_b.id), '[]'::jsonb) end,
    'rating_changes', coalesce((select jsonb_agg(jsonb_build_object('alias', p.alias, 'before', c.rating_before, 'after', c.rating_after,
        'level_before', c.level_before, 'level_after', c.level_after))
        from public.rating_changes c join public.profiles p on p.id = c.user_id where c.battle_id = v_b.id), '[]'::jsonb),
    'decided_by', v_m.decided_by
  );
end $$;

create function public.judge_my_assignments() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('public_id', b.public_id, 'status', b.status, 'tournament', t.name,
      'scheduled_start_at', b.scheduled_start_at,
      'aliases', (select jsonb_agg(p.alias order by bp.slot) from public.battle_participants bp join public.profiles p on p.id = bp.user_id where bp.battle_id = b.id),
      'submitted', exists (select 1 from public.judge_evaluations e where e.battle_id = b.id and e.judge_id = auth.uid()))
    order by (b.status = 'evaluacion') desc, b.created_at), '[]'::jsonb)
  from public.judge_assignments j join public.battles b on b.id = j.battle_id
  join public.tournament_matches m on m.battle_id = b.id join public.tournaments t on t.id = m.tournament_id
  where j.judge_id = auth.uid() and b.status not in ('cancelada')
$$;

create function public.admin_tournament_ops(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_t public.tournaments;
begin
  perform public.require_admin();
  select * into v_t from public.tournaments where slug = p_slug;
  if not found then return null; end if;
  return jsonb_build_object(
    'slug', v_t.slug, 'name', v_t.name, 'status', v_t.status, 'judges_required', v_t.judges_required,
    'matches', coalesce((select jsonb_agg(public.match_json(m) || jsonb_build_object(
        'slot_a_id', m.slot_a, 'slot_b_id', m.slot_b,
        'judge_ids', (select coalesce(jsonb_agg(j.judge_id), '[]'::jsonb) from public.judge_assignments j where j.battle_id = m.battle_id),
        'evaluations', (select count(*) from public.judge_evaluations e where e.battle_id = m.battle_id))
      order by m.round, m.position) from public.tournament_matches m where m.tournament_id = v_t.id), '[]'::jsonb),
    'judges', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'alias', p.alias) order by p.alias)
      from public.user_roles r join public.profiles p on p.id = r.user_id where r.role = 'jurado'), '[]'::jsonb),
    'disputes', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'public_id', b.public_id, 'reason', d.reason,
        'by', (select alias from public.profiles where id = d.opened_by), 'opened_at', d.opened_at))
      from public.battle_disputes d join public.battles b on b.id = d.battle_id
      join public.tournament_matches m on m.battle_id = b.id where m.tournament_id = v_t.id and d.status = 'abierta'), '[]'::jsonb),
    'compensations', coalesce((select jsonb_agg(jsonb_build_object('registration_id', c.registration_id,
        'alias', (select alias from public.profiles where id = c.user_id), 'status', c.status, 'resolution', c.resolution))
      from public.tournament_compensations c where c.tournament_id = v_t.id), '[]'::jsonb)
  );
end $$;

-- Ranking público y perfil de artista (competitivo separado de popularidad).
create function public.ranking(p_level smallint default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by (x->>'rating')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('alias', p.alias, 'country', p.country, 'level', r.level, 'rating', r.rating,
      'provisional', r.provisional, 'games', r.games_played, 'is_test_data', p.is_test_data) x
    from public.profiles p join public.competitive_ratings r on r.user_id = p.id
    where p.onboarded_at is not null and (p_level is null or r.level = p_level)
      and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role in ('administrador', 'jurado'))
    order by r.rating desc limit 100) s
$$;

create function public.artist_profile(p_alias text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from public.profiles where lower(alias) = lower(p_alias) and onboarded_at is not null;
  if v_id is null then return null; end if;
  return (select jsonb_build_object(
    'alias', p.alias, 'country', p.country, 'bio', p.bio, 'interests', p.interests, 'experience', p.experience,
    'is_test_data', p.is_test_data, 'level', r.level, 'rating', r.rating, 'provisional', r.provisional, 'games', r.games_played,
    'official', (select jsonb_build_object(
        'wins', count(*) filter (where res.winner_slot = bp.slot),
        'losses', count(*) filter (where res.winner_slot is not null and res.winner_slot <> bp.slot))
      from public.battle_participants bp join public.battle_results res on res.battle_id = bp.battle_id
      where bp.user_id = p.id and res.official),
    'public_favorite', (select count(*) from public.battle_participants bp join public.battle_results res on res.battle_id = bp.battle_id
      where bp.user_id = p.id and not res.official and res.method = 'voto_del_publico' and res.winner_slot = bp.slot),
    'titles', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'slug', t.slug)) from public.tournaments t where t.champion_id = p.id), '[]'::jsonb),
    'rating_history', coalesce((select jsonb_agg(jsonb_build_object('before', c.rating_before, 'after', c.rating_after, 'at', c.at,
        'public_id', (select public_id from public.battles where id = c.battle_id)) order by c.at desc)
      from public.rating_changes c where c.user_id = p.id), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('public_id', b.public_id, 'kind', b.kind, 'status', b.status,
          'at', coalesce(b.ended_at, b.scheduled_start_at, b.created_at),
          'rival', (select pp.alias from public.battle_participants o join public.profiles pp on pp.id = o.user_id where o.battle_id = b.id and o.user_id <> p.id),
          'won', res.winner_slot = bp.slot, 'outcome', res.outcome, 'official', res.official) x
        from public.battle_participants bp join public.battles b on b.id = bp.battle_id
        left join public.battle_results res on res.battle_id = b.id
        where bp.user_id = p.id and b.visibility = 'publica' and b.kind <> 'prueba_medios'
        order by b.created_at desc limit 15) s), '[]'::jsonb)
  ) from public.profiles p join public.competitive_ratings r on r.user_id = p.id where p.id = v_id);
end $$;

-- ═════════════ RLS y privilegios ═════════════
alter table public.tournament_draws enable row level security;
alter table public.tournament_matches enable row level security;
alter table public.bracket_audit enable row level security;
alter table public.judge_assignments enable row level security;
alter table public.judge_evaluations enable row level security;
alter table public.battle_disputes enable row level security;
alter table public.rating_changes enable row level security;
alter table public.tournament_compensations enable row level security;

create policy tournament_draws_public on public.tournament_draws for select to anon, authenticated using (true);
create policy tournament_matches_public on public.tournament_matches for select to anon, authenticated using (true);
create policy rating_changes_public on public.rating_changes for select to anon, authenticated using (true);
create policy judge_assignments_own on public.judge_assignments for select to authenticated using (judge_id = auth.uid());
create policy judge_evaluations_own on public.judge_evaluations for select to authenticated using (judge_id = auth.uid());
create policy battle_disputes_own on public.battle_disputes for select to authenticated using (opened_by = auth.uid());
create policy tournament_compensations_own on public.tournament_compensations for select to authenticated using (user_id = auth.uid());

revoke all on public.tournament_draws, public.tournament_matches, public.bracket_audit, public.judge_assignments,
  public.judge_evaluations, public.battle_disputes, public.rating_changes, public.tournament_compensations from anon, authenticated;
grant select on public.tournament_draws, public.tournament_matches, public.rating_changes to anon, authenticated;
grant select on public.judge_assignments, public.judge_evaluations, public.battle_disputes, public.tournament_compensations to authenticated;

revoke execute on function
  public.rating_version(), public.level_for_rating(integer), public.match_of_battle(uuid),
  public.championship_create_match_battle(uuid), public.championship_advance(uuid, uuid, text, text),
  public.admin_tournament_start(text, text), public.tournaments_guard(), public.championship_mode_guard(),
  public.championship_proposal_guard(), public.apply_elo(uuid, smallint),
  public.judge_submit_evaluation(text, jsonb, smallint), public.championship_try_finalize(uuid),
  public.championship_absence_advance(uuid), public.battle_dispute_open(text, text), public.admin_dispute_resolve(uuid, text),
  public.admin_assign_judge(text, uuid, boolean), public.admin_match_advance(uuid, uuid, text), public.admin_match_rebattle(uuid, text),
  public.admin_compensation_resolve(uuid, text, text), public.match_json(public.tournament_matches),
  public.tournament_bracket(text), public.my_next_matches(), public.championship_battle_info(text),
  public.judge_my_assignments(), public.admin_tournament_ops(text), public.ranking(smallint), public.artist_profile(text)
  from public, anon, authenticated;

grant execute on function public.tournament_bracket(text), public.championship_battle_info(text), public.ranking(smallint),
  public.artist_profile(text), public.level_for_rating(integer), public.rating_version()
  to anon, authenticated;
grant execute on function public.my_next_matches(), public.judge_submit_evaluation(text, jsonb, smallint),
  public.battle_dispute_open(text, text), public.judge_my_assignments(),
  public.admin_tournament_start(text, text), public.admin_assign_judge(text, uuid, boolean),
  public.admin_match_advance(uuid, uuid, text), public.admin_match_rebattle(uuid, text),
  public.admin_dispute_resolve(uuid, text), public.admin_compensation_resolve(uuid, text, text), public.admin_tournament_ops(text)
  to authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
