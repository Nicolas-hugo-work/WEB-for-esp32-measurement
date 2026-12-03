-- lecturas_energia → lecturas_corriente, y sin perder lecturas.
--
-- 1. La tabla guarda la corriente RMS medida (una fila por segundo), no energía: el nombre
--    confundía. La potencia y la energía se calculan en la web a partir de esta corriente.
-- 2. ingestar_lotes redondeaba la hora de cada lectura al segundo. Como la demora de la red
--    cambia entre lotes, a veces dos lecturas caían en el mismo segundo y la segunda se
--    descartaba (on conflict do nothing): se perdía ~2,6 % de las lecturas, y con ellas
--    energía y costo. Ahora se guarda con milisegundos.
--
-- Se ejecuta como una sola transacción (migración o SQL Editor): si algo falla, no cambia nada. Las políticas RLS, los permisos,
-- los índices y la llave foránea siguen a la tabla al renombrarla; las funciones y la vista
-- que la mencionan por nombre se redefinen aquí (mismas firmas, mismos permisos).
alter table public.lecturas_energia rename to lecturas_corriente;
alter index public.lecturas_energia_pkey rename to lecturas_corriente_pkey;
alter table public.lecturas_corriente
    rename constraint lecturas_energia_id_medidor_fkey to lecturas_corriente_id_medidor_fkey;

comment on table public.lecturas_corriente is
    'Corriente RMS medida por el ESP32, una fila por segundo (se borran a los 3 días). La potencia y la energía se calculan a partir de ella.';
comment on column public.lecturas_corriente.corriente_a is 'Corriente RMS en amperios (ya restado el ruido calibrado).';
comment on column public.lecturas_corriente.fecha_hora is 'Momento de la lectura: hora del servidor menos lo que tardó en enviarse (con milisegundos).';

-- ultima_lectura (vista)
create or replace view public.ultima_lectura with (security_invoker = true) as
select m.id_medidor, l.fecha_hora, l.corriente_a
from public.medidores_esp32 m
cross join lateral (
    select le.fecha_hora, le.corriente_a
    from public.lecturas_corriente le
    where le.id_medidor = m.id_medidor
    order by le.fecha_hora desc
    limit 1
) l;

-- lecturas_serie
create or replace function public.lecturas_serie(
    p_id_medidor bigint,
    p_desde      timestamptz,
    p_hasta      timestamptz,
    p_seg        int default 60)
returns table (t timestamptz, corriente_prom numeric, corriente_max numeric,
               corriente_min numeric, muestras int)
language sql
stable
security invoker
set search_path = ''
as $$
    select date_bin(
               make_interval(secs => greatest(
                   coalesce(p_seg, 60), 1,
                   ceil(extract(epoch from (p_hasta - p_desde)) / 900.0)::int)),
               l.fecha_hora,
               timestamptz '2000-01-01 00:00:00+00') as t,
           round(avg(l.corriente_a), 4),
           max(l.corriente_a),
           min(l.corriente_a),
           count(*)::int
    from public.lecturas_corriente l
    where l.id_medidor = p_id_medidor
      and l.fecha_hora >= p_desde
      and l.fecha_hora <  p_hasta
    group by 1
    order by 1;
$$;

-- evaluar_sobreconsumo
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
    from public.lecturas_corriente l where l.id_medidor = p_id_medidor;
    if v_fin is null or v_fin < now() - interval '2 minutes' then
        return null;
    end if;

    select count(*), min(l.corriente_a), avg(l.corriente_a)
      into v_n, v_min, v_prom
    from public.lecturas_corriente l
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

