-- Inicio: batallas públicas reales en vivo y próximas (nunca de relleno).
create function public.battle_card(b public.battles) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('public_id', b.public_id, 'status', b.status, 'scheduled_start_at', b.scheduled_start_at,
    'is_test_data', b.is_test_data,
    'aliases', (select jsonb_agg(p.alias order by bp.slot) from public.battle_participants bp join public.profiles p on p.id = bp.user_id where bp.battle_id = b.id),
    'attendance_count', (select count(*) from public.battle_attendance a where a.battle_id = b.id))
$$;

create function public.public_battles_feed() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'live', coalesce((select jsonb_agg(public.battle_card(b) order by b.updated_at desc) from public.battles b
      where b.visibility = 'publica' and b.kind <> 'prueba_medios'
        and b.status in ('preparacion_inmediata', 'check_in', 'preparacion', 'cuenta_regresiva', 'en_curso')), '[]'::jsonb),
    'upcoming', coalesce((select jsonb_agg(c order by c->>'scheduled_start_at') from (
      select public.battle_card(b) c from public.battles b
      where b.visibility = 'publica' and b.status = 'programada' and b.scheduled_start_at > now() - interval '15 minutes'
      order by b.scheduled_start_at limit 10) s), '[]'::jsonb)
  )
$$;

revoke execute on function public.public_battles_feed(), public.battle_card(public.battles) from public;
grant execute on function public.public_battles_feed(), public.battle_card(public.battles) to anon, authenticated, service_role;
