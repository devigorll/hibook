-- Hibook: citações favoritas (trechos marcantes de cada livro, com página).
-- MIGRAÇÃO ADITIVA: só cria a tabela book_quotes, seus índices e políticas. Não apaga nem altera dados existentes.
-- Por que uma tabela nova e não book_notes: a anotação é um comentário seu sobre o livro (título + texto);
-- a citação é o trecho do próprio autor, copiado como está. Separadas, cada uma tem regras e tela próprias
-- e dá para listar todas as citações da conta numa tela só.
-- Pode ser executada mais de uma vez sem efeito colateral.

create table if not exists public.book_quotes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id    uuid not null references public.books (id) on delete cascade,
  content    text not null,
  page       integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint book_quotes_content_length check (char_length(btrim(content)) between 1 and 2000),
  constraint book_quotes_page_positive  check (page is null or page > 0)
);

comment on table public.book_quotes is 'Citações favoritas: trechos de um livro salvos pelo usuário.';
comment on column public.book_quotes.page is 'Página do trecho (opcional).';

create index if not exists book_quotes_book_idx on public.book_quotes (book_id, page);
create index if not exists book_quotes_user_created_idx on public.book_quotes (user_id, created_at desc);

-- updated_at automático
create or replace function public.book_quotes_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists book_quotes_touch on public.book_quotes;
create trigger book_quotes_touch
  before update on public.book_quotes
  for each row execute function public.book_quotes_touch();

-- RLS: cada usuário só vê e altera as próprias citações, e só em livros que são dele.
alter table public.book_quotes enable row level security;

drop policy if exists "book_quotes_select_own" on public.book_quotes;
create policy "book_quotes_select_own" on public.book_quotes
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "book_quotes_insert_own" on public.book_quotes;
create policy "book_quotes_insert_own" on public.book_quotes
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = auth.uid())
  );

drop policy if exists "book_quotes_update_own" on public.book_quotes;
create policy "book_quotes_update_own" on public.book_quotes
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = auth.uid())
  );

drop policy if exists "book_quotes_delete_own" on public.book_quotes;
create policy "book_quotes_delete_own" on public.book_quotes
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.book_quotes to authenticated;
