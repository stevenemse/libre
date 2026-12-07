import { describe, expect, it } from 'vitest';
import { suggestCategoryId, uncategorizedExpenses } from './categorize';
import type { Transaction } from './types';

const categories = [
  { id: 'c-loyer', name: 'Loyer', type: 'expense' },
  { id: 'c-nourriture', name: 'Nourriture', type: 'expense' },
  { id: 'c-transport', name: 'Transport', type: 'expense' },
  { id: 'c-factures', name: 'Factures', type: 'expense' },
  { id: 'c-sante', name: 'Santé', type: 'expense' },
  { id: 'c-sorties', name: 'Sorties', type: 'expense' },
  { id: 'c-scolarite', name: 'Scolarité', type: 'expense' },
  { id: 'c-shopping', name: 'Shopping', type: 'expense' },
  { id: 'c-salaire', name: 'Salaire', type: 'income' },
];

const tx = (patch: Partial<Transaction>): Transaction => ({
  id: `t-${Math.random()}`,
  user_id: 'u',
  category_id: null,
  type: 'expense',
  amount: 1_000,
  occurred_on: '2026-12-05',
  note: null,
  recurrence: 'none',
  parent_tx_id: null,
  income_kind: null,
  goal_id: null,
  debt_id: null,
  created_at: '',
  ...patch,
});

describe('catégorisation automatique', () => {
  it('reconnaît les notes du quotidien', () => {
    expect(suggestCategoryId('Marché du quartier', categories)).toBe('c-nourriture');
    expect(suggestCategoryId('Taxi retour', categories)).toBe('c-transport');
    expect(suggestCategoryId('Pharmacie du quartier', categories)).toBe('c-sante');
    expect(suggestCategoryId('Facture SENELEC', categories)).toBe('c-factures');
    expect(suggestCategoryId('Loyer appartement', categories)).toBe('c-loyer');
    expect(suggestCategoryId('Anniversaire de Fatou', categories)).toBe('c-sorties');
    expect(suggestCategoryId('Frais scolaires', categories)).toBe('c-scolarite');
    expect(suggestCategoryId('Chaussures', categories)).toBe('c-shopping');
  });

  it('ignore accents et casse', () => {
    expect(suggestCategoryId('SANTE: consultation', categories)).toBe('c-sante');
    expect(suggestCategoryId('Électricité et internet', categories)).toBe('c-factures');
  });

  it('respecte le sens de la transaction', () => {
    expect(suggestCategoryId('Salaire de décembre', categories, 'income')).toBe('c-salaire');
    expect(suggestCategoryId('Salaire de décembre', categories, 'expense')).toBeNull();
  });

  it('ne devine rien sans indice', () => {
    expect(suggestCategoryId('Divers', categories)).toBeNull();
    expect(suggestCategoryId('', categories)).toBeNull();
    expect(suggestCategoryId(null, categories)).toBeNull();
  });
});

describe('dépenses sans catégorie', () => {
  it('ne retient que les vraies dépenses du mois', () => {
    const rows = [
      tx({ id: 'a', note: 'Marché' }),
      tx({ id: 'b', note: 'Déjà classé', category_id: 'c-sorties' }),
      tx({ id: 'c', note: 'Remboursement', debt_id: 'd1' }),
      tx({ id: 'd', note: 'Versement objectif', goal_id: 'g1' }),
      tx({ id: 'e', note: 'Autre mois', occurred_on: '2026-11-02' }),
      tx({ id: 'f', note: 'Revenu', type: 'income' }),
    ];
    expect(uncategorizedExpenses(rows, '2026-12').map((row) => row.id)).toEqual(['a']);
  });
});
