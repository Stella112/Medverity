-- Medverity schema. Every row of demo data carries is_synthetic.

create table people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role text not null check (role in ('lab','pharmacist','storage','investigator','clinician')),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table facilities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  type text not null check (type in ('hospital','clinic','pharmacy','store')),
  state text not null,
  region text not null,
  supplier_store_id uuid references facilities(id),
  followup_clinician_id uuid references people(id),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table ref_organisms (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  aliases text[] not null default '{}',
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table ref_antibiotics (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  aliases text[] not null default '{}',
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table products (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  aliases text[] not null default '{}',
  form text not null,
  strength text not null,
  manufacturer text not null,
  is_antibiotic boolean not null default false,
  antibiotic_id uuid references ref_antibiotics(id),
  min_c numeric not null,
  max_c numeric not null,
  freeze_sensitive boolean not null default false,
  heat_budget_hours integer,
  registration_regex text not null,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  check (min_c < max_c)
);

create table batches (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id),
  batch_number text not null,
  mfg_date date,
  expiry_date date,
  registration_number text,
  pack_flags jsonb not null default '{}',
  -- A bad pack must be storable, so this is a flag and not a constraint.
  pack_inconsistent boolean generated always as
    (coalesce(expiry_date <= mfg_date, false)) stored,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  unique (product_id, batch_number)
);

create table evidence (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('lab_book_photo','pack_photo','temp_chart_photo','logger_csv','report')),
  facility_id uuid references facilities(id),
  image_hash text,
  reading_a jsonb,
  reading_b jsonb,
  agreement jsonb,
  confirmed_fields jsonb,
  confirmed_by uuid references people(id),
  confirmed_at timestamptz,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);
-- The same image cannot be confirmed twice.
create unique index evidence_confirmed_once on evidence (image_hash, kind)
  where confirmed_at is not null and image_hash is not null;

create table dispensing_weeks (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references facilities(id),
  batch_id uuid not null references batches(id),
  iso_week date not null check (extract(isodow from iso_week) = 1),
  units integer not null check (units >= 0),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  unique (facility_id, batch_id, iso_week)
);

create table lab_results (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references facilities(id),
  iso_week date not null,
  organism_id uuid not null references ref_organisms(id),
  antibiotic_id uuid not null references ref_antibiotics(id),
  result text not null check (result in ('S','I','R')),
  evidence_id uuid not null references evidence(id),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);
create index on lab_results (antibiotic_id, facility_id, iso_week);

create table storage_readings (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references facilities(id),
  ts timestamptz not null,
  temp_c numeric not null,
  evidence_id uuid not null references evidence(id),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);
create index on storage_readings (facility_id, ts);

create table regulator_alerts (
  id uuid primary key default gen_random_uuid(),
  product_name text not null,
  batch_number text not null,
  finding text not null,
  publish_date date not null,
  source_url text not null,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  check (is_synthetic or source_url like 'https://%')
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references facilities(id),
  product_id uuid not null references products(id),
  batch_id uuid references batches(id),
  type text not null check (type in ('treatment_failure','quality_complaint')),
  reporter_id uuid not null references people(id),
  week date not null,
  status text not null default 'pending' check (status in ('pending','confirmed')),
  public_approved boolean not null default false,
  evidence_id uuid references evidence(id),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table ai_cache (
  id uuid primary key default gen_random_uuid(),
  image_hash text not null,
  kind text not null,
  model text not null,
  output jsonb not null,
  preextracted boolean not null default false,
  created_at timestamptz not null default now(),
  unique (image_hash, kind, model)
);

-- Counts AI calls for the daily caps.
create table ai_usage (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  visitor_id text not null,
  calls integer not null default 0 check (calls >= 0),
  created_at timestamptz not null default now(),
  unique (day, visitor_id)
);

create table cases (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id),
  window_start date not null,
  window_end date not null,
  status text not null default 'open' check (status in ('open','investigating','action','closed')),
  owner_id uuid not null references people(id),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  check (window_start <= window_end)
);

