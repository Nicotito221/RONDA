-- ─────────────────────────────────────────────────────────────
-- RONDA · Etapa 5 · Talento y operación del piloto:
-- verificación profesional con revisión real, listas privadas,
-- propuestas con estados explícitos, reportes, moderación con
-- sanciones y auditoría, y tablero de operación con métricas.
-- ─────────────────────────────────────────────────────────────

create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role in ('moderador', 'administrador'))
$$;

create function public.require_staff() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'permiso_insuficiente' using errcode = '42501'; end if;
end $$;

-- Auditoría de toda intervención de moderación o verificación.
create table public.moderation_actions (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  action text not null,
  target_user uuid references public.profiles (id),
  target_battle uuid references public.battles (id),
  reason text,
  at timestamptz not null default now()
);

-- ═════════════ Verificación profesional ═════════════
create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  professional_type text not null check (professional_type in ('productor', 'representante', 'organizador', 'personalidad')),
  organization text not null check (char_length(organization) between 2 and 80),
  links text not null check (char_length(links) between 5 and 500),
  statement text not null check (char_length(statement) between 20 and 1000),
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'rechazada')),
  reviewer_id uuid references public.profiles (id),
  review_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create unique index verification_one_pending on public.verification_requests (user_id) where status = 'pendiente';

alter table public.profiles
  add column verified_professional text,       -- tipo verificado (null = no verificado). Solo lo escribe la revisión.
  add column verified_organization text,
  add column suspended_until timestamptz;

create function public.verification_request(p_type text, p_organization text, p_links text, p_statement text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and onboarded_at is not null) then raise exception 'completa_tu_perfil' using errcode = 'P0001'; end if;
  if exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'scout') then raise exception 'ya_verificado' using errcode = 'P0001'; end if;
  begin
    insert into public.verification_requests (user_id, professional_type, organization, links, statement)
    values (auth.uid(), p_type, btrim(p_organization), btrim(p_links), btrim(p_statement)) returning id into v_id;
  exception
    when unique_violation then raise exception 'solicitud_pendiente' using errcode = 'P0001';
    when check_violation then raise exception 'datos_invalidos' using errcode = 'P0001';
  end;
  return jsonb_build_object('id', v_id, 'status', 'pendiente');
end $$;

create function public.my_verification() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'verified', exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'scout'),
    'type', (select verified_professional from public.profiles where id = auth.uid()),
    'organization', (select verified_organization from public.profiles where id = auth.uid()),
    'last', (select jsonb_build_object('status', v.status, 'type', v.professional_type, 'organization', v.organization,
               'review_note', v.review_note, 'created_at', v.created_at)
             from public.verification_requests v where v.user_id = auth.uid() order by v.created_at desc limit 1))
$$;

