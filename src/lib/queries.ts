import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { flushPendingTransactions, pendingCount, queueTransaction, isOnline } from './offline';
import { findDebtByCounterparty, mergeDebtValues } from './debts';
import { todayISO } from './format';
import type {
  AdminAccount,
  AdminHealth,
  AdminOverview,
  Allocation,
  Asset,
  Category,
  Challenge,
  Debt,
  EmergencyFund,
  Goal,
  MonthClosure,
  SavingsMovement,
  NotificationSettings,
  Profile,
  ProtectionItem,
  Simulation,
  Tip,
  TipProgress,
  Transaction,
  UserChallenge,
  Workspace,
} from './types';

const wsKey = (userId: string | undefined) => ['workspace', userId ?? 'anonymous'];

async function loadWorkspace(userId: string): Promise<Workspace> {
  const twelveMonthsAgo = new Date();
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 13);

  const [
    profile,
    allocation,
    emergency,
    categories,
    transactions,
    protection,
    assets,
    debts,
    savings,
    closures,
    goals,
    simulations,
    tips,
    progress,
    challenges,
    userChallenges,
    notifications,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('allocations').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('emergency_fund').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('categories').select('*').order('name'),
    supabase
      .from('transactions')
      .select('*')
      .gte('occurred_on', twelveMonthsAgo.toISOString().slice(0, 10))
      .order('occurred_on', { ascending: false })
      .limit(3000),
    supabase.from('protection_checklist').select('*').order('item_key'),
    supabase.from('assets').select('*').order('created_at', { ascending: false }),
    supabase.from('debts').select('*').order('created_at', { ascending: false }),
    supabase
      .from('savings_movements')
      .select('*')
      .order('occurred_on', { ascending: false })
      .limit(500),
    supabase.from('month_closures').select('*').order('month_key'),
    supabase
      .from('goals')
      .select('*')
      .eq('archived', false)
      .order('created_at', { ascending: false }),
    supabase.from('simulations').select('*').order('created_at', { ascending: false }),
    supabase.from('tips').select('*').eq('published', true).order('category'),
    supabase.from('tip_progress').select('*').eq('user_id', userId),
    supabase.from('challenges').select('*').order('duration_days'),
    supabase.from('user_challenges').select('*').eq('user_id', userId),
    supabase.from('notification_settings').select('*').eq('user_id', userId).maybeSingle(),
  ]);

  for (const result of [
    profile,
    allocation,
    emergency,
    categories,
    transactions,
    protection,
    assets,
    debts,
    savings,
    closures,
    goals,
    simulations,
    tips,
    progress,
    challenges,
    userChallenges,
    notifications,
  ]) {
    if (result.error) throw new Error(result.error.message);
  }

  let profileRow = profile.data as Profile | null;
  if (!profileRow) {
    const { data, error } = await supabase
      .from('profiles')
      .insert({ id: userId, first_name: '' })
      .select()
      .single();
    if (error) throw new Error(error.message);
    profileRow = data as Profile;
  }

  return {
    profile: profileRow,
    allocation: (allocation.data as Allocation | null) ?? {
      user_id: userId,
      pct_subsistence: 25,
      pct_assets: 50,
      pct_protection: 25,
      updated_at: new Date().toISOString(),
    },
    emergency: (emergency.data as EmergencyFund | null) ?? {
      user_id: userId,
      amount_saved: 0,
      target_amount: null,
      updated_at: new Date().toISOString(),
    },
    categories: (categories.data ?? []) as Category[],
    transactions: (transactions.data ?? []) as Transaction[],
    protection: (protection.data ?? []) as ProtectionItem[],
    assets: (assets.data ?? []) as Asset[],
    debts: (debts.data ?? []) as Debt[],
    savings: (savings.data ?? []) as SavingsMovement[],
    closures: (closures.data ?? []) as MonthClosure[],
    goals: (goals.data ?? []) as Goal[],
    simulations: (simulations.data ?? []) as Simulation[],
    tips: (tips.data ?? []) as Tip[],
    progress: (progress.data ?? []) as TipProgress[],
    challenges: (challenges.data ?? []) as Challenge[],
    userChallenges: (userChallenges.data ?? []) as UserChallenge[],
    notifications: (notifications.data as NotificationSettings | null) ?? {
      user_id: userId,
      daily_reminder: true,
      payday_reminder: true,
      budget_alert: true,
      monthly_summary: true,
      weekly_review: true,
      reminder_hour: 19,
      push_subscription: null,
    },
  };
}

