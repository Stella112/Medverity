-- Generated from data/regulator_alerts.json by scripts/load-alerts.mjs.
insert into regulator_alerts (product_name, batch_number, finding, publish_date, source_url, is_synthetic)
select product_name, batch_number, finding, publish_date::date, source_url, is_synthetic from (values
  ('Annmox', '360M', 'NAFDAC Public Alert No. 35/2025: "The products failed laboratory analysis due to low Active Pharmaceutical Ingredient (API) content."', '2025-10-22', 'https://nafdac.gov.ng/public-alert-no-35-2025-substandard-batches-of-annmox-amoxicillin-suspensions-125mg-5ml-and-jawamox-amoxicillin-suspension-125mg-5ml-manufactured-by-jawa-international-ltd-due-to-low-ac/', false),
  ('Jawamox', '4290M', 'NAFDAC Public Alert No. 35/2025: "The products failed laboratory analysis due to low Active Pharmaceutical Ingredient (API) content."', '2025-10-22', 'https://nafdac.gov.ng/public-alert-no-35-2025-substandard-batches-of-annmox-amoxicillin-suspensions-125mg-5ml-and-jawamox-amoxicillin-suspension-125mg-5ml-manufactured-by-jawa-international-ltd-due-to-low-ac/', false),
  ('Jawamox', '4231M', 'NAFDAC Public Alert No. 35/2025: "The products failed laboratory analysis due to low Active Pharmaceutical Ingredient (API) content."', '2025-10-22', 'https://nafdac.gov.ng/public-alert-no-35-2025-substandard-batches-of-annmox-amoxicillin-suspensions-125mg-5ml-and-jawamox-amoxicillin-suspension-125mg-5ml-manufactured-by-jawa-international-ltd-due-to-low-ac/', false)
) as v(product_name, batch_number, finding, publish_date, source_url, is_synthetic)
where not exists (
  select 1 from regulator_alerts a where a.batch_number = v.batch_number and a.source_url = v.source_url);
