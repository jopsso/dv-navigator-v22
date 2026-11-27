-- DV Navigator Stage 1: restrict SECURITY DEFINER function exposure.
-- Applied to the existing project as stage1_function_privilege_hardening.
-- Re-runnable; does not modify user data, purchases, entitlements or editorial content.

begin;

-- These functions only inspect the current caller's own admin/entitlement rows.
-- SECURITY INVOKER makes the existing RLS policies enforce row ownership.
alter function public.is_dv_admin() security invoker;
alter function public.is_dv_admin() set search_path = pg_catalog;
revoke execute on function public.is_dv_admin() from public, anon;
grant execute on function public.is_dv_admin() to authenticated;

alter function public.dv_has_current_access(text) security invoker;
alter function public.dv_has_current_access(text) set search_path = pg_catalog;
revoke execute on function public.dv_has_current_access(text) from public, anon;
grant execute on function public.dv_has_current_access(text) to authenticated;

-- Public visitors can read published material without invoking an admin RPC.
drop policy if exists "Public read published news" on public.news_articles;
drop policy if exists "Anonymous read published news" on public.news_articles;
drop policy if exists "Authenticated read published news and admin drafts" on public.news_articles;
create policy "Anonymous read published news"
  on public.news_articles for select to anon
  using (status = 'published');
create policy "Authenticated read published news and admin drafts"
  on public.news_articles for select to authenticated
  using (status = 'published' or public.is_dv_admin());

drop policy if exists "Public read published DV status" on public.dv_programs;
drop policy if exists "Anonymous read published DV status" on public.dv_programs;
drop policy if exists "Authenticated read published DV status and admin drafts" on public.dv_programs;
create policy "Anonymous read published DV status"
  on public.dv_programs for select to anon
  using (is_published);
create policy "Authenticated read published DV status and admin drafts"
  on public.dv_programs for select to authenticated
  using (is_published or public.is_dv_admin());

-- Trigger handlers continue running through their existing triggers, but are no
-- longer callable as public PostgREST RPC endpoints.
revoke execute on function public.handle_new_dv_user() from public, anon, authenticated;
revoke execute on function public.guard_news_article_editorial_transition() from public, anon, authenticated;
revoke execute on function public.log_news_article_editorial_event() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- Keep SECURITY DEFINER trigger functions' name resolution constrained.
alter function public.guard_news_article_editorial_transition() set search_path = pg_catalog;
alter function public.log_news_article_editorial_event() set search_path = pg_catalog;
alter function public.rls_auto_enable() set search_path = pg_catalog;

notify pgrst, 'reload schema';
commit;
