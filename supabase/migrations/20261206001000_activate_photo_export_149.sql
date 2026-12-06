-- Activate the standalone one-time photo export only after its API and webhook are live.
do $$
declare
  v_rows integer;
begin
  update public.dv_products
     set active = true,
         updated_at = now()
   where product_key = 'photo_export_149'
     and tier = 'photo_pass'
     and price_stars = 149;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'Expected exactly one photo_export_149 catalog row at 149 Stars; updated % rows', v_rows;
  end if;
end;
$$;
