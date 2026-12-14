-- Closer to the product description: expiry after manufacture is a database rule, the exact test
-- runs in the database, six facilities, one overdue acknowledgement, and case A's recall is not yet sent.

-- A pack with impossible dates is still recorded: the dates as read go on the flag, not in the columns.
update batches set
  pack_flags = pack_flags || jsonb_build_object('expiry_not_after_mfg', true, 'confirmed_inconsistency', true,
                                                'mfg_date', mfg_date, 'expiry_date', expiry_date),
  mfg_date = null, expiry_date = null
 where expiry_date <= mfg_date;
alter table batches add constraint batches_expiry_after_mfg check (expiry_date > mfg_date);

create or replace view v_batch_checks as
select b.id as batch_id,
       coalesce((b.pack_flags ->> 'expiry_not_after_mfg')::boolean, false) as expiry_not_after_mfg,
       b.registration_number is not null and b.registration_number !~ p.registration_regex as registration_bad,
       coalesce((b.pack_flags ->> 'expiry_not_after_mfg')::boolean, false)
         or (b.registration_number is not null and b.registration_number !~ p.registration_regex) as inconsistent
  from batches b join products p on p.id = b.product_id;

-- One-sided Fisher exact test on [[a, b], [c, d]]: the chance of a or more in the first cell.
create function fn_fisher_one_sided(a integer, b integer, c integer, d integer)
returns double precision language sql immutable as $$
  with m as (select a + b as row1, a + c as col1, a + b + c + d as n),
  lf as (
    select 0 as k, 0::double precision as v
    union all
    select g, sum(ln(g::double precision)) over (order by g) from generate_series(1, a + b + c + d) g)
  select least(1, coalesce(sum(exp(
           col1f.v - x_f.v - col1x.v + col2f.v - rx.v - rest.v - nf.v + row1f.v + nrow.v)), 0))
    from m
   cross join lateral generate_series(a, least(m.row1, m.col1)) x
    join lf col1f on col1f.k = m.col1
    join lf x_f on x_f.k = x
    join lf col1x on col1x.k = m.col1 - x
    join lf col2f on col2f.k = m.n - m.col1
    join lf rx on rx.k = m.row1 - x
    join lf rest on rest.k = m.n - m.col1 - m.row1 + x
    join lf nf on nf.k = m.n
    join lf row1f on row1f.k = m.row1
    join lf nrow on nrow.k = m.n - m.row1
   where m.row1 - x <= m.n - m.col1;
$$;

