-- =====================================================================
-- Defensa: como máximo UNA alerta por minuto por medidor (antes, 30 min).
-- El ESP32 envía cada 15 s; sin esta espera, un sobreconsumo sostenido
-- generaría un aviso en cada lote. Con 1 min se puede mostrar la alerta
-- varias veces durante la presentación.
-- Solo cambia el valor por defecto de p_enfriamiento; el resto es igual.
-- =====================================================================
create or replace function public.evaluar_sobreconsumo(
    p_id_medidor   bigint,
    p_enfriamiento interval default interval '1 minute')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    a         record;
    v_umbral  numeric;
    v_fin     timestamptz;
    v_n       int;
    v_min     numeric;
    v_prom    numeric;
    v_alerta  bigint;
begin
    select ai.alerta_activa, ai.segundos_sostenido, ai.alias, m.id_usuario,
           coalesce(ai.umbral_corriente_a,
                    round(c.corriente_nominal_a * (1 + ai.margen_alerta_pct / 100.0), 3)) as umbral
      into a
    from public.aparatos_instalados ai
    join public.medidores_esp32 m on m.id_medidor = ai.id_medidor
    join public.catalogo_aparatos c on c.id_catalogo = ai.id_catalogo
    where ai.id_medidor = p_id_medidor;

    if not found or not a.alerta_activa then
        return null;
    end if;
    v_umbral := a.umbral;

    select max(l.fecha_hora) into v_fin
    from public.lecturas_energia l where l.id_medidor = p_id_medidor;
    if v_fin is null or v_fin < now() - interval '2 minutes' then
        return null;
    end if;

    select count(*), min(l.corriente_a), avg(l.corriente_a)
      into v_n, v_min, v_prom
    from public.lecturas_energia l
    where l.id_medidor = p_id_medidor
      and l.fecha_hora >  v_fin - make_interval(secs => a.segundos_sostenido)
      and l.fecha_hora <= v_fin;

    if v_n < ceil(a.segundos_sostenido * 0.8) or v_min <= v_umbral then
        return null;
    end if;

    if exists (select 1 from public.alertas x
               where x.id_medidor = p_id_medidor
                 and x.fecha_hora > now() - p_enfriamiento) then
        return null;
    end if;

    insert into public.alertas (id_medidor, corriente_a, umbral_a)
    values (p_id_medidor, round(v_prom, 4), v_umbral)
    returning id_alerta into v_alerta;

    return jsonb_build_object('id_alerta', v_alerta,
                              'id_medidor', p_id_medidor,
                              'id_usuario', a.id_usuario,
                              'alias', a.alias,
                              'corriente_a', round(v_prom, 4),
                              'umbral_a', v_umbral);
end;
$$;

revoke all on function public.evaluar_sobreconsumo(bigint, interval) from public, anon, authenticated;
grant execute on function public.evaluar_sobreconsumo(bigint, interval) to service_role;
