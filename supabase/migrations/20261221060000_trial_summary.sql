-- Return only the caller's count and trial dates, even after recipe access expires.
begin;
create or replace function public.mep_my_trial_summary()
returns jsonb language sql stable security definer set search_path = ''
as $$
 select jsonb_build_object('started',t.started_at,'ends',t.ends_at,
   'expired',t.ends_at <= now(),'count',(select count(*) from public.recipes r where r.user_id=t.user_id))
 from public.menu_margin_cardless_trials t
 where t.user_id=(select auth.uid()) limit 1
$$;
revoke all on function public.mep_my_trial_summary() from public, anon;
grant execute on function public.mep_my_trial_summary() to authenticated;
commit;
