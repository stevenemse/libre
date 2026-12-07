-- Une dette soldée sort d'elle-même de la liste active : dès que son solde
-- tombe à zéro, elle est archivée. L'historique (remboursements, boss vaincu)
-- reste intact, seule la liste des dettes en cours change.
alter table public.debts
  add column if not exists archived boolean not null default false;

-- Les dettes déjà soldées avant cette migration sont archivées aussi.
update public.debts set archived = true where balance <= 0 and archived = false;

create or replace function public.sync_debt_archive()
returns trigger
language plpgsql
as $$
begin
  if new.balance <= 0 then
    new.archived := true;
    -- Une dette soldée n'a plus de mensualité : sans ça, elle continuerait
    -- d'alourdir la marge du mois.
    new.monthly_payment := 0;
  end if;
  return new;
end;
$$;

drop trigger if exists debts_sync_archive on public.debts;
create trigger debts_sync_archive
  before insert or update of balance on public.debts
  for each row execute function public.sync_debt_archive();
