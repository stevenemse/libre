-- L'archivage suit désormais le solde dans les deux sens : une dette remontée
-- au-dessus de zéro (suppression d'un remboursement) redevient active, et une
-- dette soldée s'archive. La mensualité n'est plus effacée : elle est ignorée
-- tant que le solde est à zéro, ce qui rend la réactivation fidèle.
create or replace function public.sync_debt_archive()
returns trigger
language plpgsql
as $$
begin
  new.archived := new.balance <= 0;
  return new;
end;
$$;

-- Les dettes archivées par l'ancienne règle sont réalignées sur leur solde.
update public.debts set archived = (balance <= 0) where archived is distinct from (balance <= 0);

-- Le remboursement ne remet plus la mensualité à zéro : elle reste en base et
-- ne compte plus dans la marge tant que la dette est soldée.
create or replace function public.repay_debt(
  p_debt_id uuid,
  p_amount numeric,
  p_occurred_on date default current_date
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  debt public.debts;
  applied numeric(14,2);
begin
  if auth.uid() is null then
    raise exception 'Session expirée';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Montant invalide';
  end if;

  select * into debt
    from public.debts
   where id = p_debt_id
     and user_id = auth.uid()
   for update;

  if not found then
    raise exception 'Dette introuvable';
  end if;

  applied := least(debt.balance, round(p_amount, 2));
  if applied <= 0 then
    raise exception 'Cette dette est déjà soldée.';
  end if;

  update public.debts
     set balance = debt.balance - applied
   where id = debt.id
  returning * into debt;

  insert into public.transactions (
    user_id, type, amount, category_id, goal_id, debt_id,
    occurred_on, note, recurrence
  ) values (
    debt.user_id, 'expense', applied, null, null, debt.id,
    coalesce(p_occurred_on, current_date),
    case
      when debt.balance <= 0 then 'Dette soldée : ' || debt.title
      else 'Remboursement partiel : ' || debt.title
    end,
    'none'
  );

  return jsonb_build_object(
    'applied', applied,
    'balance', debt.balance,
    'monthly_payment', debt.monthly_payment,
    'settled', debt.balance <= 0
  );
end;
$$;

grant execute on function public.repay_debt(uuid, numeric, date) to authenticated;
