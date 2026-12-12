-- ─────────────────────────────────────────────────────────────
-- Solo demo local (etapa 4): jurados de prueba y un campeonato
-- relámpago con la inscripción cerrada, listo para sortear.
-- Formato corto (1 ronda de 20 s) para poder jugarlo en la demo.
-- ─────────────────────────────────────────────────────────────
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000b', 'jurado1@demo.ronda.test', '{"alias":"Jurado_Uno","is_test_data":true}'),
  ('00000000-0000-4000-8000-00000000000c', 'jurado2@demo.ronda.test', '{"alias":"Jurado_Dos","is_test_data":true}'),
  ('00000000-0000-4000-8000-00000000000d', 'jurado3@demo.ronda.test', '{"alias":"Jurado_Tres","is_test_data":true}')
on conflict (id) do nothing;
update public.profiles set onboarded_at = now(), experience = 'avanzado', country = 'AR'
 where id in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-00000000000d');
update public.profile_private set adult_confirmed_at = now(), rules_accepted_version = '2026-12', rules_accepted_at = now()
 where user_id in ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-00000000000d');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-8000-00000000000b', 'jurado'), ('00000000-0000-4000-8000-00000000000c', 'jurado'),
  ('00000000-0000-4000-8000-00000000000d', 'jurado')
on conflict do nothing;

insert into public.tournaments (slug, name, description, organizer_id, organizer_name, status, level_min, level_max, size,
  min_participants, registration_opens_at, registration_closes_at, starts_at, ends_at, battle_format, rules_text, is_test_data)
values ('copa-relampago-prueba', 'Copa Relámpago de Prueba',
  'Campeonato de prueba con la inscripción cerrada y cruces cortos (1 ronda de 20 segundos) para probar sorteo, jurados y llave en la demo. No es un evento real.',
  '00000000-0000-4000-8000-000000000004', 'RONDA (prueba)', 'inscripcion_cerrada', 1, 5, 8, 4,
  now() - interval '3 days', now() - interval '1 hour', now() - interval '30 minutes', now() + interval '2 days',
  '{"rounds": 1, "seconds_per_turn": 20}'::jsonb,
  E'1. Formato corto de prueba: 1 ronda de 20 segundos por competidor.\n2. Tres jurados con la rúbrica publicada.\n3. Se puede batallar ahora si los jurados están asignados.',
  true)
on conflict (slug) do nothing;
insert into public.tournament_transitions (tournament_id, from_status, to_status, reason)
select id, null, 'inscripcion_cerrada', 'Datos de prueba' from public.tournaments where slug = 'copa-relampago-prueba';

insert into public.tournament_registrations (tournament_id, user_id, status, confirmed_at)
select t.id, u.id, 'confirmada', now() - interval '2 days'
from public.tournaments t,
     (values ('00000000-0000-4000-8000-000000000001'::uuid), ('00000000-0000-4000-8000-000000000002'::uuid),
             ('00000000-0000-4000-8000-000000000005'::uuid), ('00000000-0000-4000-8000-000000000006'::uuid),
             ('00000000-0000-4000-8000-000000000007'::uuid), ('00000000-0000-4000-8000-000000000008'::uuid),
             ('00000000-0000-4000-8000-00000000000a'::uuid)) as u(id)
where t.slug = 'copa-relampago-prueba'
on conflict do nothing;
