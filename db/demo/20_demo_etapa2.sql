-- ─────────────────────────────────────────────────────────────
-- Solo demo local (etapa 2): más cuentas de prueba con perfil
-- completo y campeonatos DE PRUEBA con fechas relativas al
-- momento en que se crea la base. Todo marcado is_test_data.
-- ─────────────────────────────────────────────────────────────
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000005', 'rima@demo.ronda.test', '{"alias":"Rima_Zurda","is_test_data":true}'),
  ('00000000-0000-4000-8000-000000000006', 'beto@demo.ronda.test', '{"alias":"Beto_Bars","is_test_data":true}'),
  ('00000000-0000-4000-8000-000000000007', 'kalle@demo.ronda.test', '{"alias":"La_Kalle","time_zone":"America/Santiago","is_test_data":true}'),
  ('00000000-0000-4000-8000-000000000008', 'nube@demo.ronda.test', '{"alias":"Nube_MC","time_zone":"America/Mexico_City","is_test_data":true}'),
  ('00000000-0000-4000-8000-000000000009', 'filo@demo.ronda.test', '{"alias":"Doble_Filo","is_test_data":true}'),
  ('00000000-0000-4000-8000-00000000000a', 'verso@demo.ronda.test', '{"alias":"Verso_Libre","time_zone":"Europe/Madrid","is_test_data":true}')
on conflict (id) do nothing;

-- Perfiles de prueba completos (salvo Sol_Rimas, que queda sin onboarding para probarlo).
update public.profiles p set onboarded_at = now(), experience = v.exp, interests = v.ints, country = v.country
from (values
  ('00000000-0000-4000-8000-000000000001'::uuid, 'intermedio', array['boom bap', 'temáticas'], 'AR'),
  ('00000000-0000-4000-8000-000000000002'::uuid, 'avanzado', array['trap', 'sangre'], 'AR'),
  ('00000000-0000-4000-8000-000000000004'::uuid, 'avanzado', array['organización'], 'AR'),
  ('00000000-0000-4000-8000-000000000005'::uuid, 'nuevo', array['boom bap'], 'AR'),
  ('00000000-0000-4000-8000-000000000006'::uuid, 'intermedio', array['punchlines'], 'UY'),
  ('00000000-0000-4000-8000-000000000007'::uuid, 'intermedio', array['temáticas'], 'CL'),
  ('00000000-0000-4000-8000-000000000008'::uuid, 'nuevo', array['trap'], 'MX'),
  ('00000000-0000-4000-8000-000000000009'::uuid, 'avanzado', array['sangre', 'flow'], 'AR'),
  ('00000000-0000-4000-8000-00000000000a'::uuid, 'intermedio', array['escritura'], 'ES')
) as v(id, exp, ints, country)
where p.id = v.id;
update public.profile_private set adult_confirmed_at = now(), rules_accepted_version = '2026-12', rules_accepted_at = now()
where user_id in (select id from public.profiles where onboarded_at is not null and is_test_data);

-- Niveles de prueba.
update public.competitive_ratings r set level = v.lvl, rating = v.rating, provisional = v.prov
from (values
  ('00000000-0000-4000-8000-000000000001'::uuid, 2, 1310, false),
  ('00000000-0000-4000-8000-000000000002'::uuid, 2, 1345, false),
  ('00000000-0000-4000-8000-000000000005'::uuid, 1, 1200, true),
  ('00000000-0000-4000-8000-000000000006'::uuid, 2, 1290, false),
  ('00000000-0000-4000-8000-000000000007'::uuid, 2, 1325, false),
  ('00000000-0000-4000-8000-000000000008'::uuid, 1, 1180, true),
  ('00000000-0000-4000-8000-000000000009'::uuid, 4, 1620, false),
  ('00000000-0000-4000-8000-00000000000a'::uuid, 2, 1300, false)
) as v(id, lvl, rating, prov)
where r.user_id = v.id;