create or replace function fn_seed_demo() returns void language plpgsql as $$
begin
  insert into people (id, name, role)
  select fn_sid('person:' || k), n, r from (values
    ('lab-a', 'Demo Lab Technologist A', 'lab'),
    ('lab-b', 'Demo Lab Technologist B', 'lab'),
    ('pharm-a', 'Demo Pharmacist A', 'pharmacist'),
    ('pharm-b', 'Demo Pharmacist B', 'pharmacist'),
    ('store-a', 'Demo Storage Officer A', 'storage'),
    ('store-b', 'Demo Storage Officer B', 'storage'),
    ('inv-a', 'Demo Investigator A', 'investigator'),
    ('inv-b', 'Demo Investigator B', 'investigator'),
    ('clin-a', 'Demo Clinician A', 'clinician'),
    ('clin-b', 'Demo Clinician B', 'clinician')
  ) as v(k, n, r);

  insert into facilities (id, name, type, state, region, followup_clinician_id)
  select fn_sid('facility:' || k), n, t, s, g, fn_sid('person:' || c) from (values
    ('riverside', 'Demo General Hospital, Riverside', 'hospital', 'Demo State North', 'Demo Region 1', 'clin-a'),
    ('hillcrest', 'Demo Teaching Hospital, Hillcrest', 'hospital', 'Demo State North', 'Demo Region 1', 'clin-a'),
    ('lakeside', 'Demo District Hospital, Lakeside', 'hospital', 'Demo State North', 'Demo Region 1', 'clin-a'),
    ('palmgrove', 'Demo Community Hospital, Palmgrove', 'hospital', 'Demo State South', 'Demo Region 2', 'clin-a'),
    ('eastgate', 'Demo Central Hospital, Eastgate', 'hospital', 'Demo State South', 'Demo Region 2', 'clin-a')
  ) as v(k, n, t, s, g, c);

  insert into facilities (id, name, type, state, region, followup_clinician_id)
  values (fn_sid('facility:millbrook'), 'Demo Health Clinic, Millbrook', 'clinic', 'Demo State South',
          'Demo Region 2', fn_sid('person:clin-a'));

  insert into ref_organisms (id, name, aliases) values
    (fn_sid('org:ecoli'), 'Escherichia coli', array['E. coli', 'E coli']),
    (fn_sid('org:kpneu'), 'Klebsiella pneumoniae', array['K. pneumoniae', 'Klebsiella']),
    (fn_sid('org:saur'), 'Staphylococcus aureus', array['S. aureus', 'Staph aureus']);

  insert into ref_antibiotics (id, name, aliases) values
    (fn_sid('abx:amc'), 'Amoxicillin-clavulanate', array['Amox-clav', 'AMC', 'Co-amoxiclav', 'Amoxiclav']),
    (fn_sid('abx:cip'), 'Ciprofloxacin', array['Cipro', 'CIP']);

  -- All brands are fictional.
  insert into products (id, name, aliases, form, strength, manufacturer, is_antibiotic, antibiotic_id,
                        min_c, max_c, freeze_sensitive, heat_budget_hours, registration_regex) values
    (fn_sid('product:amox'), 'Amoxiclav-D 625', array['Amoxiclav-D', 'Amoxiclav D 625'], 'tablet', '625 mg',
     'Demo Pharma Ltd (fictional)', true, fn_sid('abx:amc'), 8, 30, false, null, '^DEMO-REG-[0-9]{4}$'),
    (fn_sid('product:cipro'), 'Ciprofen-D 500', array['Ciprofen-D', 'Ciprofen D 500'], 'tablet', '500 mg',
     'Demo Labs (fictional)', true, fn_sid('abx:cip'), 8, 30, false, null, '^DEMO-REG-[0-9]{4}$'),
    (fn_sid('product:artemax'), 'Artemax-D', array['Artemax D'], 'tablet', '80/480 mg',
     'Demo Pharma Ltd (fictional)', false, null, 8, 30, false, null, '^DEMO-REG-[0-9]{4}$'),
    (fn_sid('product:hepb'), 'HepB-D vaccine', array['HepB-D'], 'injection', '10 mcg/0.5 ml',
     'Demo Biologics (fictional)', false, null, 2, 8, true, 72, '^DEMO-REG-[0-9]{4}$');

  insert into batches (id, product_id, batch_number, mfg_date, expiry_date, registration_number)
  select fn_sid('batch:' || n), fn_sid('product:' || p), n, m::date, e::date, r from (values
    ('amox', 'DEMO-A123', '2026-03-01', '2028-02-28', 'DEMO-REG-1001'),
    ('amox', 'DEMO-A124', '2026-04-01', '2028-03-31', 'DEMO-REG-1001'),
    ('amox', 'DEMO-A125', '2026-05-01', '2028-04-30', 'DEMO-REG-1001'),
    ('cipro', 'DEMO-C201', '2026-03-01', '2028-02-28', 'DEMO-REG-2001'),
    ('cipro', 'DEMO-C202', '2026-04-01', '2028-03-31', 'DEMO-REG-2001'),
    ('cipro', 'DEMO-C203', '2026-05-01', '2028-04-30', 'DEMO-REG-2001'),
    ('cipro', 'DEMO-C204', '2026-06-01', '2028-05-31', 'DEMO-REG-2001'),
    ('artemax', 'DEMO-M301', '2026-02-01', '2028-01-31', 'DEMO-REG-3001'),
    ('hepb', 'DEMO-V501', '2026-06-01', '2028-05-31', 'DEMO-REG-5001')
  ) as v(p, n, m, e, r);

  insert into regulator_alerts (id, product_name, batch_number, finding, publish_date, source_url)
  values (fn_sid('alert:a123'), 'Amoxiclav-D 625', 'DEMO-A123',
          'Synthetic demo alert: assay result below specification.', '2026-12-01', 'synthetic://demo-alert');

  -- Dispensing, weeks of 26 Oct to 30 Nov.
  insert into dispensing_weeks (facility_id, batch_id, iso_week, units)
  select fn_sid('facility:' || f), fn_sid('batch:' || b), date '2026-10-26' + w * 7, u
    from (values ('riverside'), ('hillcrest'), ('lakeside'), ('palmgrove'), ('eastgate')) h(f)
    cross join (values ('DEMO-A123', 120), ('DEMO-A124', 40), ('DEMO-A125', 30)) x(b, u)
    cross join generate_series(0, 5) w;

  insert into dispensing_weeks (facility_id, batch_id, iso_week, units)
  select fn_sid('facility:' || f), fn_sid('batch:' || b), date '2026-10-26' + w * 7, 50
    from (values ('riverside'), ('hillcrest'), ('lakeside')) h(f)
    cross join (values ('DEMO-C201'), ('DEMO-C202'), ('DEMO-C203'), ('DEMO-C204')) x(b)
    cross join generate_series(0, 5) w;

  insert into dispensing_weeks (facility_id, batch_id, iso_week, units)
  select fn_sid('facility:millbrook'), fn_sid('batch:DEMO-V501'), date '2026-10-26' + w * 7, 25
    from generate_series(0, 5) w;

  -- Failure reports, each with its own evidence row.
  create temporary table seed_reports (k text, f text, p text, b text, week date) on commit drop;
  insert into seed_reports values
    ('a1', 'riverside', 'amox', 'DEMO-A123', '2026-11-09'),
    ('a2', 'riverside', 'amox', 'DEMO-A123', '2026-11-16'),
    ('a3', 'hillcrest', 'amox', 'DEMO-A123', '2026-11-16'),
    ('a4', 'hillcrest', 'amox', 'DEMO-A123', '2026-11-23'),
    ('a5', 'lakeside', 'amox', 'DEMO-A123', '2026-11-23'),
    ('a6', 'lakeside', 'amox', 'DEMO-A123', '2026-11-30'),
    ('a7', 'palmgrove', 'amox', 'DEMO-A123', '2026-11-30'),
    ('a8', 'eastgate', 'amox', 'DEMO-A123', '2026-12-07'),
    ('a9', 'palmgrove', 'amox', 'DEMO-A124', '2026-11-23'),
    ('a10', 'eastgate', 'amox', 'DEMO-A125', '2026-11-30');
  insert into seed_reports
  select 'b' || g, (array['riverside', 'hillcrest', 'lakeside'])[1 + (g - 1) % 3], 'cipro',
         'DEMO-C20' || (1 + (g - 1) % 4), date '2026-11-09' + ((g - 1) % 5) * 7
    from generate_series(1, 12) g;

  insert into evidence (id, kind, facility_id, confirmed_fields, confirmed_by, confirmed_at)
  select fn_sid('evidence:report:' || k), 'report', fn_sid('facility:' || f),
         jsonb_build_object('type', 'treatment_failure', 'batch_number', b, 'week', week, 'source', 'Synthetic seed'),
         fn_sid('person:pharm-a'), week + interval '2 days'
    from seed_reports;

  insert into reports (id, facility_id, product_id, batch_id, type, reporter_id, week, status, evidence_id)
  select fn_sid('report:' || k), fn_sid('facility:' || f), fn_sid('product:' || p), fn_sid('batch:' || b),
         'treatment_failure', fn_sid('person:pharm-a'), week, 'confirmed', fn_sid('evidence:report:' || k)
    from seed_reports;

  -- Lab evidence: one confirmed record per hospital.
  insert into evidence (id, kind, facility_id, confirmed_fields, confirmed_by, confirmed_at)
  select fn_sid('evidence:lab:' || f), 'lab_book_photo', fn_sid('facility:' || f),
         jsonb_build_object('source', 'Synthetic seed'), fn_sid('person:lab-a'), timestamptz '2026-12-11 12:00+00'
    from (values ('riverside'), ('hillcrest'), ('lakeside'), ('palmgrove'), ('eastgate')) h(f);

  -- Amox-clav: 15% non-susceptible in both baseline (80) and window (40).
  insert into lab_results (facility_id, iso_week, organism_id, antibiotic_id, result, evidence_id)
  select fn_sid('facility:' || f.name), w.first_week + (g % w.weeks) * 7,
         fn_sid('org:' || (array['ecoli', 'kpneu', 'saur'])[1 + g % 3]), fn_sid('abx:amc'),
         case when g % 20 in (3, 9) then 'R' when g % 20 = 16 then 'I' else 'S' end,
         fn_sid('evidence:lab:' || f.name)
    from (values (date '2026-11-02', 6, 40), (date '2026-08-10', 12, 80)) w(first_week, weeks, n)
    cross join lateral generate_series(1, w.n) g
    cross join lateral (select (array['riverside', 'hillcrest', 'lakeside', 'palmgrove', 'eastgate'])[1 + g % 5] as name) f;

  -- Ciprofloxacin: baseline 9 of 60 non-susceptible, window 18 of 36.
  insert into lab_results (facility_id, iso_week, organism_id, antibiotic_id, result, evidence_id)
  select fn_sid('facility:' || f.name), date '2026-08-10' + (g % 12) * 7,
         fn_sid('org:' || (array['ecoli', 'kpneu', 'saur'])[1 + g % 3]), fn_sid('abx:cip'),
         case when g % 20 in (3, 9, 16) then 'R' else 'S' end, fn_sid('evidence:lab:' || f.name)
    from generate_series(1, 60) g
    cross join lateral (select (array['riverside', 'hillcrest', 'lakeside'])[1 + g % 3] as name) f;

  insert into lab_results (facility_id, iso_week, organism_id, antibiotic_id, result, evidence_id)
  select fn_sid('facility:' || f.name), date '2026-11-02' + (g % 6) * 7,
         fn_sid('org:' || (array['ecoli', 'kpneu', 'saur'])[1 + g % 3]), fn_sid('abx:cip'),
         case when g % 2 = 0 then 'R' else 'S' end, fn_sid('evidence:lab:' || f.name)
    from generate_series(1, 36) g
    cross join lateral (select (array['riverside', 'hillcrest', 'lakeside'])[1 + g % 3] as name) f;

  -- Hourly logger data, 31 Aug to 13 Dec.
  insert into evidence (id, kind, facility_id, confirmed_fields, confirmed_by, confirmed_at)
  select fn_sid('evidence:logger:' || f), 'logger_csv', fn_sid('facility:' || f),
         jsonb_build_object('source', 'Synthetic seed'), fn_sid('person:store-a'), timestamptz '2026-12-13 12:00+00'
    from (values ('riverside'), ('hillcrest'), ('lakeside'), ('palmgrove'), ('eastgate'), ('millbrook')) h(f);

  insert into storage_readings (facility_id, ts, temp_c, evidence_id)
  select fn_sid('facility:' || h.f), t,
         case
           -- The clinic fridge freezes for 6 hours.
           when h.f = 'millbrook' and t >= timestamptz '2026-11-18 01:00+00' and t < timestamptz '2026-11-18 07:00+00' then -1
           else round((h.base + h.swing * sin(extract(hour from t at time zone 'UTC') * pi() / 12))::numeric, 1)
         end,
         fn_sid('evidence:logger:' || h.f)
    from (values ('riverside', 24, 2), ('hillcrest', 24, 2), ('lakeside', 25, 2), ('palmgrove', 25, 2),
                 ('eastgate', 24, 2), ('millbrook', 5, 1)) h(f, base, swing)
    cross join generate_series(timestamptz '2026-08-31 00:00+00', timestamptz '2026-12-13 23:00+00', interval '1 hour') t;

  -- Three cases.
  insert into cases (id, product_id, window_start, window_end, status, owner_id, created_at) values
    (fn_sid('case:a'), fn_sid('product:amox'), '2026-11-02', '2026-12-13', 'open', fn_sid('person:inv-a'), '2026-12-02 09:00+00'),
    (fn_sid('case:b'), fn_sid('product:cipro'), '2026-11-02', '2026-12-13', 'open', fn_sid('person:inv-a'), '2026-12-07 09:00+00'),
    (fn_sid('case:c'), fn_sid('product:hepb'), '2026-11-02', '2026-12-13', 'action', fn_sid('person:inv-b'), '2026-12-09 09:00+00');

  insert into case_reports (case_id, report_id)
  select fn_sid('case:' || left(k, 1)), fn_sid('report:' || k) from seed_reports;

  insert into case_facilities (case_id, facility_id)
  select distinct fn_sid('case:' || left(k, 1)), fn_sid('facility:' || f) from seed_reports;
  insert into case_facilities (case_id, facility_id) values (fn_sid('case:c'), fn_sid('facility:millbrook'));

  perform fn_audit('system', 'demo_seeded', 'demo', null, null, null);
  drop table seed_reports;
