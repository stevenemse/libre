-- Remboursement de dette atomique : le solde et la transaction liée sont
-- écrits dans la même transaction, pour ne jamais baisser un solde sans trace
-- dans l'historique (ni compter une dépense sans réduire la dette).
-- Le montant est borné au solde restant et la mensualité disparaît une fois la
-- dette soldée. `security invoker` : la RLS de l'appelant s'applique.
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
     set balance = debt.balance - applied,
         monthly_payment = case
           when debt.balance - applied <= 0 then 0
           else monthly_payment
         end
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
