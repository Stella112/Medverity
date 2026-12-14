-- Resetting the demo must not remove real regulator alerts (is_synthetic = false).
create or replace function fn_reset_demo() returns void language plpgsql as $$
begin
  create temporary table kept_alerts on commit drop as
    select * from regulator_alerts where not is_synthetic;
  truncate people, facilities, ref_organisms, ref_antibiotics, products, batches, evidence, dispensing_weeks,
    lab_results, storage_readings, regulator_alerts, reports, cases, case_facilities, case_reports,
    hypothesis_states, actions, recall_acks, patient_exposures, followup_tasks, shifts, handovers, audit_log;
  perform fn_seed_demo();
  insert into regulator_alerts select * from kept_alerts;
  drop table kept_alerts;
end $$;
