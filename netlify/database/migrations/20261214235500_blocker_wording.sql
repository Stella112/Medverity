-- A patient can have two open tasks, so say which one each blocker is.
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
  select 'followup', case t.type when 'repeat_lab' then 'Lab result to chase for ' else 'Patient review for ' end || t.patient_code || ' is still open (due '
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
