/** Readable names for the three kinds of handed-over item. */
export const ITEM = `
  select 'case' as item_type, c.id as item_id, 'Case: ' || p.name as label, c.is_synthetic
    from cases c join products p on p.id = c.product_id
  union all
  select 'action', a.id, initcap(a.type) || ' for ' || p.name || ', due ' || to_char(a.due_date, 'DD Mon YYYY'), a.is_synthetic
    from actions a join cases c on c.id = a.case_id join products p on p.id = c.product_id
  union all
  select 'followup_task', t.id, case t.type when 'repeat_lab' then 'Chase lab result for ' else 'Review ' end
         || t.patient_code || ' at ' || f.name || ', due ' || to_char(t.due_date, 'DD Mon YYYY'), t.is_synthetic
    from followup_tasks t join facilities f on f.id = t.facility_id`;
