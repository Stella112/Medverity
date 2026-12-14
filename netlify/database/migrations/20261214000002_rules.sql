-- Constraints, triggers, functions and views.

create function fn_block_change() returns trigger language plpgsql as $$
begin
  raise exception '% is add-only: % is not allowed', tg_table_name, tg_op;
end $$;

create trigger audit_log_add_only before update or delete on audit_log
  for each row execute function fn_block_change();
create trigger handovers_no_delete before delete on handovers
  for each row execute function fn_block_change();
create trigger evidence_no_delete before delete on evidence
  for each row execute function fn_block_change();

-- Evidence may be updated once, to record the human confirmation.
create function fn_evidence_update() returns trigger language plpgsql as $$
begin
  if old.confirmed_at is not null then
    raise exception 'evidence is add-only: this row is already confirmed';
  end if;
  if (to_jsonb(new) - 'confirmed_fields' - 'confirmed_by' - 'confirmed_at' - 'facility_id')
     is distinct from
     (to_jsonb(old) - 'confirmed_fields' - 'confirmed_by' - 'confirmed_at' - 'facility_id') then
    raise exception 'evidence is add-only: only the confirmation can be set';
  end if;
  if new.confirmed_at is null or new.confirmed_by is null or new.confirmed_fields is null then
    raise exception 'a confirmation needs fields, a person and a time';
  end if;
  return new;
end $$;
create trigger evidence_confirm_only before update on evidence
  for each row execute function fn_evidence_update();

create function fn_audit(p_actor text, p_action text, p_entity text, p_id uuid, p_before jsonb, p_after jsonb)
returns void language sql as $$
  insert into audit_log (actor, action, entity, entity_id, before, after)
  values (p_actor, p_action, p_entity, p_id, p_before, p_after);
$$;

-- Case status may only change through fn_set_case_status.
create function fn_case_status_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'closed' then
      raise exception 'a case cannot be created closed';
    end if;
  elsif new.status is distinct from old.status
        and coalesce(current_setting('medverity.status_ok', true), '') <> '1' then
    raise exception 'case status changes only through fn_set_case_status';
  end if;
  return new;
end $$;
create trigger cases_status_guard before insert or update on cases
  for each row execute function fn_case_status_guard();

-- Everything that still stops a case from closing.
create function fn_case_blockers(p_case uuid)
returns table (kind text, detail text) language sql stable as $$
  select 'action', initcap(a.type) || ' action is not marked done (owner ' || p.name
         || ', due ' || to_char(a.due_date, 'DD Mon YYYY') || ')'
    from actions a join people p on p.id = a.owner_id
   where a.case_id = p_case and a.status <> 'done'
  union all
  select 'recall_ack', f.name || ' has not acknowledged the recall of batch ' || b.batch_number
    from actions a
    join batches b on b.id = a.batch_id
    join case_facilities cf on cf.case_id = a.case_id
    join facilities f on f.id = cf.facility_id
   where a.case_id = p_case and a.type = 'recall'
     and not exists (select 1 from recall_acks r where r.action_id = a.id and r.facility_id = cf.facility_id)
  union all
  select 'followup', 'Follow-up for ' || t.patient_code || ' is still open (due '
         || to_char(t.due_date, 'DD Mon YYYY') || ')'
    from followup_tasks t
   where t.case_id = p_case and t.status <> 'done'
  union all
  select 'handover', 'A handover to ' || p.name || ' is still waiting to be accepted'
    from handovers h join people p on p.id = h.to_id
   where h.status = 'pending'
     and ((h.item_type = 'case' and h.item_id = p_case)
       or (h.item_type = 'action' and h.item_id in (select id from actions where case_id = p_case))
       or (h.item_type = 'followup_task' and h.item_id in (select id from followup_tasks where case_id = p_case)));
$$;

create function fn_set_case_status(p_case uuid, p_status text, p_actor text)
returns void language plpgsql as $$
declare
  v_old text;
  v_blockers text;
begin
  select status into v_old from cases where id = p_case for update;
  if v_old is null then
    raise exception 'case not found';
  end if;
  if p_status = 'closed' then
    select string_agg(detail, '; ') into v_blockers from fn_case_blockers(p_case);
    if v_blockers is not null then
      raise exception 'case cannot close: %', v_blockers;
    end if;
  end if;
  perform set_config('medverity.status_ok', '1', true);
  update cases set status = p_status where id = p_case;
  perform set_config('medverity.status_ok', '', true);
  perform fn_audit(p_actor, 'case_status', 'cases', p_case,
                   jsonb_build_object('status', v_old), jsonb_build_object('status', p_status));