-- Revisión real por moderación: solo la aprobación otorga el rol (nunca una insignia o selector).
create function public.staff_verification_review(p_id uuid, p_approve boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_r public.verification_requests;
begin
  perform public.require_staff();
  if char_length(coalesce(btrim(p_note), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  update public.verification_requests set status = case when p_approve then 'aprobada' else 'rechazada' end,
    reviewer_id = auth.uid(), review_note = btrim(p_note), reviewed_at = now()
   where id = p_id and status = 'pendiente' returning * into v_r;
  if not found then raise exception 'solicitud_no_encontrada' using errcode = 'P0002'; end if;
  if v_r.user_id = auth.uid() then raise exception 'conflicto_de_interes' using errcode = 'P0001'; end if;
  if p_approve then
    insert into public.user_roles (user_id, role) values (v_r.user_id, 'scout') on conflict do nothing;
    update public.profiles set verified_professional = v_r.professional_type, verified_organization = v_r.organization where id = v_r.user_id;
  end if;
  insert into public.moderation_actions (actor_id, action, target_user, reason)
  values (auth.uid(), case when p_approve then 'verificacion_aprobada' else 'verificacion_rechazada' end, v_r.user_id, btrim(p_note));
  return jsonb_build_object('status', v_r.status);
end $$;

-- ═════════════ Búsqueda de talento, listas privadas y propuestas ═════════════
create function public.require_scout() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'scout') then
    raise exception 'solo_profesionales_verificados' using errcode = '42501';
  end if;
end $$;

create table public.scout_lists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);
create table public.scout_list_items (
  list_id uuid not null references public.scout_lists (id) on delete cascade,
  artist_id uuid not null references public.profiles (id) on delete cascade,
  note text check (note is null or char_length(note) <= 280),
  added_at timestamptz not null default now(),
  primary key (list_id, artist_id)
);

-- Búsqueda por estilo, país, nivel e historial. Nunca devuelve contactos privados.
create function public.talent_search(p_style text default null, p_country text default null, p_level smallint default null, p_min_wins integer default 0)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by (x->>'wins')::int desc, (x->>'rating')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'alias', p.alias, 'country', p.country, 'interests', p.interests,
      'experience', p.experience, 'level', r.level, 'rating', r.rating, 'provisional', r.provisional,
      'is_test_data', p.is_test_data,
      'wins', (select count(*) from public.battle_participants bp join public.battle_results res on res.battle_id = bp.battle_id
               where bp.user_id = p.id and res.official and res.winner_slot = bp.slot),
      'public_favorite', (select count(*) from public.battle_participants bp join public.battle_results res on res.battle_id = bp.battle_id
               where bp.user_id = p.id and not res.official and res.method = 'voto_del_publico' and res.winner_slot = bp.slot),
      'saved', exists (select 1 from public.scout_list_items i join public.scout_lists l on l.id = i.list_id
               where l.owner_id = auth.uid() and i.artist_id = p.id)) x
    from public.profiles p join public.competitive_ratings r on r.user_id = p.id
    where p.onboarded_at is not null and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
      and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role in ('administrador', 'jurado', 'moderador', 'scout'))
      -- Quien pidió verificarse como profesional no aparece como artista.
      and not exists (select 1 from public.verification_requests v where v.user_id = p.id and v.status <> 'rechazada')
      and (p_style is null or exists (select 1 from unnest(p.interests) i where lower(i) = lower(p_style)))
      and (p_country is null or p.country = upper(p_country))
      and (p_level is null or r.level = p_level)
      and not public.is_blocked_between(p.id, auth.uid())
    limit 60) s
  where (x->>'wins')::int >= coalesce(p_min_wins, 0)
$$;

create function public.scout_save_artist(p_artist uuid, p_list_name text default 'Favoritos', p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_list uuid;
begin
  perform public.require_scout();
  insert into public.scout_lists (owner_id, name) values (auth.uid(), coalesce(nullif(btrim(p_list_name), ''), 'Favoritos'))
  on conflict (owner_id, name) do update set name = excluded.name returning id into v_list;
  insert into public.scout_list_items (list_id, artist_id, note) values (v_list, p_artist, p_note)
  on conflict (list_id, artist_id) do update set note = coalesce(excluded.note, public.scout_list_items.note);
  return jsonb_build_object('list_id', v_list);
end $$;

create function public.scout_unsave_artist(p_artist uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_scout();
  delete from public.scout_list_items i using public.scout_lists l where l.id = i.list_id and l.owner_id = auth.uid() and i.artist_id = p_artist;
end $$;

create function public.scout_my_lists() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'alias', p.alias, 'level', r.level, 'country', p.country, 'note', i.note) order by i.added_at desc)
      from public.scout_list_items i join public.profiles p on p.id = i.artist_id join public.competitive_ratings r on r.user_id = p.id
      where i.list_id = l.id), '[]'::jsonb)) order by l.created_at), '[]'::jsonb)
  from public.scout_lists l where l.owner_id = auth.uid()
$$;

