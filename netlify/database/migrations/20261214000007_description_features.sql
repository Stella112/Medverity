-- Failure reports with organisms, dispensing records, outstanding lab results,
-- reporter sign-in links, the closed-case feed and batch manufacturers.

alter table batches add column manufacturer text;

alter table reports add column organism_id uuid references ref_organisms(id);
alter table reports add column approved_by uuid references people(id);
alter table reports add column approved_at timestamptz;

alter table cases add column public_note text;
alter table cases add column published_at timestamptz;

-- Pharmacy dispensing records. Coded patients only, like every patient table.
create table dispensing_records (
  id uuid primary key default gen_random_uuid(),
  patient_code text not null check (patient_code ~ '^P-[0-9]{4}$'),
  facility_id uuid not null references facilities(id),
  batch_id uuid not null references batches(id),
  dispensed_on date not null,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  unique (patient_code, facility_id, batch_id, dispensed_on)
);

-- Lab results asked for and not yet back.
create table lab_requests (
  id uuid primary key default gen_random_uuid(),
  patient_code text not null check (patient_code ~ '^P-[0-9]{4}$'),
  facility_id uuid not null references facilities(id),
  requested_on date not null,
  received_on date,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

-- A pharmacist or clinician asks for access; an investigator approves; a one-time link signs them in.
create table reporter_requests (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  role text not null check (role in ('pharmacist','clinician')),
  facility_id uuid not null references facilities(id),
  status text not null default 'pending' check (status in ('pending','approved','used','rejected')),
  token_hash text unique,
  person_id uuid references people(id),
  decided_by uuid references people(id),
  decided_at timestamptz,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

-- A patient can need both a review and a chased lab result.
alter table followup_tasks drop constraint followup_tasks_action_id_facility_id_patient_code_key;
alter table followup_tasks add constraint followup_tasks_once unique (action_id, facility_id, patient_code, type);

-- A recall builds the exposure list from dispensing records, then the tasks.
create or replace function fn_generate_followups(p_action uuid)
returns integer language plpgsql as $$
declare
  v_reviews integer;
  v_labs integer;
begin
  insert into patient_exposures (patient_code, facility_id, batch_id, dispensed_on)
  select d.patient_code, d.facility_id, d.batch_id, d.dispensed_on
    from actions a join dispensing_records d on d.batch_id = a.batch_id
   where a.id = p_action and a.type = 'recall'
     and not exists (select 1 from patient_exposures e
                      where e.patient_code = d.patient_code and e.facility_id = d.facility_id and e.batch_id = d.batch_id);

  insert into followup_tasks (case_id, action_id, facility_id, patient_code, type, owner_id, due_date)
  select distinct a.case_id, a.id, e.facility_id, e.patient_code, 'clinical_review',
         f.followup_clinician_id, current_date + 3
    from actions a
    join patient_exposures e on e.batch_id = a.batch_id
    join facilities f on f.id = e.facility_id
   where a.id = p_action and a.type = 'recall' and f.followup_clinician_id is not null
  on conflict (action_id, facility_id, patient_code, type) do nothing;
  get diagnostics v_reviews = row_count;

  insert into followup_tasks (case_id, action_id, facility_id, patient_code, type, owner_id, due_date)
  select distinct a.case_id, a.id, e.facility_id, e.patient_code, 'repeat_lab',
         f.followup_clinician_id, current_date + 3
    from actions a
    join patient_exposures e on e.batch_id = a.batch_id
    join lab_requests l on l.patient_code = e.patient_code and l.facility_id = e.facility_id and l.received_on is null
    join facilities f on f.id = e.facility_id
   where a.id = p_action and a.type = 'recall' and f.followup_clinician_id is not null
  on conflict (action_id, facility_id, patient_code, type) do nothing;
  get diagnostics v_labs = row_count;

  return v_reviews + v_labs;
end $$;

-- A resolved handover is history and cannot be rewritten.
create function fn_handover_history() returns trigger language plpgsql as $$
begin
  if old.status <> 'pending' then
    raise exception 'handover history is add-only: this item is already %', old.status;
  end if;
  return new;
end $$;
create trigger handovers_resolved_once before update on handovers
  for each row execute function fn_handover_history();

-- Additions to the demo data. Runs after fn_seed_demo().
create function fn_seed_extra() returns void language plpgsql as $$
begin
  update batches set manufacturer = case batch_number
    when 'DEMO-C201' then 'Demo Labs (fictional)'
    when 'DEMO-C202' then 'Demo Remedies (fictional)'
    when 'DEMO-C203' then 'Demo Generics (fictional)'
    when 'DEMO-C204' then 'Demo Healthworks (fictional)'
    else (select p.manufacturer from products p where p.id = batches.product_id)
  end;

  -- Organisms named on the antibiotic failure reports.
  update reports r set organism_id = fn_sid('org:' || v.o)
    from (values ('a1','ecoli'), ('a2','kpneu'), ('a3','saur'), ('a4','ecoli'), ('a5','kpneu'),
                 ('a6','saur'), ('a7','ecoli'), ('a8','kpneu')) as v(k, o)
   where r.id = fn_sid('report:' || v.k);

  insert into dispensing_records (patient_code, facility_id, batch_id, dispensed_on)
  select patient_code, facility_id, batch_id, dispensed_on from patient_exposures;

  insert into dispensing_records (patient_code, facility_id, batch_id, dispensed_on)
  select 'P-' || lpad((200 + g)::text, 4, '0'),
         fn_sid('facility:' || (array['riverside', 'hillcrest', 'lakeside'])[1 + g % 3]),
         fn_sid('batch:DEMO-C20' || (1 + g % 4)), date '2026-11-09' + (g % 14)
    from generate_series(1, 12) g;

  insert into lab_requests (patient_code, facility_id, requested_on)
  select d.patient_code, d.facility_id, d.dispensed_on + 7
    from dispensing_records d
   where d.patient_code in ('P-0204', 'P-0208', 'P-0212');
end $$;

create or replace function fn_reset_demo() returns void language plpgsql as $$
begin
  create temporary table kept_alerts on commit drop as
    select * from regulator_alerts where not is_synthetic;
  truncate people, facilities, ref_organisms, ref_antibiotics, products, batches, evidence, dispensing_weeks,
    lab_results, storage_readings, regulator_alerts, reports, cases, case_facilities, case_reports,
    hypothesis_states, actions, recall_acks, patient_exposures, followup_tasks, shifts, handovers, audit_log,
    dispensing_records, lab_requests, reporter_requests;
  perform fn_seed_demo();
  perform fn_seed_extra();
  insert into regulator_alerts select * from kept_alerts;
  drop table kept_alerts;
end $$;

select fn_seed_extra();
