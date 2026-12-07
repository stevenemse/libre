-- Encaisser une créance : l'argent qui rentre réduit la créance et laisse une
-- transaction de revenu, dans la même transaction SQL.
create or replace function public.collect_receivable(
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
  receivable public.debts;
  applied numeric(14,2);
begin
  if auth.uid() is null then
    raise exception 'Session expirée';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Montant invalide';
  end if;

  select * into receivable
    from public.debts
   where id = p_debt_id
     and user_id = auth.uid()
     and direction = 'owed_to_me'
   for update;

  if not found then
    raise exception 'Créance introuvable';
  end if;

  applied := least(receivable.balance, round(p_amount, 2));
  if applied <= 0 then
    raise exception 'Cette créance est déjà encaissée.';
  end if;

  update public.debts
     set balance = receivable.balance - applied
   where id = receivable.id
  returning * into receivable;

  insert into public.transactions (
    user_id, type, amount, category_id, goal_id, debt_id,
    occurred_on, note, recurrence
  ) values (
    receivable.user_id, 'income', applied, null, null, receivable.id,
    coalesce(p_occurred_on, current_date),
    case
      when receivable.balance <= 0 then 'Créance encaissée : ' || receivable.title
      else 'Encaissement partiel : ' || receivable.title
    end,
    'none'
  );

  return jsonb_build_object(
    'applied', applied,
    'balance', receivable.balance,
    'settled', receivable.balance <= 0
  );
end;
$$;

grant execute on function public.collect_receivable(uuid, numeric, date) to authenticated;

-- Retour d'argent : d'un compartiment (fonds d'urgence ou objectif) vers le pot
-- libre. Le total d'épargne ne bouge pas, seul le placement change.
create or replace function public.move_savings_back(
  p_target_kind text,
  p_target_id uuid,
  p_amount numeric,
  p_occurred_on date default current_date
)
returns void
language plpgsql
security invoker
as $$
declare
  v_user uuid := auth.uid();
  v_name text;
  v_debt_id uuid;
  v_available numeric;
begin
  if v_user is null then
    raise exception 'Session requise';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Montant invalide';
  end if;

  if p_target_kind = 'emergency' then
    select coalesce(amount_saved, 0) into v_available
      from public.emergency_fund where user_id = v_user;
    if coalesce(v_available, 0) < p_amount then
      raise exception 'Fonds d''urgence insuffisant';
    end if;
    update public.emergency_fund
       set amount_saved = amount_saved - p_amount,
           updated_at = now()
     where user_id = v_user;
    v_name := 'le fonds d''urgence';
  elsif p_target_kind = 'goal' then
    select name, debt_id, current_amount into v_name, v_debt_id, v_available
      from public.goals
     where id = p_target_id and user_id = v_user;

    if v_name is null then
      raise exception 'Objectif introuvable';
    end if;
    if coalesce(v_available, 0) < p_amount then
      raise exception 'Cet objectif ne contient pas assez';
    end if;

    update public.goals
       set current_amount = current_amount - p_amount
     where id = p_target_id and user_id = v_user;

    -- Objectif rattaché à une dette : reprendre l'argent remonte le solde dû.
    if v_debt_id is not null then
      update public.debts
         set balance = balance + p_amount
       where id = v_debt_id and user_id = v_user;
    end if;

    v_name := 'l''objectif ' || v_name;
  else
    raise exception 'Source invalide';
  end if;

  insert into public.savings_movements
    (user_id, kind, amount, occurred_on, note)
  values
    (v_user, 'set_aside', p_amount, coalesce(p_occurred_on, current_date),
     'Repris sur ' || v_name || ' vers le pot libre');
end;
$$;

grant execute on function public.move_savings_back(text, uuid, numeric, date) to authenticated;
