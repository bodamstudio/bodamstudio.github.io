-- Bodam Studio 클라우드 저장소 설정 (Supabase → SQL Editor 에 붙여 넣고 Run)
-- 'models' 저장 공간을 만들고, 로그인한 사람은 자기 폴더(사용자 ID)의 파일만 보고·올리고·지울 수 있게 합니다.

insert into storage.buckets (id, name, public, file_size_limit)
values ('models', 'models', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "bodam read own"   on storage.objects;
drop policy if exists "bodam insert own" on storage.objects;
drop policy if exists "bodam update own" on storage.objects;
drop policy if exists "bodam delete own" on storage.objects;

create policy "bodam read own" on storage.objects for select to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "bodam insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'models' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "bodam update own" on storage.objects for update to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "bodam delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = auth.uid()::text);