-- Campeonatos de prueba.
insert into public.tournaments (slug, name, description, organizer_id, organizer_name, status, level_min, level_max, size,
  min_participants, registration_opens_at, registration_closes_at, starts_at, ends_at, round_windows, rules_text, is_test_data)
values
  ('copa-prueba-nivel-1-2', 'Copa de Prueba · Niveles 1 y 2',
   'Campeonato de prueba para validar inscripciones, cupos y lista de espera. No es un evento real.',
   '00000000-0000-4000-8000-000000000004', 'RONDA (prueba)', 'inscripcion_abierta', 1, 2, 8, 4,
   now() - interval '1 day', now() + interval '7 days', now() + interval '10 days', now() + interval '12 days',
   jsonb_build_array(
     jsonb_build_object('round', 1, 'name', 'Cuartos', 'opens_at', now() + interval '10 days', 'closes_at', now() + interval '10 days 4 hours'),
     jsonb_build_object('round', 2, 'name', 'Semifinal', 'opens_at', now() + interval '11 days', 'closes_at', now() + interval '11 days 3 hours'),
     jsonb_build_object('round', 3, 'name', 'Final', 'opens_at', now() + interval '12 days', 'closes_at', now() + interval '12 days 2 hours')),
   E'1. Formato: 2 rondas de 30 segundos por competidor, misma base para ambos.\n2. Sorteo de quién empieza publicado antes de cada cruce.\n3. Tres jurados con rúbrica: técnica, flow, creatividad y respuesta (25 % cada una).\n4. Prohibido el contenido discriminatorio; moderación durante el evento.',
   true),
  ('torneo-prueba-completo', 'Torneo de Prueba · Cupo completo',
   'Campeonato de prueba con todas las plazas ocupadas para probar la lista de espera. No es un evento real.',
   '00000000-0000-4000-8000-000000000004', 'RONDA (prueba)', 'inscripcion_abierta', 1, 2, 8, 8,
   now() - interval '2 days', now() + interval '5 days', now() + interval '8 days', now() + interval '9 days',
   '[]'::jsonb, 'Mismas reglas que la Copa de Prueba.', true),
  ('liga-prueba-avanzados', 'Liga de Prueba · Niveles 3 a 5',
   'Campeonato de prueba publicado con inscripción futura. No es un evento real.',
   '00000000-0000-4000-8000-000000000004', 'RONDA (prueba)', 'publicado', 3, 5, 16, 8,
   now() + interval '5 days', now() + interval '15 days', now() + interval '20 days', now() + interval '24 days',
   '[]'::jsonb, 'Reglas a publicar antes de abrir la inscripción.', true)
on conflict (slug) do nothing;

-- Inscripciones sembradas (datos de prueba, cargados directamente).
insert into public.tournament_registrations (tournament_id, user_id, status, confirmed_at)
select t.id, u.id, 'confirmada', now()
from public.tournaments t,
     (values ('00000000-0000-4000-8000-000000000005'::uuid), ('00000000-0000-4000-8000-000000000006'::uuid),
             ('00000000-0000-4000-8000-000000000008'::uuid)) as u(id)
where t.slug = 'copa-prueba-nivel-1-2'
on conflict do nothing;

insert into public.tournament_registrations (tournament_id, user_id, status, confirmed_at)
select t.id, u.id, 'confirmada', now()
from public.tournaments t,
     (values ('00000000-0000-4000-8000-000000000002'::uuid), ('00000000-0000-4000-8000-000000000003'::uuid),
             ('00000000-0000-4000-8000-000000000005'::uuid), ('00000000-0000-4000-8000-000000000006'::uuid),
             ('00000000-0000-4000-8000-000000000007'::uuid), ('00000000-0000-4000-8000-000000000008'::uuid),
             ('00000000-0000-4000-8000-000000000009'::uuid), ('00000000-0000-4000-8000-00000000000a'::uuid)) as u(id)
where t.slug = 'torneo-prueba-completo'
on conflict do nothing;
