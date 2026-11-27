-- DV Navigator Stage 1: RLS and foreign-key index improvements.
-- Re-runnable. Existing rows and application data are preserved.

begin;

drop policy if exists "Admins manage cycle country lists" on public.dv_cycle_country_lists;
drop policy if exists "Admins insert cycle country lists" on public.dv_cycle_country_lists;
drop policy if exists "Admins update cycle country lists" on public.dv_cycle_country_lists;
drop policy if exists "Admins delete cycle country lists" on public.dv_cycle_country_lists;

create policy "Admins insert cycle country lists"
  on public.dv_cycle_country_lists for insert to authenticated
  with check (public.is_dv_admin());
create policy "Admins update cycle country lists"
  on public.dv_cycle_country_lists for update to authenticated
  using (public.is_dv_admin())
  with check (public.is_dv_admin());
create policy "Admins delete cycle country lists"
  on public.dv_cycle_country_lists for delete to authenticated
  using (public.is_dv_admin());

create index if not exists dv_admin_subscription_actions_actor_idx
  on public.dv_admin_subscription_actions(actor_user_id);
create index if not exists dv_admin_subscription_actions_order_idx
  on public.dv_admin_subscription_actions(order_id);
create index if not exists dv_cycle_country_lists_updated_by_idx
  on public.dv_cycle_country_lists(updated_by);
create index if not exists dv_payment_orders_product_key_idx
  on public.dv_payment_orders(product_key);
create index if not exists dv_programs_updated_by_idx
  on public.dv_programs(updated_by);
create index if not exists dv_source_monitor_events_news_article_idx
  on public.dv_source_monitor_events(news_article_id);
create index if not exists dv_source_monitor_events_run_idx
  on public.dv_source_monitor_events(run_id);
create index if not exists dv_user_entitlements_last_order_idx
  on public.dv_user_entitlements(last_order_id);
create index if not exists news_article_events_actor_idx
  on public.news_article_events(actor_id);
create index if not exists news_articles_created_by_idx
  on public.news_articles(created_by);
create index if not exists news_articles_updated_by_idx
  on public.news_articles(updated_by);

commit;