create table case_facilities (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id),
  facility_id uuid not null references facilities(id),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  unique (case_id, facility_id)
);

create table case_reports (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id),
  report_id uuid not null references reports(id),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  unique (case_id, report_id)
);

create table hypothesis_states (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id),
  hypothesis text not null check (hypothesis in ('resistance','quality','storage')),
  state text not null check (state in ('supported','weakened','open','cannot_separate')),
  reason text not null,
  evidence_ids uuid[] not null default '{}',
  metrics jsonb not null default '{}',
  computed_at timestamptz not null default now(),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  unique (case_id, hypothesis),
  check (state = 'open' or cardinality(evidence_ids) > 0)
);

create table actions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id),
  type text not null check (type in ('test','recall','referral')),
  batch_id uuid references batches(id),
  owner_id uuid not null references people(id),
  due_date date not null,
  status text not null default 'open' check (status in ('open','done')),
  note text,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  check (type <> 'recall' or batch_id is not null)
);

create table recall_acks (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references actions(id),
  facility_id uuid not null references facilities(id),
  acked_by uuid not null references people(id),
  acked_at timestamptz not null default now(),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  unique (action_id, facility_id)
);

-- Patients are coded. No other patient columns, by design.
create table patient_exposures (
  id uuid primary key default gen_random_uuid(),
  patient_code text not null check (patient_code ~ '^P-[0-9]{4}$'),
  facility_id uuid not null references facilities(id),
  batch_id uuid not null references batches(id),
  dispensed_on date not null,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table followup_tasks (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id),
  action_id uuid references actions(id),
  facility_id uuid not null references facilities(id),
  patient_code text not null check (patient_code ~ '^P-[0-9]{4}$'),
  type text not null check (type in ('clinical_review','repeat_lab')),
  owner_id uuid not null references people(id),
  due_date date not null,
  status text not null default 'open' check (status in ('open','done')),
  outcome text check (outcome in ('reviewed_no_change','treatment_changed_by_clinician','unreachable','no_action_needed','referred_for_testing')),
  outcome_by uuid references people(id),
  outcome_at timestamptz,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  unique (action_id, facility_id, patient_code),
  check (status <> 'done' or outcome is not null)
);

create table shifts (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people(id),
  started_at timestamptz not null default now(),
  signed_off_at timestamptz,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table handovers (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references shifts(id),
  from_id uuid not null references people(id),
  to_id uuid not null references people(id),
  item_type text not null check (item_type in ('case','action','followup_task')),
  item_id uuid not null,
  status text not null default 'pending' check (status in ('pending','accepted','reassigned')),
  resolved_at timestamptz,
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
create unique index handovers_one_pending on handovers (item_type, item_id) where status = 'pending';

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor text not null,
  action text not null,
  entity text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  at timestamptz not null default now(),
  is_synthetic boolean not null default true,
  created_at timestamptz not null default now()
);

create table settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value jsonb not null,
  created_at timestamptz not null default now()
);

insert into settings (key, value) values
  ('min_results', '30'),
  ('resistance_rise', '0.15'),
  ('resistance_flat', '0.05'),
  ('fisher_p', '0.05'),
  ('quality_top_share', '0.6'),
  ('quality_spread_share', '0.3'),
  ('coverage_min', '0.5'),
  ('coverage_good', '0.9'),
  ('jaccard_overlap', '0.8'),
  ('window_weeks', '6'),
  ('baseline_weeks', '12'),
  ('case_multi_count', '3'),
  ('case_multi_facilities', '2'),
  ('case_single_count', '4'),
  ('ai_visitor_daily_cap', '20'),
  ('ai_global_daily_cap', '100'),
  ('ai_max_tokens', '2000'),
  ('model_reader_a', '"claude-sonnet-5-5"'),
  ('model_reader_b', '"gemini-3.8-flash"'),
  ('model_text', '"claude-haiku-4-5"');
