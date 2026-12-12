-- ─────────────────────────────────────────────────────────────
-- Solo demo local (etapa 5): un profesional ya verificado, uno con
-- la verificación pendiente de revisión y una cuenta de moderación.
-- Todo es de prueba: las organizaciones no existen.
-- ─────────────────────────────────────────────────────────────
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000e', 'productora@demo.ronda.test', '{"alias":"Productora_Sur","is_test_data":true}'),
  ('00000000-0000-4000-8000-00000000000f', 'scout@demo.ronda.test', '{"alias":"Scout_Norte","is_test_data":true}'),
  ('00000000-0000-4000-8000-000000000010', 'moderacion@demo.ronda.test', '{"alias":"Mod_Demo","is_test_data":true}')
on conflict (id) do nothing;
update public.profiles set onboarded_at = now(), experience = 'avanzado', country = 'AR', interests = array['organización']
 where id in ('00000000-0000-4000-8000-00000000000e', '00000000-0000-4000-8000-00000000000f', '00000000-0000-4000-8000-000000000010');
update public.profile_private set adult_confirmed_at = now(), rules_accepted_version = '2026-12', rules_accepted_at = now()
 where user_id in ('00000000-0000-4000-8000-00000000000e', '00000000-0000-4000-8000-00000000000f', '00000000-0000-4000-8000-000000000010');

insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-8000-00000000000f', 'scout'),
  ('00000000-0000-4000-8000-000000000010', 'moderador')
on conflict do nothing;
update public.profiles set verified_professional = 'productor', verified_organization = 'Sello de Prueba Norte'
 where id = '00000000-0000-4000-8000-00000000000f';
insert into public.verification_requests (user_id, professional_type, organization, links, statement, status, reviewed_at, review_note)
values ('00000000-0000-4000-8000-00000000000f', 'productor', 'Sello de Prueba Norte', 'https://example.org/sello-de-prueba',
        'Cuenta de prueba verificada para la demo local. No es una organización real.', 'aprobada', now(), 'Datos de prueba')
on conflict do nothing;
insert into public.verification_requests (user_id, professional_type, organization, links, statement)
values ('00000000-0000-4000-8000-00000000000e', 'organizador', 'Productora Sur (prueba)', 'https://example.org/productora-sur',
        'Organizamos noches de freestyle en Rosario y buscamos artistas nuevos para fechas del verano. Cuenta de prueba.')
on conflict do nothing;
