-- Hibook: foto da lombada (Modo Estante).
-- MIGRAÇÃO ADITIVA: só cria duas colunas opcionais em books. Não apaga nem altera dados existentes.
-- Por quê: os catálogos usados no cadastro (Google Books e Open Library) só oferecem a capa da frente.
-- A única forma de ter a lombada real é o usuário enviar uma foto dela; o arquivo vai para o mesmo
-- bucket "book-covers" (pasta do próprio usuário, mesmas políticas do Storage) e o endereço fica aqui.
-- Livros sem foto continuam com a lombada gerada a partir das cores da capa.
-- As políticas RLS atuais de books continuam valendo para as novas colunas.
-- Pode ser executada mais de uma vez sem efeito colateral.

alter table public.books add column if not exists spine_path text;
alter table public.books add column if not exists spine_url text;

comment on column public.books.spine_path is 'Caminho da foto da lombada no bucket book-covers (opcional).';
comment on column public.books.spine_url is 'URL pública da foto da lombada (opcional).';
