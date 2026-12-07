-- Enveloppe de lissage : un mouvement d'épargne fléché, en plus du fonds
-- d'urgence et des objectifs.
alter table public.savings_movements
  drop constraint if exists savings_movements_target_kind_check;
alter table public.savings_movements
  add constraint savings_movements_target_kind_check
  check (target_kind in ('emergency', 'goal', 'smoothing'));

-- Clôture mensuelle : le résumé d'un mois une fois terminé. Il est figé :
-- on n'y revient pas, même si une transaction oubliée est saisie plus tard.
create table if not exists public.month_closures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  income numeric(14,2) not null default 0,
  spent numeric(14,2) not null default 0,
  debt_payments numeric(14,2) not null default 0,
  savings numeric(14,2) not null default 0,
  savings_rate numeric(6,4) not null default 0,
  confirmed_savings numeric(14,2) not null default 0,
  closed_at timestamptz not null default now(),
  unique (user_id, month_key)
);

alter table public.month_closures enable row level security;

drop policy if exists month_closures_select on public.month_closures;
create policy month_closures_select on public.month_closures
  for select using (auth.uid() = user_id);

drop policy if exists month_closures_insert on public.month_closures;
create policy month_closures_insert on public.month_closures
  for insert with check (auth.uid() = user_id);

grant select, insert on public.month_closures to authenticated;

-- Clôture idempotente : appelée deux fois, elle renvoie le même résumé figé.
create or replace function public.close_month(p_month text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_start date;
  v_end date;
  v_income numeric(14,2) := 0;
  v_spent numeric(14,2) := 0;
  v_debt numeric(14,2) := 0;
  v_savings numeric(14,2) := 0;
  v_rate numeric(6,4) := 0;
  v_stock numeric(14,2) := 0;
  v_recent numeric(14,2) := 0;
  v_row public.month_closures;
begin
  if v_user is null then
    raise exception 'Session requise';
  end if;
  if p_month is null or p_month !~ '^\d{4}-\d{2}$' then
    raise exception 'Mois invalide';
  end if;

  v_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_end := (v_start + interval '1 month')::date;
  if v_start >= date_trunc('month', current_date)::date then
    raise exception 'Ce mois n''est pas terminé';
  end if;

  select coalesce(sum(amount), 0) into v_income
    from public.transactions
   where user_id = v_user and type = 'income'
     and occurred_on >= v_start and occurred_on < v_end;

  select coalesce(sum(amount), 0) into v_debt
    from public.transactions
   where user_id = v_user and type = 'expense' and debt_id is not null
     and occurred_on >= v_start and occurred_on < v_end;

  -- Les versements sur objectifs ne sont pas une dépense : c'est de l'argent
  -- mis de côté, donc de l'épargne. Les remboursements sont comptés à part.
  select coalesce(sum(amount), 0) into v_spent
    from public.transactions
   where user_id = v_user and type = 'expense'
     and debt_id is null and goal_id is null
     and occurred_on >= v_start and occurred_on < v_end;

  v_savings := greatest(v_income - v_spent - v_debt, 0);
  v_rate := case when v_income > 0 then round(v_savings / v_income, 4) else 0 end;

  -- Épargne confirmée au moment de la clôture : le stock vivant moins ce qui
  -- vient d'être mis de côté dans les 30 derniers jours.
  select coalesce((select amount_saved from public.emergency_fund where user_id = v_user), 0)
       + coalesce((select sum(current_amount) from public.goals
                    where user_id = v_user and archived = false), 0)
       + coalesce((select sum(case when kind = 'withdraw' then -amount else amount end)
                     from public.savings_movements where user_id = v_user), 0)
    into v_stock;

  select coalesce(sum(amount), 0) into v_recent
    from public.savings_movements
   where user_id = v_user and kind = 'set_aside'
     and occurred_on > current_date - interval '30 days';

  insert into public.month_closures
    (user_id, month_key, income, spent, debt_payments, savings, savings_rate, confirmed_savings)
  values
    (v_user, p_month, v_income, v_spent, v_debt, v_savings, v_rate,
     greatest(v_stock - v_recent, 0))
  on conflict (user_id, month_key) do nothing;

  select * into v_row from public.month_closures
   where user_id = v_user and month_key = p_month;

  return to_jsonb(v_row);
end;
$$;

grant execute on function public.close_month(text) to authenticated;
