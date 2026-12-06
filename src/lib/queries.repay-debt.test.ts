import { beforeEach, describe, expect, it, vi } from 'vitest';
import { repayDebtMutationOptions } from './queries';

const state = vi.hoisted(() => ({
  data: null as unknown,
  error: null as { message: string } | null,
  calls: [] as Array<{ name: string; args: Record<string, unknown> }>,
}));

vi.mock('./supabase', () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.calls.push({ name, args });
      return { data: state.data, error: state.error };
    },
  },
}));

describe('useRepayDebt', () => {
  beforeEach(() => {
    state.data = { applied: 20_000, balance: 760_000, monthly_payment: 65_000, settled: false };
    state.error = null;
    state.calls = [];
  });

  it('appelle la fonction atomique avec le montant et la date', async () => {
    const result = await repayDebtMutationOptions('user-1').mutationFn({
      id: 'debt-1',
      amount: 20_000,
      occurred_on: '2026-12-01',
    });

    expect(state.calls).toEqual([
      {
        name: 'repay_debt',
        args: { p_debt_id: 'debt-1', p_amount: 20_000, p_occurred_on: '2026-12-01' },
      },
    ]);
    expect(result).toEqual({
      applied: 20_000,
      remaining: 760_000,
      settles: false,
      capped: false,
    });
  });

  it('signale un versement qui a été plafonné au solde', async () => {
    state.data = { applied: 780_000, balance: 0, monthly_payment: 0, settled: true };

    const result = await repayDebtMutationOptions('user-1').mutationFn({
      id: 'debt-1',
      amount: 900_000,
    });

    expect(result).toMatchObject({ applied: 780_000, settles: true, capped: true });
  });

  it('remonte le message de la base quand la dette est déjà soldée', async () => {
    state.error = { message: 'Cette dette est déjà soldée.' };

    await expect(
      repayDebtMutationOptions('user-1').mutationFn({ id: 'debt-1', amount: 5_000 })
    ).rejects.toThrow('Cette dette est déjà soldée.');
  });

  it('refuse un montant nul sans appeler la base', async () => {
    await expect(
      repayDebtMutationOptions('user-1').mutationFn({ id: 'debt-1', amount: 0 })
    ).rejects.toThrow('Montant invalide');
    expect(state.calls).toEqual([]);
  });

  it('refuse une session absente', async () => {
    await expect(
      repayDebtMutationOptions(undefined).mutationFn({ id: 'debt-1', amount: 1_000 })
    ).rejects.toThrow('Session expirée');
    expect(state.calls).toEqual([]);
  });
});