create table public.talent_proposals (
  id uuid primary key default gen_random_uuid(),
  scout_id uuid not null references public.profiles (id) on delete cascade,
  artist_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('colaboracion', 'representacion', 'evento')),
  objective text not null check (char_length(objective) between 10 and 200),
  message text not null check (char_length(message) between 20 and 2000),
  status text not null default 'borrador' check (status in ('borrador', 'enviada', 'aceptada', 'rechazada', 'retirada')),
  shared_contact text,  -- solo si el artista lo decide al aceptar
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  responded_at timestamptz,
  check (scout_id <> artist_id)
);
create unique index talent_proposals_one_open_pair on public.talent_proposals (scout_id, artist_id) where status in ('borrador', 'enviada');

create function public.proposal_save_draft(p_artist uuid, p_kind text, p_objective text, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.require_scout();
  if not exists (select 1 from public.profiles where id = p_artist and onboarded_at is not null) or public.is_blocked_between(p_artist, auth.uid()) then
    raise exception 'rival_no_disponible' using errcode = 'P0001';
  end if;
  begin
    insert into public.talent_proposals (scout_id, artist_id, kind, objective, message)
    values (auth.uid(), p_artist, p_kind, btrim(p_objective), btrim(p_message)) returning id into v_id;
  exception
    when unique_violation then raise exception 'propuesta_ya_abierta' using errcode = 'P0001';
    when check_violation then raise exception 'datos_invalidos' using errcode = 'P0001';
  end;
  return jsonb_build_object('id', v_id, 'status', 'borrador');
end $$;

-- Enviar es una acción explícita: un borrador nunca aparece como enviado.
-- Límite de contacto: 5 envíos por día por profesional.
create function public.proposal_send(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_p public.talent_proposals;
begin
  perform public.require_scout();
  select * into v_p from public.talent_proposals where id = p_id and scout_id = auth.uid() for update;
  if not found then raise exception 'propuesta_no_encontrada' using errcode = 'P0002'; end if;
  if v_p.status <> 'borrador' then raise exception 'propuesta_no_es_borrador' using errcode = 'P0001'; end if;
  if (select count(*) from public.talent_proposals where scout_id = auth.uid() and sent_at > now() - interval '24 hours') >= 5 then
    raise exception 'limite_de_contacto' using errcode = 'P0001';
  end if;
  if public.is_blocked_between(v_p.artist_id, auth.uid()) then raise exception 'rival_no_disponible' using errcode = 'P0001'; end if;
  update public.talent_proposals set status = 'enviada', sent_at = now() where id = p_id;
  return jsonb_build_object('status', 'enviada');
end $$;

create function public.proposal_withdraw(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_scout();
  update public.talent_proposals set status = case when status = 'borrador' then 'retirada' else 'retirada' end, responded_at = now()
   where id = p_id and scout_id = auth.uid() and status in ('borrador', 'enviada');
  if not found then raise exception 'propuesta_no_encontrada' using errcode = 'P0002'; end if;
  return jsonb_build_object('status', 'retirada');
end $$;

-- El artista decide: aceptar (y si comparte su contacto) o rechazar.
create function public.proposal_respond(p_id uuid, p_accept boolean, p_share_contact boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_p public.talent_proposals;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  select * into v_p from public.talent_proposals where id = p_id and artist_id = auth.uid() and status = 'enviada' for update;
  if not found then raise exception 'propuesta_no_encontrada' using errcode = 'P0002'; end if;
  update public.talent_proposals set
    status = case when p_accept then 'aceptada' else 'rechazada' end, responded_at = now(),
    shared_contact = case when p_accept and p_share_contact then (select contact_email from public.profile_private where user_id = auth.uid()) end
   where id = p_id;
  return jsonb_build_object('status', case when p_accept then 'aceptada' else 'rechazada' end);
end $$;

create function public.proposal_json(t public.talent_proposals, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'kind', t.kind, 'objective', t.objective, 'message', t.message,
    'status', t.status, 'created_at', t.created_at, 'sent_at', t.sent_at, 'responded_at', t.responded_at,
    'shared_contact', t.shared_contact,
    'artist', (select jsonb_build_object('id', p.id, 'alias', p.alias) from public.profiles p where p.id = t.artist_id),
    'scout', (select jsonb_build_object('alias', p.alias, 'type', p.verified_professional, 'organization', p.verified_organization)
              from public.profiles p where p.id = t.scout_id))
$$;

create function public.my_proposals() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    -- Recibidas: solo las que el profesional envió (nunca borradores).
    'received', coalesce((select jsonb_agg(public.proposal_json(t, auth.uid()) order by t.sent_at desc)
       from public.talent_proposals t where t.artist_id = auth.uid() and t.status <> 'borrador' and t.sent_at is not null), '[]'::jsonb),
    'sent', coalesce((select jsonb_agg(public.proposal_json(t, auth.uid()) order by t.created_at desc)
       from public.talent_proposals t where t.scout_id = auth.uid()), '[]'::jsonb))
$$;

-- ═════════════ Reportes, sanciones y moderación ═════════════
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_user uuid references public.profiles (id) on delete cascade,
  target_battle uuid references public.battles (id) on delete cascade,
  category text not null check (category in ('acoso', 'discriminacion', 'contenido_sexual', 'spam', 'trampa', 'suplantacion', 'otro')),
  detail text not null check (char_length(detail) between 5 and 1000),
  status text not null default 'abierto' check (status in ('abierto', 'resuelto')),
  resolution text,
  moderator_id uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (target_user is not null or target_battle is not null)
);

create table public.sanctions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('advertencia', 'suspension')),
  reason text not null,
  until timestamptz,
  report_id uuid references public.reports (id),
  moderator_id uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create function public.report_create(p_target_alias text, p_battle_public_id text, p_category text, p_detail text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_battle uuid; v_id uuid;
begin
  if auth.uid() is null then raise exception 'no_autenticado' using errcode = '28000'; end if;
  if p_target_alias is not null then select id into v_user from public.profiles where lower(alias) = lower(p_target_alias); end if;
  if p_battle_public_id is not null then select id into v_battle from public.battles where public_id = p_battle_public_id; end if;
  if v_user is null and v_battle is null then raise exception 'reporte_sin_destino' using errcode = 'P0001'; end if;
  if v_user = auth.uid() then raise exception 'reporte_sin_destino' using errcode = 'P0001'; end if;
  -- Límite anti abuso: 10 reportes por día por cuenta.
  if (select count(*) from public.reports where reporter_id = auth.uid() and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'limite_de_reportes' using errcode = 'P0001';
  end if;
  begin
    insert into public.reports (reporter_id, target_user, target_battle, category, detail)
    values (auth.uid(), v_user, v_battle, p_category, btrim(p_detail)) returning id into v_id;
  exception when check_violation then raise exception 'datos_invalidos' using errcode = 'P0001';
  end;
  return jsonb_build_object('id', v_id);
end $$;

create function public.is_suspended(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select suspended_until > now() from public.profiles where id = p_user), false)
$$;

-- Una cuenta suspendida no busca, desafía, vota, se inscribe ni envía propuestas.
-- (No se la expulsa a mitad de una batalla: las sanciones no tocan lo que ya está en vivo.)
create function public.suspension_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  v_user := (to_jsonb(new) ->> tg_argv[0])::uuid;
  if public.is_suspended(v_user) then raise exception 'cuenta_suspendida' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger match_searches_suspension before insert on public.match_searches for each row execute function public.suspension_guard('user_id');
create trigger challenges_suspension before insert on public.challenges for each row execute function public.suspension_guard('from_user');
create trigger battle_votes_suspension before insert on public.battle_votes for each row execute function public.suspension_guard('user_id');
create trigger tournament_registrations_suspension before insert on public.tournament_registrations for each row execute function public.suspension_guard('user_id');
create trigger talent_proposals_suspension before insert on public.talent_proposals for each row execute function public.suspension_guard('scout_id');

create function public.staff_report_resolve(p_id uuid, p_action text, p_reason text, p_days integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_r public.reports; v_target uuid;
begin
  perform public.require_staff();
  if char_length(coalesce(btrim(p_reason), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  if p_action not in ('descartar', 'advertencia', 'suspension') then raise exception 'opcion_invalida' using errcode = 'P0001'; end if;
  select * into v_r from public.reports where id = p_id and status = 'abierto' for update;
  if not found then raise exception 'reporte_no_encontrado' using errcode = 'P0002'; end if;
  v_target := v_r.target_user;
  if p_action <> 'descartar' then
    if v_target is null then raise exception 'reporte_sin_destino' using errcode = 'P0001'; end if;
    if v_target = auth.uid() then raise exception 'conflicto_de_interes' using errcode = 'P0001'; end if;
    insert into public.sanctions (user_id, kind, reason, until, report_id, moderator_id)
    values (v_target, p_action, btrim(p_reason),
            case when p_action = 'suspension' then now() + make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))) end,
            v_r.id, auth.uid());
    if p_action = 'suspension' then
      update public.profiles set suspended_until = now() + make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))) where id = v_target;
    end if;
  end if;
  update public.reports set status = 'resuelto', resolution = p_action || ': ' || btrim(p_reason), moderator_id = auth.uid(), resolved_at = now() where id = v_r.id;
  insert into public.moderation_actions (actor_id, action, target_user, target_battle, reason)
  values (auth.uid(), 'reporte_' || p_action, v_target, v_r.target_battle, btrim(p_reason));
  return jsonb_build_object('status', 'resuelto');
