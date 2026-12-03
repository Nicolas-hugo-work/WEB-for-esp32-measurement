-- Se quita el rol de administrador (decisión del 2026-12-03): el proyecto es de un solo usuario
-- y el catálogo general (id_usuario null) se mantiene desde Supabase (SQL Editor / Table Editor).
-- Desde la web nadie puede crear, editar ni borrar aparatos generales; cada usuario sigue
-- manejando sus aparatos propios con las políticas catalogo_crear / editar / borrar.
--
-- Se ejecuta como una sola transacción (migración o SQL Editor): si algo falla, no cambia nada.

drop policy if exists catalogo_admin_crear  on public.catalogo_aparatos;
drop policy if exists catalogo_admin_editar on public.catalogo_aparatos;
drop policy if exists catalogo_admin_borrar on public.catalogo_aparatos;

drop function if exists public.es_admin();
drop table if exists public.administradores;
