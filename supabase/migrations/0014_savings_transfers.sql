-- Transfert tracé entre le pot libre et un compartiment d'épargne
-- (fonds d'urgence ou objectif). Un transfert ne crée pas d'argent : il sort du
-- pot libre et arrive dans le compartiment visé, en une seule transaction.
alter table public.savings_movements
  add column if not exists target_kind text
    check (target_kind in ('emergency', 'goal')),
  add column if not exists target_id uuid;

create or replace function public.move_savings(
  p_target_kind text,
  p_target_id uuid,
  p_amount numeric,
  p_occurred_on date default current_date
) returns void
language plpgsql
security invoker
as $$
declare
  v_user uuid := auth.uid();
  v_pot numeric;
  v_name text;
  v_debt_id uuid;
begin
  if v_user is null then
    raise exception 'Session requise';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Montant invalide';
  end if;
  if p_target_kind not in ('emergency', 'goal') then
    raise exception 'Destination invalide';
  end if;

  select coalesce(sum(case when kind = 'withdraw' then -amount else amount end), 0)
    into v_pot
    from public.savings_movements
   where user_id = v_user;

  if v_pot < p_amount then
    raise exception 'Épargne insuffisante';
  end if;

  if p_target_kind = 'emergency' then
    insert into public.emergency_fund (user_id, amount_saved, updated_at)
    values (v_user, p_amount, now())
    on conflict (user_id) do update
      set amount_saved = public.emergency_fund.amount_saved + excluded.amount_saved,
          updated_at = now();
    v_name := 'le fonds d''urgence';
  else
    select name, debt_id into v_name, v_debt_id
      from public.goals
     where id = p_target_id and user_id = v_user;

    if v_name is null then
      raise exception 'Objectif introuvable';
    end if;

    update public.goals
       set current_amount = current_amount + p_amount
     where id = p_target_id and user_id = v_user;

    -- Un objectif rattaché à une dette est un remboursement mis de côté :
    -- le transfert doit aussi faire baisser le solde de la dette.
    if v_debt_id is not null then
      update public.debts
         set balance = greatest(0, balance - p_amount),
             monthly_payment = case
               when greatest(0, balance - p_amount) = 0 then 0
               else monthly_payment
             end
       where id = v_debt_id and user_id = v_user;
    end if;

    v_name := 'l''objectif ' || v_name;
  end if;

  insert into public.savings_movements
    (user_id, kind, amount, occurred_on, note, target_kind, target_id)
  values
    (v_user, 'withdraw', p_amount, coalesce(p_occurred_on, current_date),
     'Transféré vers ' || v_name, p_target_kind, p_target_id);
end;
$$;