export function useWorkspace(userId: string | undefined) {
  return useQuery({
    queryKey: wsKey(userId),
    enabled: Boolean(userId),
    queryFn: () => loadWorkspace(userId as string),
    staleTime: 20_000,
  });
}

function useInvalidate() {
  const client = useQueryClient();
  return (userId: string | undefined) =>
    client.invalidateQueries({ queryKey: wsKey(userId) });
}

type AddTransactionInput = Pick<
  Transaction,
  'type' | 'amount' | 'category_id' | 'note' | 'occurred_on' | 'recurrence' | 'income_kind'
>;

/** Options pures de la mutation, testables sans React. */
export function addTransactionMutationOptions(userId: string | undefined) {
  return {
    // Doit s'exécuter même hors-ligne : la mutation met la saisie en file locale.
    networkMode: 'always' as const,
    mutationFn: async (input: AddTransactionInput) => {
      if (!userId) throw new Error('Session expirée');
      if (!isOnline()) {
        const queued = queueTransaction({ ...input, user_id: userId });
        return { queued: true, id: queued.id };
      }
      const { error } = await supabase
        .from('transactions')
        .insert({ ...input, user_id: userId });
      if (error) throw new Error(error.message);
      return { queued: false, id: crypto.randomUUID() };
    },
  };
}

export function useAddTransaction(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    ...addTransactionMutationOptions(userId),
    onSuccess: () => invalidate(userId),
  });
}

export function useUpdateTransaction(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Transaction> }) => {
      // On lit l'ancienne transaction pour pouvoir ajuster le solde de la dette
      // et la progression de l'objectif à la différence (ou au changement de lien).
      const { data: oldRow, error: readError } = await supabase
        .from('transactions')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (readError) throw new Error(readError.message);
      const oldTx = (oldRow as Transaction | null) ?? null;

      const { error } = await supabase.from('transactions').update(patch).eq('id', id);
      if (error) throw new Error(error.message);

      if (!oldTx) return;

      const oldAmount = Number(oldTx.amount) || 0;
      const newAmount =
        patch.amount !== undefined ? Number(patch.amount) || 0 : oldAmount;
      const oldDebtId = oldTx.debt_id;
      const newDebtId = patch.debt_id !== undefined ? patch.debt_id : oldDebtId;
      const oldGoalId = oldTx.goal_id;
      const newGoalId = patch.goal_id !== undefined ? patch.goal_id : oldGoalId;

      const amountChanged = patch.amount !== undefined && newAmount !== oldAmount;
      const debtChanged = newDebtId !== oldDebtId;
      const goalChanged = newGoalId !== oldGoalId;
      if (!amountChanged && !debtChanged && !goalChanged) return;

      // --- Dette ---
      if (oldDebtId && oldDebtId !== newDebtId) {
        // lien retiré : rendre l'ancien montant
        const { data: debt } = await supabase
          .from('debts')
          .select('balance')
          .eq('id', oldDebtId)
          .maybeSingle();
        if (debt) {
          const current = Number(debt.balance) || 0;
          const { error: updateError } = await supabase
            .from('debts')
            .update({ balance: current + oldAmount })
            .eq('id', oldDebtId);
          if (updateError) throw new Error(updateError.message);
        }
      }
      if (newDebtId && newDebtId !== oldDebtId) {
        // lien ajouté : appliquer le nouveau montant
        const { data: debt } = await supabase
          .from('debts')
          .select('balance, monthly_payment')
          .eq('id', newDebtId)
          .maybeSingle();
        if (debt) {
          const current = Number(debt.balance) || 0;
          const next = Math.max(0, current - newAmount);
          const debtPatch: Record<string, unknown> = { balance: next };
          if (next === 0) debtPatch.monthly_payment = 0;
          const { error: updateError } = await supabase
            .from('debts')
            .update(debtPatch)
            .eq('id', newDebtId);
          if (updateError) throw new Error(updateError.message);
        }
      }
      if (oldDebtId && oldDebtId === newDebtId && amountChanged) {
        const { data: debt } = await supabase
          .from('debts')
          .select('balance, monthly_payment')
          .eq('id', oldDebtId)
          .maybeSingle();
        if (debt) {
          const current = Number(debt.balance) || 0;
          const delta = newAmount - oldAmount;
          const next = Math.max(0, current - delta);
          const debtPatch: Record<string, unknown> = { balance: next };
          if (next === 0) debtPatch.monthly_payment = 0;
          const { error: updateError } = await supabase
            .from('debts')
            .update(debtPatch)
            .eq('id', oldDebtId);
          if (updateError) throw new Error(updateError.message);
        }
      }

      // --- Objectif ---
      if (oldGoalId && oldGoalId !== newGoalId) {
        const { data: goal } = await supabase
          .from('goals')
          .select('current_amount')
          .eq('id', oldGoalId)
          .maybeSingle();
        if (goal) {
          const current = Number(goal.current_amount) || 0;
          const next = Math.max(0, current - oldAmount);
          const { error: updateError } = await supabase
            .from('goals')
            .update({ current_amount: next })
            .eq('id', oldGoalId);
          if (updateError) throw new Error(updateError.message);
        }
      }
      if (newGoalId && newGoalId !== oldGoalId) {
        const { data: goal } = await supabase
          .from('goals')
          .select('current_amount')
          .eq('id', newGoalId)
          .maybeSingle();
        if (goal) {
          const current = Number(goal.current_amount) || 0;
          const { error: updateError } = await supabase
            .from('goals')
            .update({ current_amount: current + newAmount })
            .eq('id', newGoalId);
          if (updateError) throw new Error(updateError.message);
        }
      }
      if (oldGoalId && oldGoalId === newGoalId && amountChanged) {
        const { data: goal } = await supabase
          .from('goals')
          .select('current_amount')
          .eq('id', oldGoalId)
          .maybeSingle();
        if (goal) {
          const current = Number(goal.current_amount) || 0;
          const delta = newAmount - oldAmount;
          const next = Math.max(0, current + delta);
          const { error: updateError } = await supabase
            .from('goals')
            .update({ current_amount: next })
            .eq('id', oldGoalId);
          if (updateError) throw new Error(updateError.message);
        }
      }
    },
    onSuccess: () => invalidate(userId),
  });
}

