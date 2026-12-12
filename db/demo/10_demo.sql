-- ─────────────────────────────────────────────────────────────
-- Solo demo local: usuarios de prueba y estado del simulador de
-- pagos. No se aplica en Supabase real.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.demo_payment_simulator (
  kind text not null check (kind in ('preapproval', 'authorized_payment', 'notification')),
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (kind, id)
);
alter table public.demo_payment_simulator enable row level security;
revoke all on public.demo_payment_simulator from anon, authenticated;
grant all on public.demo_payment_simulator to service_role;

-- Lista de cuentas de prueba para el selector de ingreso de la demo.
create or replace function public.demo_list_users() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'alias', p.alias, 'time_zone', p.time_zone,
    'roles', coalesce((select jsonb_agg(role) from public.user_roles where user_id = p.id), '[]'::jsonb)) order by p.alias), '[]'::jsonb)
  from public.profiles p where p.is_test_data
$$;
revoke execute on function public.demo_list_users() from public, anon, authenticated;
grant execute on function public.demo_list_users() to service_role;

-- Cuentas de prueba (identificadas con is_test_data). Correos en .test: no existen.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000001', 'luna@demo.ronda.test', '{"alias":"MC_Luna","is_test_data":true}'),
  ('00000000-0000-4000-8000-000000000002', 'tano@demo.ronda.test', '{"alias":"Tano_Flow","is_test_data":true}'),
  ('00000000-0000-4000-8000-000000000003', 'sol@demo.ronda.test', '{"alias":"Sol_Rimas","time_zone":"America/Montevideo","is_test_data":true}'),
  ('00000000-0000-4000-8000-000000000004', 'admin@demo.ronda.test', '{"alias":"Admin_Demo","is_test_data":true}')
on conflict (id) do nothing;
insert into public.user_roles (user_id, role) values ('00000000-0000-4000-8000-000000000004', 'administrador')
on conflict do nothing;
