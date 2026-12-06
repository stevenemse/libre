import { beforeEach, describe, expect, it, vi } from 'vitest';
import { repayDebtMutationOptions } from './queries';
import type { Debt } from './types';

const state = vi.hoisted(() => ({
  debt: null as unknown,
  readError: null as { message: string } | null,
  patches: [] as Record<string, unknown>[],
  inserts: [] as Record<string, unknown>[],
}));

vi.mock('./supabase', () => ({
  supabase: {
    from(table: string) {
      if (table === 'debts') {
        return {
          select: () => ({
            eq: () => ({ single: async () => ({ data: state.debt, error: state.readError }) }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: async () => {
              state.patches.push(patch);
              return { error: null };
            },
          }),
        };
      }
      return {
        insert: async (payload: Record<string, unknown>) => {
          state.inserts.push(payload);
          return { error: null };
        },
      };
    },
  },
}));

const debt: Debt = {
  id: 'debt-1',
  user_id: 'user-1',
  title: 'Crédit moto',
  direction: 'owed_by_me',
  counterparty: 'Banque Atlantique',
  balance: 780_000,
  monthly_payment: 65_000,
  interest_rate: 12,
  due_date: null,
  created_at: '',
};

describe('useRepayDebt', () => {
  beforeEach(() => {
    state.debt = debt;
    state.readError = null;
    state.patches = [];
    state.inserts = [];
  });

  it('impute un versement partiel et garde la mensualité', async () => {
    const result = await repayDebtMutationOptions('user-1').mutationFn({
      id: 'debt-1',
      amount: 20_000,
      occurred_on: '2026-12-01',
    });

    expect(state.patches).toEqual([{ balance: 760_000, monthly_payment: 65_000 }]);
    expect(state.inserts[0]).toMatchObject({
      user_id: 'user-1',
      type: 'expense',
      amount: 20_000,
      debt_id: 'debt-1',
      occurred_on: '2026-12-01',
      note: 'Remboursement partiel : Crédit moto',
    });
    expect(result).toMatchObject({ applied: 20_000, remaining: 760_000, settles: false });
  });

  it('borne un versement trop élevé au solde et solde la dette', async () => {
    const result = await repayDebtMutationOptions('user-1').mutationFn({
      id: 'debt-1',
      amount: 900_000,
    });

    expect(state.patches).toEqual([{ balance: 0, monthly_payment: 0 }]);
    expect(state.inserts[0]).toMatchObject({
      amount: 780_000,
      note: 'Dette soldée : Crédit moto',
    });
    expect(result).toMatchObject({ applied: 780_000, remaining: 0, settles: true, capped: true });
  });

  it('refuse une dette déjà soldée sans rien écrire', async () => {
    state.debt = { ...debt, balance: 0 };

    await expect(
      repayDebtMutationOptions('user-1').mutationFn({ id: 'debt-1', amount: 5_000 })
    ).rejects.toThrow('Cette dette est déjà soldée.');
    expect(state.patches).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('refuse un montant nul', async () => {
    await expect(
      repayDebtMutationOptions('user-1').mutationFn({ id: 'debt-1', amount: 0 })
    ).rejects.toThrow('Montant invalide');
    expect(state.patches).toEqual([]);
  });
});