end $$;

create or replace function fn_seed_extra() returns void language plpgsql as $$
begin
  update batches set manufacturer = case batch_number
    when 'DEMO-C201' then 'Demo Labs (fictional)'
    when 'DEMO-C202' then 'Demo Remedies (fictional)'
    when 'DEMO-C203' then 'Demo Generics (fictional)'
    when 'DEMO-C204' then 'Demo Healthworks (fictional)'
    else (select p.manufacturer from products p where p.id = batches.product_id)
  end;

  update reports r set organism_id = fn_sid('org:' || v.o)
    from (values ('a1','ecoli'), ('a2','kpneu'), ('a3','saur'), ('a4','ecoli'), ('a5','kpneu'),
                 ('a6','saur'), ('a7','ecoli'), ('a8','kpneu')) as v(k, o)
   where r.id = fn_sid('report:' || v.k);

  -- Who was given what: DEMO-A123 (P-0001 to P-0012), the ciprofloxacin batches and the vaccine.
  insert into dispensing_records (patient_code, facility_id, batch_id, dispensed_on)
  select 'P-' || lpad(g::text, 4, '0'),
         fn_sid('facility:' || (array['riverside', 'hillcrest', 'lakeside', 'palmgrove', 'eastgate'])[1 + (g - 1) % 5]),
         fn_sid('batch:DEMO-A123'), date '2026-11-09' + (g % 14)
    from generate_series(1, 12) g;

  insert into dispensing_records (patient_code, facility_id, batch_id, dispensed_on)
  select 'P-' || lpad((200 + g)::text, 4, '0'),
         fn_sid('facility:' || (array['riverside', 'hillcrest', 'lakeside'])[1 + g % 3]),
         fn_sid('batch:DEMO-C20' || (1 + g % 4)), date '2026-11-09' + (g % 14)
    from generate_series(1, 12) g;

  insert into dispensing_records (patient_code, facility_id, batch_id, dispensed_on)
  select 'P-' || lpad((300 + g)::text, 4, '0'), fn_sid('facility:millbrook'), fn_sid('batch:DEMO-V501'),
         date '2026-11-20' + g
    from generate_series(1, 3) g;

  insert into lab_requests (patient_code, facility_id, requested_on)
  select d.patient_code, d.facility_id, d.dispensed_on + 7
    from dispensing_records d
   where d.patient_code in ('P-0003', 'P-0007', 'P-0204', 'P-0208', 'P-0212');

  -- The one earlier recall: the clinic has not acknowledged it and it is overdue.
  insert into actions (id, case_id, type, batch_id, owner_id, due_date, note, created_at)
  values (fn_sid('action:recall-c'), fn_sid('case:c'), 'recall', fn_sid('batch:DEMO-V501'),
          fn_sid('person:inv-b'), '2026-12-11', 'Hold remaining vials of DEMO-V501 for assessment.', '2026-12-09 11:00+00');
  update followup_tasks set due_date = date '2026-12-14' + (right(patient_code, 1)::integer % 3)
   where action_id = fn_sid('action:recall-c');

  -- An earlier signed-off shift: three reviews still waiting for Clinician B.
  insert into shifts (id, person_id, started_at, signed_off_at)
  values (fn_sid('shift:clin-a-1'), fn_sid('person:clin-a'), '2026-12-13 07:00+00', '2026-12-13 19:00+00');
  insert into handovers (shift_id, from_id, to_id, item_type, item_id, created_at)
  select fn_sid('shift:clin-a-1'), fn_sid('person:clin-a'), fn_sid('person:clin-b'), 'followup_task', id,
         '2026-12-13 19:00+00'
    from followup_tasks where action_id = fn_sid('action:recall-c');
end $$;

select fn_reset_demo();
