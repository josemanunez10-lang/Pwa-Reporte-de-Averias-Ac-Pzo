create extension if not exists pgcrypto;

create sequence if not exists public.averias_correlativo_seq;

create table if not exists public.averias (
  id uuid primary key,
  codigo_correlativo text not null unique,
  sede_sector text not null,
  tipo_falla text not null,
  severidad text not null check (severidad in ('Baja', 'Media', 'Alta')),
  descripcion text,
  reportado_por uuid references auth.users(id),
  turno_ref text,
  estado text not null default 'ABIERTO'
    check (estado in ('ABIERTO', 'EN_REVISION', 'ATENDIDO', 'CERRADO')),
  ubicacion_texto text,
  lat double precision,
  lng double precision,
  asignado_a uuid references auth.users(id),
  created_at_device timestamptz not null,
  created_at_server timestamptz not null default timezone('utc', now()),
  synced_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.averia_evidencias (
  id uuid primary key,
  averia_id uuid not null references public.averias(id) on delete cascade,
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  hash_sha256 text not null,
  orden integer not null default 1,
  captured_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.averia_bitacora (
  id uuid primary key default gen_random_uuid(),
  averia_id uuid not null references public.averias(id) on delete restrict,
  estado_anterior text,
  estado_nuevo text not null,
  observacion text,
  usuario_id uuid references auth.users(id),
  turno_ref text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists averias_sector_idx on public.averias(sede_sector);
create index if not exists averias_estado_idx on public.averias(estado);
create index if not exists averias_created_idx on public.averias(created_at_server desc);
create index if not exists evidencias_averia_idx on public.averia_evidencias(averia_id);
create index if not exists bitacora_averia_idx on public.averia_bitacora(averia_id);

create or replace function public.asignar_codigo_averia()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.codigo_correlativo is null
     or new.codigo_correlativo = ''
     or left(new.codigo_correlativo, 4) = 'LOC-' then
    new.codigo_correlativo :=
      'PZO-' || extract(year from now())::text || '-' ||
      lpad(nextval('public.averias_correlativo_seq')::text, 6, '0');
  end if;
  if new.reportado_por is null and auth.uid() is not null then
    new.reportado_por := auth.uid();
  end if;
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists averias_codigo_trigger on public.averias;
create trigger averias_codigo_trigger
before insert or update on public.averias
for each row execute function public.asignar_codigo_averia();

create or replace function public.registrar_bitacora_averia()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.averia_bitacora(
      averia_id, estado_anterior, estado_nuevo, observacion, usuario_id
    ) values (
      new.id, null, new.estado, 'Avería creada', auth.uid()
    );
  elsif new.estado is distinct from old.estado then
    insert into public.averia_bitacora(
      averia_id, estado_anterior, estado_nuevo, observacion, usuario_id
    ) values (
      new.id, old.estado, new.estado, 'Cambio de estado', auth.uid()
    );
  end if;
  return new;
end;
$$;

drop trigger if exists averias_bitacora_trigger on public.averias;
create trigger averias_bitacora_trigger
after insert or update on public.averias
for each row execute function public.registrar_bitacora_averia();

alter table public.averias enable row level security;
alter table public.averia_evidencias enable row level security;
alter table public.averia_bitacora enable row level security;

create policy "usuarios autenticados consultan averias"
on public.averias for select
to authenticated
using (true);

create policy "guardias crean averias"
on public.averias for insert
to authenticated
with check (reportado_por = auth.uid());

create policy "creador edita averia abierta"
on public.averias for update
to authenticated
using (reportado_por = auth.uid() and estado = 'ABIERTO')
with check (reportado_por = auth.uid() and estado = 'ABIERTO');

create policy "usuarios autenticados consultan evidencias"
on public.averia_evidencias for select
to authenticated
using (true);

create policy "usuarios autenticados registran evidencias"
on public.averia_evidencias for insert
to authenticated
with check (
  exists (
    select 1 from public.averias
    where id = averia_id and reportado_por = auth.uid()
  )
);

create policy "usuarios autenticados consultan bitacora"
on public.averia_bitacora for select
to authenticated
using (true);

insert into storage.buckets (id, name, public)
values ('averia-evidencias', 'averia-evidencias', false)
on conflict (id) do nothing;

create policy "usuarios autenticados suben evidencias"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'averia-evidencias'
  and (storage.foldername(name))[1] = 'averias'
);

create policy "usuarios autenticados consultan evidencias"
on storage.objects for select
to authenticated
using (bucket_id = 'averia-evidencias');
