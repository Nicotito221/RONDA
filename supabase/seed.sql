-- Datos iniciales identificados como PRUEBA. Nunca son una oferta real.
-- El importe es simbólico y está marcado is_test = true.
insert into public.plans (code, version, name, description, price_amount, currency, interval_months,
                          max_active_tournaments, max_registrations_per_period, is_test, active)
values ('competidor', 1, 'RONDA Competidor (PRUEBA)',
        'Inscripción a campeonatos elegibles según nivel y cupo. Importe de prueba: no es un precio real.',
        100.00, 'ARS', 1, 2, 4, true, true)
on conflict (code, version) do nothing;