end $$;

-- Moderación durante eventos: suspender una batalla en curso con motivo.
create function public.staff_battle_suspend(p_public_id text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_b public.battles;
begin
  perform public.require_staff();
  if char_length(coalesce(btrim(p_reason), '')) < 5 then raise exception 'motivo_requerido' using errcode = 'P0001'; end if;
  select * into v_b from public.battles where public_id = p_public_id for update;
  if not found then raise exception 'batalla_no_encontrada' using errcode = 'P0002'; end if;
  if v_b.status not in ('preparacion', 'cuenta_regresiva', 'en_curso', 'evaluacion') then raise exception 'no_se_puede_suspender' using errcode = 'P0001'; end if;
  perform public.battle_log(v_b, 'suspendida', 'suspender', 'Moderación: ' || btrim(p_reason));
  insert into public.moderation_actions (actor_id, action, target_battle, reason) values (auth.uid(), 'batalla_suspendida', v_b.id, btrim(p_reason));
  return jsonb_build_object('status', 'suspendida');
end $$;

create function public.staff_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff();
  return jsonb_build_object(
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'category', r.category, 'detail', r.detail, 'created_at', r.created_at,
        'reporter', (select alias from public.profiles where id = r.reporter_id),
        'target', (select alias from public.profiles where id = r.target_user),
        'battle', (select public_id from public.battles where id = r.target_battle),
        'target_reports', (select count(*) from public.reports x where x.target_user = r.target_user),
        'target_sanctions', (select count(*) from public.sanctions s where s.user_id = r.target_user)) order by r.created_at)
      from public.reports r where r.status = 'abierto'), '[]'::jsonb),
    'verifications', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'alias', p.alias, 'type', v.professional_type,
        'organization', v.organization, 'links', v.links, 'statement', v.statement, 'created_at', v.created_at) order by v.created_at)
      from public.verification_requests v join public.profiles p on p.id = v.user_id where v.status = 'pendiente'), '[]'::jsonb),
    'live', coalesce((select jsonb_agg(jsonb_build_object('public_id', b.public_id, 'status', b.status, 'kind', b.kind,
        'aliases', (select jsonb_agg(p.alias order by bp.slot) from public.battle_participants bp join public.profiles p on p.id = bp.user_id where bp.battle_id = b.id)))
      from public.battles b where b.status in ('preparacion', 'cuenta_regresiva', 'en_curso', 'evaluacion') and b.kind <> 'prueba_medios'), '[]'::jsonb),
    'recent_actions', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'reason', a.reason, 'at', a.at,
        'actor', (select alias from public.profiles where id = a.actor_id),
        'target', (select alias from public.profiles where id = a.target_user)) order by a.at desc)
      from (select * from public.moderation_actions order by at desc limit 20) a), '[]'::jsonb)
  );
