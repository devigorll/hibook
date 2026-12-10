-- Hibook v2: ordem das listas, situação de leitura, favoritos e resenha.
-- MIGRAÇÃO ADITIVA: só cria colunas, índices e uma função. Não apaga nem altera dados existentes
-- (a única escrita preenche a nova coluna lists.position, que antes não existia).
-- As políticas RLS atuais de lists e books continuam valendo para as novas colunas.
-- Pode ser executada mais de uma vez sem efeito colateral.

-- ------------------------------------------------------------
-- 1) Ordem das listas (arrastar e soltar na barra lateral)
-- ------------------------------------------------------------
alter table public.lists add column if not exists position integer;

-- Posição inicial = ordem atual (data de criação), por usuário. Só preenche onde está vazio.
with ordered as (
  select id, row_number() over (partition by user_id order by created_at) - 1 as pos
  from public.lists
)
update public.lists l
set position = o.pos
from ordered o
where l.id = o.id and l.position is null;

create index if not exists lists_user_position_idx on public.lists (user_id, position);

-- Grava a ordem inteira de uma vez (uma transação).
-- security invoker: roda com a permissão de quem chama, então a RLS de lists continua valendo;
-- o filtro por auth.uid() garante que só as listas do próprio usuário mudam.
create or replace function public.reorder_lists(list_ids uuid[])
returns void
language sql
security invoker
set search_path = public
as $$
  update public.lists l
  set position = t.ord - 1
  from unnest(list_ids) with ordinality as t(id, ord)
  where l.id = t.id
    and l.user_id = auth.uid();
$$;

grant execute on function public.reorder_lists(uuid[]) to authenticated;

-- ------------------------------------------------------------
-- 2) Situação de leitura e datas
--    null = ainda não definida (o app deduz pelo progresso, como antes)
-- ------------------------------------------------------------
alter table public.books
  add column if not exists reading_status text,
  add column if not exists started_at     date,
  add column if not exists finished_at    date;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'books_reading_status_check') then
    alter table public.books
      add constraint books_reading_status_check
      check (reading_status is null or reading_status in ('want', 'reading', 'read', 'abandoned'));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'books_reading_dates_check') then
    alter table public.books
      add constraint books_reading_dates_check
      check (started_at is null or finished_at is null or finished_at >= started_at);
  end if;
end $$;

-- ------------------------------------------------------------
-- 3) Favoritos
-- ------------------------------------------------------------
alter table public.books add column if not exists is_favorite boolean not null default false;

create index if not exists books_user_favorite_idx on public.books (user_id) where is_favorite;

-- ------------------------------------------------------------
-- 4) Resenha pessoal
-- ------------------------------------------------------------
alter table public.books add column if not exists review text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'books_review_length_check') then
    alter table public.books
      add constraint books_review_length_check
      check (review is null or char_length(review) <= 5000);
  end if;
end $$;