-- ingestar_lotes
create or replace function public.ingestar_lotes(
    p_token_hash  text,
    p_lecturas    jsonb,
    p_falla       jsonb default null,
    p_firmware    text  default null,
    p_calibracion jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_id        bigint;
    v_n         int := 0;
    v_codigo    text;
    v_bias      numeric;
    v_alerta    jsonb := null;
    v_recal     boolean := false;
    v_cal_ok    boolean;
    v_cal_ruido numeric;
begin
    select m.id_medidor into v_id
    from public.medidores_esp32 m
    where m.token_hash = p_token_hash and m.activo;
    if v_id is null then
        return jsonb_build_object('estado', 'no_autorizado');
    end if;

    if p_lecturas is not null and jsonb_typeof(p_lecturas) = 'array' then
        if jsonb_array_length(p_lecturas) > 120 then
            return jsonb_build_object('estado', 'lote_muy_grande');
        end if;
        insert into public.lecturas_corriente (id_medidor, fecha_hora, corriente_a)
        -- con milisegundos: redondear al segundo hacía chocar lecturas y se perdían
        select v_id, now() - make_interval(secs => x.dt), x.a
        from jsonb_to_recordset(p_lecturas) as x(dt numeric, a numeric)
        where x.dt between 0 and 3600 and x.a between 0 and 500
        on conflict (id_medidor, fecha_hora) do nothing;
        get diagnostics v_n = row_count;
    end if;

    if p_falla is not null and jsonb_typeof(p_falla) = 'object' then
        v_codigo := p_falla ->> 'codigo';
        v_bias   := nullif(p_falla ->> 'bias_v', '')::numeric;
        if v_bias is not null and (v_bias < 0 or v_bias >= 100) then
            v_bias := null;
        end if;
        if v_codigo in ('REVISAR_DIVISOR','FUERA_RANGO_ADC','SIN_CALIBRAR_CERO','CERO_FALLIDO')
           and not exists (select 1 from public.fallas_hardware f
                           where f.id_medidor = v_id and f.codigo = v_codigo
                             and f.fecha_hora > now() - interval '5 minutes') then
            insert into public.fallas_hardware (id_medidor, codigo, bias_v)
            values (v_id, v_codigo, v_bias);
        end if;
    end if;

    -- Resultado de una calibración del cero (la web lo muestra como aviso).
    if p_calibracion is not null and jsonb_typeof(p_calibracion) = 'object' then
        v_cal_ok := coalesce(p_calibracion -> 'ok' = 'true'::jsonb, false);
        if jsonb_typeof(p_calibracion -> 'ruido_a') = 'number' then
            v_cal_ruido := (p_calibracion ->> 'ruido_a')::numeric;
            if v_cal_ruido < 0 or v_cal_ruido >= 50 then
                v_cal_ruido := null;
            end if;
        end if;
        update public.medidores_esp32
        set calibracion_ok      = v_cal_ok,
            calibracion_en      = now(),
            calibracion_ruido_a = round(v_cal_ruido, 4),
            calibracion_motivo  = case
                when v_cal_ok then null
                when p_calibracion ->> 'motivo' in ('ruido_alto', 'cableado') then p_calibracion ->> 'motivo'
                else 'desconocido'
            end
        where id_medidor = v_id;
    end if;

    -- Entrega la solicitud de recalibración (una sola vez) y la limpia.
    select m.recalibrar_solicitado into v_recal
    from public.medidores_esp32 m
    where m.id_medidor = v_id
    for update;

    update public.medidores_esp32
    set ultima_conexion       = now(),
        firmware_version      = coalesce(p_firmware, firmware_version),
        recalibrar_solicitado = false
    where id_medidor = v_id;

    if v_n > 0 then
        v_alerta := public.evaluar_sobreconsumo(v_id);
    end if;

    return jsonb_build_object('estado', 'ok', 'insertadas', v_n, 'alerta', v_alerta,
                              'recalibrar', coalesce(v_recal, false));
end;
$$;

-- resumir_lecturas_hora
create or replace function public.resumir_lecturas_hora()
returns void
language sql
security definer
set search_path = ''
as $$
    insert into public.lecturas_hora
           (id_medidor, hora, corriente_prom, corriente_max, corriente_min, muestras)
    select l.id_medidor, date_trunc('hour', l.fecha_hora),
           round(avg(l.corriente_a), 4), max(l.corriente_a), min(l.corriente_a), count(*)
    from public.lecturas_corriente l
    where l.fecha_hora >= date_trunc('hour', now()) - interval '48 hours'
      and l.fecha_hora <  date_trunc('hour', now())
    group by l.id_medidor, date_trunc('hour', l.fecha_hora)
    on conflict (id_medidor, hora) do update
        set corriente_prom = excluded.corriente_prom,
            corriente_max  = excluded.corriente_max,
            corriente_min  = excluded.corriente_min,
            muestras       = excluded.muestras;
$$;

-- purgar_lecturas
create or replace function public.purgar_lecturas(p_dias int default 3)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    n bigint;
begin
    if p_dias < 2 then
        raise exception 'p_dias debe ser >= 2 (el resumen por hora revisa las ultimas 48 h)';
    end if;
    perform public.resumir_lecturas_hora();
    delete from public.lecturas_corriente
    where fecha_hora < now() - make_interval(days => p_dias);
    get diagnostics n = row_count;
    return n;
end;
$$;