end $$;

-- A recall is only done once every case facility has acknowledged it.
create function fn_action_done_guard() returns trigger language plpgsql as $$
begin
  if new.status = 'done' and old.status <> 'done' and new.type = 'recall' and exists (
    select 1 from case_facilities cf
     where cf.case_id = new.case_id
       and not exists (select 1 from recall_acks r where r.action_id = new.id and r.facility_id = cf.facility_id)
  ) then
    raise exception 'recall cannot be marked done: not every facility has acknowledged it';
  end if;
  return new;
end $$;
create trigger actions_done_guard before update on actions
  for each row execute function fn_action_done_guard();

create function fn_generate_followups(p_action uuid)
returns integer language plpgsql as $$
declare
  v_count integer;
begin
  insert into followup_tasks (case_id, action_id, facility_id, patient_code, type, owner_id, due_date)
  select distinct a.case_id, a.id, e.facility_id, e.patient_code, 'clinical_review',
         f.followup_clinician_id, current_date + 3
    from actions a
    join patient_exposures e on e.batch_id = a.batch_id
    join facilities f on f.id = e.facility_id
   where a.id = p_action and a.type = 'recall' and f.followup_clinician_id is not null
  on conflict (action_id, facility_id, patient_code) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create function fn_recall_followups() returns trigger language plpgsql as $$
begin
  if new.type = 'recall' then
    perform fn_generate_followups(new.id);
  end if;
  return new;
end $$;
create trigger actions_recall_followups after insert on actions
  for each row execute function fn_recall_followups();

create function fn_sign_off_shift(p_shift uuid, p_to uuid)
returns integer language plpgsql as $$
declare
  v_from uuid;
  v_signed timestamptz;
  v_count integer;
begin
  select person_id, signed_off_at into v_from, v_signed from shifts where id = p_shift for update;
  if v_from is null then
    raise exception 'shift not found';
  end if;
  if v_signed is not null then
    raise exception 'shift is already signed off';
  end if;
  if v_from = p_to then
    raise exception 'you cannot hand over to yourself';
  end if;

  insert into handovers (shift_id, from_id, to_id, item_type, item_id)
  select p_shift, v_from, p_to, i.item_type, i.item_id
    from (
      select 'case' as item_type, id as item_id from cases where owner_id = v_from and status <> 'closed'
      union all
      select 'action', id from actions where owner_id = v_from and status <> 'done'
      union all
      select 'followup_task', id from followup_tasks where owner_id = v_from and status <> 'done'
    ) i
   where not exists (select 1 from handovers h
                      where h.status = 'pending' and h.item_type = i.item_type and h.item_id = i.item_id);
  get diagnostics v_count = row_count;

  update shifts set signed_off_at = now() where id = p_shift;
  perform fn_audit(v_from::text, 'shift_sign_off', 'shifts', p_shift, null,
                   jsonb_build_object('to', p_to, 'items', v_count));
  return v_count;
end $$;

-- Accept (new owner = the person handed to) or reassign (anyone else).
create function fn_resolve_handover(p_handover uuid, p_new_owner uuid, p_actor text)
returns text language plpgsql as $$
declare
  h handovers%rowtype;
  v_status text;
begin
  select * into h from handovers where id = p_handover for update;
  if h.id is null then
    raise exception 'handover not found';
  end if;
  if h.status <> 'pending' then
    raise exception 'handover is already %', h.status;
  end if;
  v_status := case when p_new_owner = h.to_id then 'accepted' else 'reassigned' end;

  if h.item_type = 'case' then
    update cases set owner_id = p_new_owner where id = h.item_id;
  elsif h.item_type = 'action' then
    update actions set owner_id = p_new_owner where id = h.item_id;
  else
    update followup_tasks set owner_id = p_new_owner where id = h.item_id;
  end if;

  update handovers set status = v_status, resolved_at = now() where id = p_handover;
  perform fn_audit(p_actor, 'handover_' || v_status, 'handovers', p_handover,
                   jsonb_build_object('owner', h.from_id), jsonb_build_object('owner', p_new_owner));
  return v_status;
end $$;

