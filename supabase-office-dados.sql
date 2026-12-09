-- Vivarth — dados complementares do Escritório (RG, gênero, estado civil,
-- profissão, foto) — RODAR NO PAINEL SUPABASE (SQL Editor) depois do
-- supabase.sql principal e do supabase-kit-discount.sql. Idempotente.
-- Sem isso, o Escritório salva os dados complementares só neste aparelho
-- (aviso aparece na tela); com ele, salvam no perfil do consultor.

alter table public.consultants
  add column if not exists rg text,
  add column if not exists genero text,
  add column if not exists estado_civil text,
  add column if not exists profissao text,
  add column if not exists foto_path text;

alter table public.consultants
  drop constraint if exists consultants_foto_path_check;
alter table public.consultants
  add constraint consultants_foto_path_check
  check (foto_path is null or foto_path like auth_user_id::text || '/%');

-- Atualiza os dados complementares do próprio consultor. Não permite
-- aprovar a si mesmo, trocar kit, pagamento ou ID. foto_path null mantém
-- a foto atual; os demais campos null mantêm o valor atual.
create or replace function public.update_my_profile_extra(
  p_rg text, p_genero text, p_estado_civil text, p_profissao text, p_foto_path text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.consultants;
begin
  update public.consultants
     set rg = coalesce(p_rg, rg),
         genero = coalesce(p_genero, genero),
         estado_civil = coalesce(p_estado_civil, estado_civil),
         profissao = coalesce(p_profissao, profissao),
         foto_path = coalesce(p_foto_path, foto_path)
   where auth_user_id = auth.uid()
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Cadastro não encontrado.' using errcode = '28000';
  end if;
  return to_jsonb(v_row);
end;
$$;

revoke all on function public.update_my_profile_extra(text, text, text, text, text) from public, anon;
grant execute on function public.update_my_profile_extra(text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
