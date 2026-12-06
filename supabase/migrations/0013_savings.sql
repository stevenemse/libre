-- Épargne mise de côté : un vrai registre de versements et de reprises, pour
-- que le montant affiché corresponde à de l'argent réellement affecté.
-- `set_aside` alimente le pot, `withdraw` le reprend quand les dépenses du mois
-- dépassent les revenus.
do $$
begin
  create type public.savings_kind as enum ('set_aside', 'withdraw');
exception
  when duplicate_object then null;
end $$;

create table if not exists public.savings_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind public.savings_kind not null,
  amount numeric(14,2) not null check (amount > 0),
  occurred_on date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists savings_movements_user_idx
  on public.savings_movements (user_id, occurred_on desc);

alter table public.savings_movements enable row level security;

drop policy if exists own_rows on public.savings_movements;
create policy own_rows on public.savings_movements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