end $$;

-- ═════════════ Tablero de operación: métricas reales y costos estimados ═════════════
-- Tarifas configurables para ESTIMAR costos (no son facturas ni precios reales).
create table public.cost_settings (
  key text primary key,
  value numeric not null check (value >= 0),
  unit text not null,
  label text not null,
  updated_at timestamptz not null default now()
);
insert into public.cost_settings (key, value, unit, label) values
  ('media_publish_per_min', 0.0005, 'USD/min', 'Medios: minuto publicado por participante'),
  ('media_view_per_min', 0.0005, 'USD/min', 'Medios: minuto visto por espectador'),
  ('judge_per_evaluation', 2, 'USD', 'Jurado: honorario por evaluación'),
  ('payment_fee_pct', 6.29, '%', 'Procesamiento de pagos sobre lo cobrado'),
  ('alert_live_battles', 20, 'batallas', 'Alerta: batallas en vivo simultáneas'),
  ('alert_viewer_minutes_day', 50000, 'min/día', 'Alerta: minutos vistos por día');

create function public.admin_ops_dashboard(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365)));
  v_pub_min numeric; v_view_min numeric; v_evals int; v_collected numeric;
  c jsonb;
begin
  perform public.require_admin();
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into c from public.cost_settings;
  -- Minutos publicados: duración de turnos × 2 competidores en batallas que empezaron.
  select coalesce(sum(public.battle_total_seconds(b)) * 2 / 60.0, 0) into v_pub_min
    from public.battles b where b.started_at >= v_since and b.kind <> 'prueba_medios';
  select coalesce(sum(w.seconds_slot1 + w.seconds_slot2) / 60.0, 0) into v_view_min
    from public.battle_watch w join public.battles b on b.id = w.battle_id where b.started_at >= v_since;
  select count(*) into v_evals from public.judge_evaluations where submitted_at >= v_since;
  select coalesce(sum(amount), 0) into v_collected from public.payments where status = 'aprobado' and coalesce(paid_at, created_at) >= v_since;
  return jsonb_build_object(
    'since', v_since, 'days', p_days,
    'funnel', jsonb_build_object(
      'cuentas', (select count(*) from public.profiles where created_at >= v_since),
      'perfil_completo', (select count(*) from public.profiles where onboarded_at >= v_since),
      'primera_batalla', (select count(distinct bp.user_id) from public.battle_participants bp join public.battles b on b.id = bp.battle_id
                           where b.kind <> 'prueba_medios' and b.created_at >= v_since),
      'primera_programacion', (select count(distinct a.user_id) from public.proposal_acceptances a join public.battle_proposals p on p.id = a.proposal_id
                           where p.state = 'aceptada' and p.created_at >= v_since),
      'asistencias_confirmadas', (select count(*) from public.battle_attendance where created_at >= v_since),
      'checkouts_iniciados', (select count(*) from public.subscriptions where created_at >= v_since),
      'pagos_confirmados', (select count(*) from public.payments where status = 'aprobado' and created_at >= v_since),
      'inscripciones', (select count(*) from public.tournament_registrations where status = 'confirmada' and created_at >= v_since),
      'inscriptos_que_compitieron', (select count(distinct r.user_id) from public.tournament_registrations r
                           join public.tournament_matches m on m.tournament_id = r.tournament_id and r.user_id in (m.slot_a, m.slot_b)
                           join public.battles b on b.id = m.battle_id where b.started_at is not null and r.created_at >= v_since)),
    'business', jsonb_build_object(
      'suscriptores_pagos_activos', (select count(distinct s.user_id) from public.subscriptions s
                           where s.status in ('autorizada', 'cancelacion_programada') and public.coverage_until(s.user_id, now()) is not null),
      'cancelaciones', (select count(*) from public.subscriptions where status in ('cancelacion_programada', 'finalizada') and updated_at >= v_since),
      'pagos_rechazados', (select count(*) from public.payments where status = 'rechazado' and created_at >= v_since),
      'reembolsos_y_contracargos', (select count(*) from public.payments where status in ('reembolsado', 'contracargo') and created_at >= v_since),
      'cobrado', v_collected,
      'moneda', (select currency from public.plans where active limit 1),
      'planes_de_prueba_activos', (select count(*) from public.plans where active and is_test)),
    'community', jsonb_build_object(
      'batallas_casuales', (select count(*) from public.battles where kind = 'casual' and created_at >= v_since),
      'batallas_finalizadas', (select count(*) from public.battles where status = 'finalizada' and ended_at >= v_since),
      'segundos_promedio_hasta_rival', (select round(avg(extract(epoch from m.updated_at - m.created_at))) from public.match_searches m
                           where m.status = 'confirmada' and m.created_at >= v_since),
      'busquedas_sin_rival', (select count(*) from public.match_searches where status = 'vencida' and ended_reason = 'sin_rival' and created_at >= v_since),
      'asistencia_promedio_programadas', (select round(avg(n), 1) from (select count(a.user_id) n from public.battles b
                           left join public.battle_attendance a on a.battle_id = b.id where b.scheduled_start_at is not null and b.created_at >= v_since group by b.id) s),
      'votantes_unicos', (select count(distinct user_id) from public.battle_votes where created_at >= v_since),
      'publico_que_regresa', (select count(*) from (select user_id from public.battle_watch w join public.battles b on b.id = w.battle_id
                           where b.started_at >= v_since group by user_id having count(*) > 1) s)),
    'costs', jsonb_build_object(
      'minutos_publicados', round(v_pub_min, 1),
      'minutos_vistos', round(v_view_min, 1),
      'medios_estimado', round(v_pub_min * (c->>'media_publish_per_min')::numeric + v_view_min * (c->>'media_view_per_min')::numeric, 2),
      'evaluaciones', v_evals,
      'jurados_estimado', round(v_evals * (c->>'judge_per_evaluation')::numeric, 2),
      'procesamiento_pagos_estimado', round(v_collected * (c->>'payment_fee_pct')::numeric / 100, 2),
      'costo_por_batalla_medios', case when (select count(*) from public.battles where started_at >= v_since and kind <> 'prueba_medios') = 0 then null else
        round((v_pub_min * (c->>'media_publish_per_min')::numeric + v_view_min * (c->>'media_view_per_min')::numeric)
              / (select count(*) from public.battles where started_at >= v_since and kind <> 'prueba_medios'), 4) end),
    'settings', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'value', value, 'unit', unit, 'label', label) order by key) from public.cost_settings), '[]'::jsonb),
    'alerts', jsonb_build_object(
      'batallas_en_vivo', (select count(*) from public.battles where status = any (public.battle_live_statuses()) and kind <> 'prueba_medios'),
      'limite_batallas_en_vivo', (c->>'alert_live_battles')::numeric,
      'minutos_vistos_hoy', (select round(coalesce(sum(w.seconds_slot1 + w.seconds_slot2), 0) / 60.0, 1) from public.battle_watch w where w.last_ping_at >= date_trunc('day', now())),
      'limite_minutos_vistos_dia', (c->>'alert_viewer_minutes_day')::numeric,
      'webhooks_con_error', (select count(*) from public.payment_provider_events where status in ('error', 'rechazado') and received_at >= v_since),
      'evaluaciones_atrasadas', (select count(*) from public.battles b where b.status = 'evaluacion' and b.kind = 'campeonato' and b.vote_closes_at < now() - interval '30 minutes'),
      'reportes_abiertos', (select count(*) from public.reports where status = 'abierto'),
      'impugnaciones_abiertas', (select count(*) from public.battle_disputes where status = 'abierta'))
  );
