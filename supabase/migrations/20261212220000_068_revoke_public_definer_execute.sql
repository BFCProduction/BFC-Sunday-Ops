-- 068: Close public EXECUTE on two SECURITY DEFINER functions.
--
-- Postgres grants EXECUTE to PUBLIC on every new function. Migration 066
-- granted save_module_input_list_values_bulk to service_role but never revoked
-- the PUBLIC default, so the anon key could call it through
-- /rest/v1/rpc/save_module_input_list_values_bulk and write Input List cells
-- without going through module-content's PCO session check.
--
-- seed_event_weather_config is only used as the AFTER INSERT trigger on
-- public.events. Triggers do not need the caller to hold EXECUTE, so revoking
-- it does not change event creation.
--
-- Every other SECURITY DEFINER function in public already grants only
-- postgres and service_role (verified against production 2026-12-12).

revoke execute on function public.save_module_input_list_values_bulk(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_module_input_list_values_bulk(uuid, jsonb)
  to service_role;

revoke execute on function public.seed_event_weather_config()
  from public, anon, authenticated;