create function fn_setting_num(p_key text) returns numeric language sql stable as $$
  select (value #>> '{}')::numeric from settings where key = p_key;
$$;

-- Case opening rule. Returns the case the product's reports belong to, or null.
create function fn_open_cases(p_product uuid)
returns uuid language plpgsql as $$
declare
  v_end date := (date_trunc('week', current_date) + interval '6 days')::date;
  v_start date;
  v_total integer;
  v_facilities integer;
  v_max_one integer;
  v_excursion boolean;
  v_case uuid;
  v_owner uuid;
begin
  v_start := v_end - (fn_setting_num('window_weeks')::integer * 7) + 1;

  select coalesce(sum(n), 0), count(*), coalesce(max(n), 0)
    into v_total, v_facilities, v_max_one
    from (select facility_id, count(*)::integer as n from reports
           where product_id = p_product and status = 'confirmed' and type = 'treatment_failure'
             and week between v_start and v_end
           group by facility_id) x;

  -- Freeze-sensitive products also open a case on a freezing excursion where they are dispensed.
  select exists (
    select 1 from products p
    join batches b on b.product_id = p.id
    join dispensing_weeks d on d.batch_id = b.id
    join storage_readings s on s.facility_id = d.facility_id
   where p.id = p_product and p.freeze_sensitive and s.temp_c <= 0
     and s.ts >= v_start and s.ts < v_end + 1
  ) into v_excursion;

  select id into v_case from cases
   where product_id = p_product and status <> 'closed'
     and window_start <= v_end and window_end >= v_start
   order by created_at limit 1;

  if v_case is null then
    if not (v_excursion
            or (v_total >= fn_setting_num('case_multi_count') and v_facilities >= fn_setting_num('case_multi_facilities'))
            or v_max_one >= fn_setting_num('case_single_count')) then
      return null;
    end if;
    select id into v_owner from people where role = 'investigator' order by name limit 1;
    insert into cases (product_id, window_start, window_end, owner_id)
    values (p_product, v_start, v_end, v_owner) returning id into v_case;
    perform fn_audit('system', 'case_opened', 'cases', v_case, null,
                     jsonb_build_object('reports', v_total, 'facilities', v_facilities, 'excursion', v_excursion));
  else
    update cases set window_end = greatest(window_end, v_end) where id = v_case;
  end if;

  insert into case_reports (case_id, report_id)
  select v_case, id from reports
   where product_id = p_product and status = 'confirmed' and week between v_start and v_end
  on conflict (case_id, report_id) do nothing;

  insert into case_facilities (case_id, facility_id)
  select v_case, r.facility_id from case_reports cr join reports r on r.id = cr.report_id
   where cr.case_id = v_case
  union
  select v_case, d.facility_id from dispensing_weeks d
    join batches b on b.id = d.batch_id
    join products p on p.id = b.product_id
    join storage_readings s on s.facility_id = d.facility_id
   where p.id = p_product and p.freeze_sensitive and s.temp_c <= 0
     and s.ts >= v_start and s.ts < v_end + 1
  on conflict (case_id, facility_id) do nothing;

  return v_case;
end $$;

-- Each reading covers until the next one, at most 2 hours.
create view v_reading_hours as
select facility_id, ts, temp_c, evidence_id,
       extract(epoch from least(
         coalesce(lead(ts) over (partition by facility_id order by ts) - ts, interval '1 hour'),
         interval '2 hours')) / 3600.0 as hours
  from storage_readings;

create view v_excursions as
select p.id as product_id, r.facility_id, r.ts, r.temp_c, r.hours, r.evidence_id,
       r.temp_c > p.max_c as above_max,
       r.temp_c < p.min_c as below_min
  from v_reading_hours r
  join products p on r.temp_c > p.max_c or r.temp_c < p.min_c;

create view v_batch_checks as
select b.id as batch_id,
       b.pack_inconsistent as expiry_not_after_mfg,
       b.registration_number is not null and b.registration_number !~ p.registration_regex as registration_bad,
       b.pack_inconsistent
         or (b.registration_number is not null and b.registration_number !~ p.registration_regex) as inconsistent
  from batches b join products p on p.id = b.product_id;

create view v_batch_alerts as
select b.id as batch_id, a.id as alert_id, a.finding, a.publish_date, a.source_url, a.is_synthetic
  from batches b
  join products p on p.id = b.product_id
  join regulator_alerts a
    on lower(regexp_replace(trim(a.product_name), '\s+', ' ', 'g')) = lower(regexp_replace(trim(p.name), '\s+', ' ', 'g'))
   and upper(trim(a.batch_number)) = upper(trim(b.batch_number));
