-- A recall reaches every facility that held the batch, not only the facilities already in the case,
-- and a case cannot be closed before anything at all has been done about it.
create view v_recall_facilities as
select a.id as action_id, cf.facility_id
  from actions a join case_facilities cf on cf.case_id = a.case_id
 where a.type = 'recall'
union
select a.id, d.facility_id from actions a join dispensing_weeks d on d.batch_id = a.batch_id where a.type = 'recall'
union
select a.id, d.facility_id from actions a join dispensing_records d on d.batch_id = a.batch_id where a.type = 'recall';

create or replace function fn_case_blockers(p_case uuid)
returns table (kind text, detail text) language sql stable as $$
  select 'no_action', 'No test, recall or referral has been recorded for this case'
   where not exists (select 1 from actions where case_id = p_case)
  union all
  select 'action', initcap(a.type) || ' action is not marked done (owner ' || p.name
         || ', due ' || to_char(a.due_date, 'DD Mon YYYY') || ')'
    from actions a join people p on p.id = a.owner_id
   where a.case_id = p_case and a.status <> 'done'
  union all
  select 'recall_ack', f.name || ' has not acknowledged the recall of batch ' || b.batch_number
    from actions a
    join batches b on b.id = a.batch_id
    join v_recall_facilities rf on rf.action_id = a.id
    join facilities f on f.id = rf.facility_id
   where a.case_id = p_case and a.type = 'recall'
     and not exists (select 1 from recall_acks r where r.action_id = a.id and r.facility_id = rf.facility_id)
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

create or replace function fn_action_done_guard() returns trigger language plpgsql as $$
begin
  if new.status = 'done' and old.status <> 'done' and new.type = 'recall' and exists (
    select 1 from v_recall_facilities rf
     where rf.action_id = new.id
       and not exists (select 1 from recall_acks r where r.action_id = new.id and r.facility_id = rf.facility_id)
  ) then
    raise exception 'recall cannot be marked done: not every facility has acknowledged it';
  end if;
  return new;
end $$;
