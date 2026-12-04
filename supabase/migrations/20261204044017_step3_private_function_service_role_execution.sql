begin;
grant execute on function private.reserve_dv_plan_ai_quota(uuid,text,text,integer,boolean) to service_role;
grant execute on function private.commit_dv_plan_ai_quota(uuid,uuid) to service_role;
grant execute on function private.release_dv_plan_ai_quota(uuid,uuid) to service_role;
grant execute on function private.claim_dv_profile_slot(uuid,text,text,text) to service_role;
grant execute on function private.get_dv_plan_ai_quota_snapshot(uuid,text,text,integer,boolean) to service_role;
commit;