end $$;

create function public.admin_cost_setting_update(p_key text, p_value numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  update public.cost_settings set value = p_value, updated_at = now() where key = p_key;
  if not found then raise exception 'opcion_invalida' using errcode = 'P0001'; end if;
end $$;

-- ═════════════ RLS y privilegios ═════════════
alter table public.moderation_actions enable row level security;
alter table public.verification_requests enable row level security;
alter table public.scout_lists enable row level security;
alter table public.scout_list_items enable row level security;
alter table public.talent_proposals enable row level security;
alter table public.reports enable row level security;
alter table public.sanctions enable row level security;
alter table public.cost_settings enable row level security;

create policy verification_requests_own on public.verification_requests for select to authenticated using (user_id = auth.uid());
create policy scout_lists_own on public.scout_lists for select to authenticated using (owner_id = auth.uid());
create policy scout_list_items_own on public.scout_list_items for select to authenticated
  using (exists (select 1 from public.scout_lists l where l.id = list_id and l.owner_id = auth.uid()));
-- El artista nunca ve borradores; el profesional ve los suyos.
create policy talent_proposals_parties on public.talent_proposals for select to authenticated
  using (scout_id = auth.uid() or (artist_id = auth.uid() and status <> 'borrador'));
create policy reports_own on public.reports for select to authenticated using (reporter_id = auth.uid());
create policy sanctions_own on public.sanctions for select to authenticated using (user_id = auth.uid());

revoke all on public.moderation_actions, public.verification_requests, public.scout_lists, public.scout_list_items,
  public.talent_proposals, public.reports, public.sanctions, public.cost_settings from anon, authenticated;
grant select on public.verification_requests, public.scout_lists, public.scout_list_items, public.talent_proposals,
  public.reports, public.sanctions to authenticated;

revoke execute on function public.is_staff(), public.require_staff(), public.verification_request(text, text, text, text),
  public.my_verification(), public.staff_verification_review(uuid, boolean, text), public.require_scout(),
  public.talent_search(text, text, smallint, integer), public.scout_save_artist(uuid, text, text), public.scout_unsave_artist(uuid),
  public.scout_my_lists(), public.proposal_save_draft(uuid, text, text, text), public.proposal_send(uuid), public.proposal_withdraw(uuid),
  public.proposal_respond(uuid, boolean, boolean), public.proposal_json(public.talent_proposals, uuid), public.my_proposals(),
  public.report_create(text, text, text, text), public.is_suspended(uuid), public.suspension_guard(),
  public.staff_report_resolve(uuid, text, text, integer), public.staff_battle_suspend(text, text), public.staff_queue(),
  public.admin_ops_dashboard(integer), public.admin_cost_setting_update(text, numeric)
  from public, anon, authenticated;
grant execute on function public.verification_request(text, text, text, text), public.my_verification(),
  public.staff_verification_review(uuid, boolean, text), public.talent_search(text, text, smallint, integer),
  public.scout_save_artist(uuid, text, text), public.scout_unsave_artist(uuid), public.scout_my_lists(),
  public.proposal_save_draft(uuid, text, text, text), public.proposal_send(uuid), public.proposal_withdraw(uuid),
  public.proposal_respond(uuid, boolean, boolean), public.my_proposals(), public.report_create(text, text, text, text),
  public.staff_report_resolve(uuid, text, text, integer), public.staff_battle_suspend(text, text), public.staff_queue(),
  public.admin_ops_dashboard(integer), public.admin_cost_setting_update(text, numeric), public.is_staff()
  to authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