/**
 * Un remboursement de dette et un versement d'objectif modifient aussi le solde
 * de la dette et la progression de l'objectif. Supprimer la transaction doit
 * rendre ces montants, et l'annulation de la suppression doit les réappliquer.
 * `back` = on annule l'effet, `again` = on le rejoue.
 */
async function shiftLinkedAmounts(
  tx: Pick<Transaction, 'amount' | 'debt_id' | 'goal_id'>,
  direction: 'back' | 'again'
) {
  const amount = Number(tx.amount) || 0;
  if (amount <= 0) return;

  if (tx.debt_id) {
    const { data: debt, error } = await supabase
      .from('debts')
      .select('balance')
      .eq('id', tx.debt_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (debt) {
      const current = Number(debt.balance) || 0;
      const next = direction === 'back' ? current + amount : Math.max(0, current - amount);
      // La mensualité est conservée : la dette redevient active telle quelle si
      // le remboursement est supprimé, et l'archivage suit le solde en base.
      const { error: updateError } = await supabase
        .from('debts')
        .update({ balance: next })
        .eq('id', tx.debt_id);
      if (updateError) throw new Error(updateError.message);
    }
  }

  if (tx.goal_id) {
    const { data: goal, error } = await supabase
      .from('goals')
      .select('current_amount')
      .eq('id', tx.goal_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (goal) {
      const current = Number(goal.current_amount) || 0;
      const next = direction === 'back' ? Math.max(0, current - amount) : current + amount;
      const { error: updateError } = await supabase
        .from('goals')
        .update({ current_amount: next })
        .eq('id', tx.goal_id);
      if (updateError) throw new Error(updateError.message);
    }
  }
}

export function useRestoreTransaction(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (tx: Transaction) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase.from('transactions').insert({
        id: tx.id,
        user_id: userId,
        type: tx.type,
        amount: tx.amount,
        category_id: tx.category_id,
        occurred_on: tx.occurred_on,
        note: tx.note,
        recurrence: tx.recurrence,
        parent_tx_id: tx.parent_tx_id,
        income_kind: tx.income_kind,
        goal_id: tx.goal_id,
        debt_id: tx.debt_id,
      });
      if (error) throw new Error(error.message);
      await shiftLinkedAmounts(tx, 'again');
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useDeleteTransaction(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (tx: Pick<Transaction, 'id' | 'amount' | 'debt_id' | 'goal_id'>) => {
      const { error } = await supabase.from('transactions').delete().eq('id', tx.id);
      if (error) throw new Error(error.message);
      await shiftLinkedAmounts(tx, 'back');
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useSaveProfile(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (patch: Partial<Profile>) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useSaveAllocation(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (pcts: {
      pct_subsistence: number;
      pct_assets: number;
      pct_protection: number;
    }) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase
        .from('allocations')
        .update({ ...pcts, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useSaveEmergency(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (payload: { amount?: number; target?: number | null }) => {
      if (!userId) throw new Error('Session expirée');
      const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (payload.amount !== undefined) update.amount_saved = payload.amount;
      if (payload.target !== undefined) update.target_amount = payload.target;
      const { error } = await supabase
        .from('emergency_fund')
        .update(update)
        .eq('user_id', userId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useToggleProtection(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ itemKey, done }: { itemKey: string; done: boolean }) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase
        .from('protection_checklist')
        .upsert({ user_id: userId, item_key: itemKey, done }, { onConflict: 'user_id,item_key' });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useSaveSimulation(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: Omit<Simulation, 'id' | 'user_id' | 'created_at'>) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase.from('simulations').insert({ ...input, user_id: userId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useDeleteSimulation(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('simulations').delete().eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useSaveTipProgress(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({
      tipId,
      read,
      favorite,
    }: {
      tipId: string;
      read?: boolean;
      favorite?: boolean;
    }) => {
      if (!userId) throw new Error('Session expirée');
      const payload: Record<string, unknown> = { user_id: userId, tip_id: tipId };
      if (read !== undefined) payload.read_at = read ? new Date().toISOString() : null;
      if (favorite !== undefined) payload.favorite = favorite;
      const { error } = await supabase
        .from('tip_progress')
        .upsert(payload, { onConflict: 'user_id,tip_id' });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useSaveNotifications(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (patch: Partial<NotificationSettings>) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase
        .from('notification_settings')
        .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useAddAsset(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: Omit<Asset, 'id' | 'user_id' | 'created_at'>) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase.from('assets').insert({ ...input, user_id: userId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

type SaveDebtInput = {
  id?: string;
  title: string;
  direction: Debt['direction'];
  counterparty: string | null;
  balance: number;
  monthly_payment: number;
  interest_rate: number | null;
  due_date: string | null;
};

/** Options pures de la mutation, testables sans React. */
export function saveDebtMutationOptions(userId: string | undefined) {
  return {
    mutationFn: async (input: SaveDebtInput) => {
      if (!userId) throw new Error('Session expirée');
      const { id, ...payload } = input;
      const counterparty = payload.counterparty?.trim() || null;

      // Même prêteur/débiteur : on complète la dette existante au lieu de créer
      // une deuxième ligne pour la même personne.
      if (!id && counterparty) {
        const { data: existing, error: readError } = await supabase
          .from('debts')
          .select('*')
          .eq('user_id', userId)
          .eq('direction', payload.direction);
        if (readError) throw new Error(readError.message);
        const target = findDebtByCounterparty(
          (existing ?? []) as Debt[],
          payload.direction,
          counterparty
        );
        if (target) {
          const { error } = await supabase
            .from('debts')
            .update(
              mergeDebtValues(target, {
                balance: payload.balance,
                monthly_payment: payload.monthly_payment,
                interest_rate: payload.interest_rate,
                due_date: payload.due_date,
              })
            )
            .eq('id', target.id);
          if (error) throw new Error(error.message);
          return { merged: true, id: target.id };
        }
      }

      const next = { ...payload, counterparty };
      const { error } = id
        ? await supabase.from('debts').update(next).eq('id', id)
        : await supabase.from('debts').insert({ ...next, user_id: userId });
      if (error) throw new Error(error.message);
      return { merged: false, id: id ?? null };
    },
  };
}

export function useSaveDebt(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    ...saveDebtMutationOptions(userId),
    onSuccess: () => invalidate(userId),
  });
}

export type RepayDebtInput = {
  id: string;
  amount: number;
  occurred_on?: string;
};

/** Options pures de la mutation, testables sans React. */
export function repayDebtMutationOptions(userId: string | undefined) {
  return {
    mutationFn: async ({ id, amount, occurred_on }: RepayDebtInput) => {
      if (!userId) throw new Error('Session expirée');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Montant invalide');

      // Une seule fonction en base : solde et transaction sont écrits ensemble,
      // donc un échec ne peut pas laisser un solde réduit sans historique.
      const { data, error } = await supabase.rpc('repay_debt', {
        p_debt_id: id,
        p_amount: amount,
        p_occurred_on: occurred_on || todayISO(),
      });
      if (error) throw new Error(error.message);

      const result = (Array.isArray(data) ? data[0] : data) as {
        applied: number;
        balance: number;
        settled: boolean;
      } | null;
      if (!result) throw new Error('Remboursement impossible.');

      const applied = Number(result.applied);
      return {
        applied,
        remaining: Number(result.balance),
        settles: Boolean(result.settled),
        capped: applied < Math.round(amount * 100) / 100,
      };
    },
  };
}

export function useRepayDebt(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    ...repayDebtMutationOptions(userId),
    onSuccess: () => invalidate(userId),
  });
}

export function useDeleteDebt(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('debts').delete().eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export type SavingsInput = {
  kind: SavingsMovement['kind'];
  amount: number;
  occurred_on: string;
  note: string | null;
  /** `smoothing` flèche le mouvement vers l'enveloppe de lissage. */
  target_kind?: 'smoothing' | null;
};

/** Options pures de la mutation, testables sans React. */
export function addSavingsMutationOptions(userId: string | undefined) {
  return {
    mutationFn: async ({ kind, amount, occurred_on, note, target_kind }: SavingsInput) => {
      if (!userId) throw new Error('Session expirée');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Montant invalide');
      const { error } = await supabase.from('savings_movements').insert({
        user_id: userId,
        kind,
        amount,
        occurred_on,
        note: note?.trim() || null,
        target_kind: target_kind ?? null,
      });
      if (error) throw new Error(error.message);
    },
  };
}

export function useAddSavings(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    ...addSavingsMutationOptions(userId),
    onSuccess: () => invalidate(userId),
  });
}

export function useDeleteSaving(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('savings_movements').delete().eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export type SavingsTransfer = {
  targetKind: 'emergency' | 'goal';
  targetId: string | null;
  amount: number;
  occurredOn: string;
};

/** Transfert atomique pot libre → fonds d'urgence ou objectif (RPC). */
export function moveSavingsMutationOptions(userId: string | undefined) {
  return {
    mutationFn: async ({ targetKind, targetId, amount, occurredOn }: SavingsTransfer) => {
      if (!userId) throw new Error('Session expirée');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Montant invalide');
      if (targetKind === 'goal' && !targetId) throw new Error('Choisis un objectif');
      const { error } = await supabase.rpc('move_savings', {
        p_target_kind: targetKind,
        p_target_id: targetKind === 'goal' ? targetId : null,
        p_amount: amount,
        p_occurred_on: occurredOn,
      });
      if (error) throw new Error(error.message);
    },
  };
}

export function useMoveSavings(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    ...moveSavingsMutationOptions(userId),
    onSuccess: () => invalidate(userId),
  });
}

/** Encaissement d'une créance : revenu + baisse du solde, en une RPC. */
export function useCollectReceivable(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({
      id,
      amount,
      occurredOn,
    }: {
      id: string;
      amount: number;
      occurredOn: string;
    }) => {
      if (!userId) throw new Error('Session expirée');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Montant invalide');
      const { error } = await supabase.rpc('collect_receivable', {
        p_debt_id: id,
        p_amount: amount,
        p_occurred_on: occurredOn,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

/** Retour d'un compartiment (fonds ou objectif) vers le pot libre. */
export function useMoveSavingsBack(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({
      targetKind,
      targetId,
      amount,
      occurredOn,
    }: SavingsTransfer) => {
      if (!userId) throw new Error('Session expirée');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Montant invalide');
      if (targetKind === 'goal' && !targetId) throw new Error('Choisis un objectif');
      const { error } = await supabase.rpc('move_savings_back', {
        p_target_kind: targetKind,
        p_target_id: targetKind === 'goal' ? targetId : null,
        p_amount: amount,
        p_occurred_on: occurredOn,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useDeleteAsset(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('assets').delete().eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

/** Clôture d'un mois terminé : résumé figé une fois pour toutes (RPC). */
export function useCloseMonth(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (monthKey: string) => {
      if (!userId) throw new Error('Session expirée');
      if (!/^\d{4}-\d{2}$/.test(monthKey)) throw new Error('Mois invalide');
      const { data, error } = await supabase.rpc('close_month', { p_month: monthKey });
      if (error) throw new Error(error.message);
      return data as MonthClosure | null;
    },
    onSuccess: () => invalidate(userId),
  });
}

/** Re-catégorisation en un tap, seule ou en lot. */
export function useCategorizeTransactions(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (updates: { id: string; categoryId: string }[]) => {
      if (!userId) throw new Error('Session expirée');
      if (updates.length === 0) return;
      for (const update of updates) {
        const { error } = await supabase
          .from('transactions')
          .update({ category_id: update.categoryId })
          .eq('id', update.id);
        if (error) throw new Error(error.message);
      }
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useStartChallenge(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (challengeId: string) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase
        .from('user_challenges')
        .insert({ user_id: userId, challenge_id: challengeId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useAddGoal(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      target_amount: number;
      target_date: string | null;
      pocket: Goal['pocket'];
      debt_id: string | null;
      monthly_contribution: number;
    }) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase
        .from('goals')
        .insert({ ...input, user_id: userId, current_amount: 0 });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useContributeGoal(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, amount }: { id: string; amount: number }) => {
      if (!userId) throw new Error('Session expirée');
      const { data: goal, error: readError } = await supabase
        .from('goals')
        .select('current_amount, name, debt_id')
        .eq('id', id)
        .single();
      if (readError) throw new Error(readError.message);
      const next = Math.max(0, Number(goal?.current_amount ?? 0) + amount);
      const { error } = await supabase.from('goals').update({ current_amount: next }).eq('id', id);
      if (error) throw new Error(error.message);

      const debtId = (goal?.debt_id as string | null) ?? null;

      if (debtId) {
        // Objectif rattaché à une dette : le versement rembourse la dette.
        const { data: debt, error: debtError } = await supabase
          .from('debts')
          .select('balance, monthly_payment')
          .eq('id', debtId)
          .single();
        if (debtError) throw new Error(debtError.message);
        const remaining = Math.max(0, Number(debt?.balance ?? 0) - amount);
        const { error: updateError } = await supabase
          .from('debts')
          .update({ balance: remaining })
          .eq('id', debtId);
        if (updateError) throw new Error(updateError.message);
      }

      // Le versement devient une vraie sortie d'épargne : on crée une
      // transaction liée à l'objectif (ou à la dette remboursée).
      const { error: txError } = await supabase.from('transactions').insert({
        user_id: userId,
        type: 'expense',
        amount,
        category_id: null,
        // Les deux liens sont gardés : la suppression saura rendre le solde de
        // la dette et la progression de l'objectif.
        goal_id: id,
        debt_id: debtId,
        // Date locale, comme les autres saisies : une contribution à minuit ne
        // doit pas tomber la veille et sortir de la quête du jour.
        occurred_on: todayISO(),
        note: debtId ? `Remboursement : ${goal?.name ?? 'dette'}` : `Versement : ${goal?.name ?? 'objectif'}`,
        recurrence: 'none',
        parent_tx_id: null,
        income_kind: null,
      });
      if (txError) throw new Error(txError.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useDeleteGoal(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('goals').delete().eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useCompleteChallenge(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, done }: { id: string; done: boolean }) => {
      const { error } = await supabase
        .from('user_challenges')
        .update({ completed: done, completed_at: done ? new Date().toISOString() : null })
        .eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useCheckInChallenge(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({
      id,
      checkIns,
      durationDays,
    }: {
      id: string;
      checkIns: number;
      durationDays: number;
    }) => {
      const next = Math.max(0, checkIns) + 1;
      const completed = next >= Math.max(1, durationDays);
      const { error } = await supabase
        .from('user_challenges')
        .update({
          check_ins: next,
          last_check_in: todayISO(),
          completed,
          completed_at: completed ? new Date().toISOString() : null,
        })
        .eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

export function useDeleteChallenge(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('user_challenges').delete().eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(userId),
  });
}

/** Enregistre un abonnement Web Push (un par appareil). */
export function useSavePushSubscription(userId: string | undefined) {
  return useMutation({
    mutationFn: async (subscription: PushSubscriptionJSON) => {
      if (!userId) throw new Error('Session expirée');
      const { error } = await supabase.from('push_subscriptions').upsert(
        {
          user_id: userId,
          endpoint: subscription.endpoint,
          subscription,
          user_agent: navigator.userAgent.slice(0, 200),
        },
        { onConflict: 'endpoint' }
      );
      if (error) throw new Error(error.message);
    },
  });
}

export function useDeleteAccount() {
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('delete_my_account');
      if (error) throw new Error(error.message);
    },
  });
}

/** Génère les transactions récurrentes dues, une fois par session. */
export function useRecurringTransactions(userId: string | undefined) {
  const client = useQueryClient();
  const [ran, setRan] = useState(false);
  useEffect(() => {
    if (!userId || ran) return;
    setRan(true);
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('generate_recurring_transactions');
        if (!error && typeof data === 'number' && data > 0) {
          await client.invalidateQueries({ queryKey: wsKey(userId) });
        }
      } catch {
        // La génération est un bonus : une erreur ne doit pas bloquer l'app.
      }
    })();
  }, [userId, ran, client]);
}

export function useOnlineStatus() {
  const [online, setOnline] = useState(isOnline());
  const [pending, setPending] = useState(pendingCount());
  const client = useQueryClient();

  useEffect(() => {
    const update = () => setOnline(isOnline());
    const refreshQueue = () => setPending(pendingCount());
    const flush = async () => {
      const sent = await flushPendingTransactions();
      refreshQueue();
      if (sent > 0) client.invalidateQueries({ queryKey: ['workspace'] });
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('libre:queue-change', refreshQueue);
    window.addEventListener('online', flush);
    if (isOnline()) void flush();
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.removeEventListener('libre:queue-change', refreshQueue);
      window.removeEventListener('online', flush);
    };
  }, [client]);

  return { online, pending };
}

/* ------------------------------------------------------------ Administrateur */

/** Vue d'ensemble, comptes et contrôle d'intégrité — réservé à l'opérateur. */
export function useAdminPanel(enabled: boolean) {
  return useQuery({
    queryKey: ['admin-panel'],
    enabled,
    staleTime: 15_000,
    queryFn: async () => {
      const [overview, accounts, health] = await Promise.all([
        supabase.rpc('admin_overview'),
        supabase.rpc('admin_accounts', { limit_n: 200 }),
        supabase.rpc('admin_db_health'),
      ]);

      for (const result of [overview, accounts, health]) {
        if (result.error) throw new Error(result.error.message);
      }

      return {
        overview: overview.data as unknown as AdminOverview,
        accounts: (accounts.data ?? []) as AdminAccount[],
        health: health.data as unknown as AdminHealth,
      };
    },
  });
}

/** Active ou coupe le mode maintenance affiché aux utilisateurs. */
export function useSetMaintenance() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ active, message }: { active: boolean; message: string }) => {
      const { error } = await supabase.rpc('admin_set_maintenance', {
        active,
        message,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['admin-panel'] });
      client.invalidateQueries({ queryKey: ['maintenance'] });
    },
  });
}

/** État du mode maintenance, lisible par tout utilisateur connecté. */
export function useMaintenance() {
  return useQuery({
    queryKey: ['maintenance'],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('maintenance_active');
      if (error) return false;
      return Boolean(data);
    },
  });
}
