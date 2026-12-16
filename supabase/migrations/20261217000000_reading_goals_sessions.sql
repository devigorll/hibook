-- Hibook: meta de leitura anual e sessões de leitura (sequência de dias, páginas por mês, ritmo).
-- MIGRAÇÃO ADITIVA: só cria duas tabelas novas, índices e políticas RLS. Não toca em books, lists
-- nem em nenhum dado existente. Pode ser executada mais de uma vez sem efeito colateral.

-- ------------------------------------------------------------
-- 1) Meta anual: quantos livros o usuário quer ler em cada ano
-- ------------------------------------------------------------
create table if not exists public.reading_goals (
  user_id      uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  year         integer not null check (year between 2000 and 2100),
  target_books integer not null check (target_books between 1 and 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, year)
);

alter table public.reading_goals enable row level security;

drop policy if exists "reading_goals_select_own" on public.reading_goals;
drop policy if exists "reading_goals_insert_own" on public.reading_goals;
drop policy if exists "reading_goals_update_own" on public.reading_goals;
drop policy if exists "reading_goals_delete_own" on public.reading_goals;

create policy "reading_goals_select_own" on public.reading_goals
  for select to authenticated using (user_id = auth.uid());
create policy "reading_goals_insert_own" on public.reading_goals
  for insert to authenticated with check (user_id = auth.uid());
create policy "reading_goals_update_own" on public.reading_goals
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reading_goals_delete_own" on public.reading_goals
  for delete to authenticated using (user_id = auth.uid());

-- ------------------------------------------------------------
-- 2) Sessões de leitura: quanto foi lido em cada dia, por livro
--    Criadas automaticamente quando a página atual avança, ou à mão em "Registrar leitura".
--    Ao excluir um livro, as sessões dele saem junto (on delete cascade).
-- ------------------------------------------------------------
create table if not exists public.reading_sessions (
  id         uuid    primary key default gen_random_uuid(),
  user_id    uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  book_id    uuid    not null references public.books (id) on delete cascade,
  read_on    date    not null default current_date,
  pages      integer not null default 0 check (pages between 0 and 5000),
  minutes    integer check (minutes is null or minutes between 1 and 1440),
  start_page integer check (start_page is null or start_page >= 0),
  end_page   integer check (end_page is null or end_page >= 0),
  created_at timestamptz not null default now(),
  constraint reading_sessions_has_content check (pages > 0 or minutes is not null)
);

create index if not exists reading_sessions_user_day_idx on public.reading_sessions (user_id, read_on);
create index if not exists reading_sessions_book_idx on public.reading_sessions (book_id);

alter table public.reading_sessions enable row level security;

drop policy if exists "reading_sessions_select_own" on public.reading_sessions;
drop policy if exists "reading_sessions_insert_own" on public.reading_sessions;
drop policy if exists "reading_sessions_update_own" on public.reading_sessions;
drop policy if exists "reading_sessions_delete_own" on public.reading_sessions;

create policy "reading_sessions_select_own" on public.reading_sessions
  for select to authenticated using (user_id = auth.uid());
-- Só dá para registrar sessão em livro do próprio usuário.
create policy "reading_sessions_insert_own" on public.reading_sessions
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = auth.uid())
  );
create policy "reading_sessions_update_own" on public.reading_sessions
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reading_sessions_delete_own" on public.reading_sessions
  for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.reading_goals to authenticated;
grant select, insert, update, delete on public.reading_sessions to authenticated;
