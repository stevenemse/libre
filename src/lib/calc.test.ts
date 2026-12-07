import { describe, expect, it } from 'vitest';
import {
  cashRunway,
  coachMessage,
  confirmedSavings,
  debtBalanceTotal,
  debtMonthlyTotal,
  debtPayoffOrder,
  debtRepaymentPlan,
  debtToIncomeRatio,
  emergencyTarget,
  netWorth,
  netWorthHistory,
  receivableTotal,
  freedomCapital,
  goalProgress,
  incomeMedian,
  incomeSmoothing,
  isMonthClosed,
  monthClosureSeries,
  nextIncomeDate,
  previousMonthKey,
  smoothingEnvelope,
  nextAction,
  weeklyReview,
  monthlySummaries,
  monthlyCashflow,
  savingsLedger,
  savingsTotal,
  monthsToCoverNeeds,
  monthsToEmergencyFund,
  monthsToFreedom,
  needsCovered,
  passiveIncome,
  needsBreakdownTotal,
  pocketAmounts,
  projectCapital,
  recurringNeedMonthly,
  savings,
  savingsRate,
} from './calc';
import type { Allocation, Debt, SavingsMovement, Transaction } from './types';

const tx = (patch: Partial<Transaction> & Pick<Transaction, 'occurred_on' | 'amount'>): Transaction => ({
  id: Math.random().toString(36).slice(2),
  user_id: 'u',
  category_id: null,
  type: 'expense',
  note: null,
  recurrence: 'none',
  parent_tx_id: null,
  income_kind: null,
  goal_id: null,
  debt_id: null,
  created_at: '',
  ...patch,
});

const debt = (patch: Partial<Debt> = {}): Debt => ({
  id: Math.random().toString(36).slice(2),
  user_id: 'u',
  title: 'Dette',
  direction: 'owed_by_me',
  counterparty: null,
  balance: 0,
  monthly_payment: 0,
  interest_rate: null,
  due_date: null,
  created_at: '',
  ...patch,
});

const allocation: Allocation = {
  user_id: 'u1',
  pct_subsistence: 25,
  pct_assets: 50,
  pct_protection: 25,
  updated_at: '',
};

describe('épargne et taux', () => {
  it('épargne = revenus − besoins courants', () => {
    expect(savings(250_000, 160_000)).toBe(90_000);
  });

  it('ne renvoie jamais une épargne négative', () => {
    expect(savings(100_000, 140_000)).toBe(0);
  });

  it('taux = épargne ÷ revenus', () => {
    expect(savingsRate(250_000, 150_000)).toBeCloseTo(0.4, 10);
  });

  it('taux nul sans revenus', () => {
    expect(savingsRate(0, 50_000)).toBe(0);
  });
});

describe('répartition par poche', () => {
  it('applique chaque pourcentage à l’épargne', () => {
    const amounts = pocketAmounts(100_000, allocation);
    expect(amounts.subsistence).toBe(25_000);
    expect(amounts.assets).toBe(50_000);
    expect(amounts.protection).toBe(25_000);
  });

  it('total toujours égal à l’épargne', () => {
    const amounts = pocketAmounts(87_500, { ...allocation, pct_subsistence: 15, pct_assets: 70, pct_protection: 15 });
    const total = amounts.subsistence + amounts.assets + amounts.protection;
    expect(Math.round(total)).toBe(87_500);
  });
});

describe('fonds d’urgence', () => {
  it('cible = besoins × mois', () => {
    expect(emergencyTarget(120_000, 6)).toBe(720_000);
  });

  it('mois restants arrondis au supérieur', () => {
    expect(monthsToEmergencyFund(720_000, 300_000, 25_000)).toBe(17);
  });

  it('zéro mois quand la cible est atteinte', () => {
    expect(monthsToEmergencyFund(720_000, 800_000, 10_000)).toBe(0);
  });

  it('null sans versement possible', () => {
    expect(monthsToEmergencyFund(720_000, 0, 0)).toBeNull();
  });
});

describe('liberté financière (règle des 4 %)', () => {
  it('capital cible = besoins × 12 × 25', () => {
    expect(freedomCapital(100_000)).toBe(30_000_000);
  });

  it('revenu passif = capital × 4 % / 12', () => {
    expect(passiveIncome(30_000_000)).toBe(100_000);
  });

  it('un capital cible couvre 100 % des besoins', () => {
    expect(needsCovered(freedomCapital(100_000), 100_000)).toBe(1);
  });

  it('couverture nulle sans besoins', () => {
    expect(needsCovered(1_000_000, 0)).toBe(0);
  });
});

describe('simulateur', () => {
  it('capital composé mensuel', () => {
    const capital = projectCapital({
      startCapital: 0,
      monthlyContribution: 10_000,
      annualReturn: 12,
      months: 12,
    });
    expect(capital).toBeCloseTo(126_825, 0);
  });

  it('capital constant sans rendement', () => {
    expect(
      projectCapital({ startCapital: 50_000, monthlyContribution: 5_000, annualReturn: 0, months: 10 })
    ).toBe(100_000);
  });

  it('années avant liberté avec rendement nul', () => {
    const months = monthsToFreedom(0, 100_000, 0, 30_000_000);
    expect(months).toBe(300);
    expect(months! / 12).toBe(25);
  });

  it('liberté immédiate si le capital suffit', () => {
    expect(monthsToFreedom(31_000_000, 0, 5, 30_000_000)).toBe(0);
  });

  it('null si le capital cible est hors d’atteinte', () => {
    expect(monthsToFreedom(0, 0, 0, 30_000_000)).toBeNull();
  });

  it('le rendement accélère la liberté', () => {
    const withoutReturn = monthsToCoverNeeds(0, 100_000, 0, 100_000);
    const withReturn = monthsToCoverNeeds(0, 100_000, 8, 100_000);
    expect(withoutReturn).not.toBeNull();
    expect(withReturn).not.toBeNull();
    expect(withReturn!).toBeLessThan(withoutReturn!);
  });
});

describe('synthèse mensuelle', () => {
  const kinds = new Map<string, 'need' | 'want' | null>([
    ['c-need', 'need'],
    ['c-want', 'want'],
  ]);

  it('agrège revenus, besoins et envies par mois', () => {
    const transactions: Transaction[] = [
      {
        id: '1', user_id: 'u', category_id: 'c-need', type: 'income', amount: 300_000,
        occurred_on: '2026-10-02', note: null, recurrence: 'none', parent_tx_id: null, income_kind: null, goal_id: null, debt_id: null, created_at: "",
      },
      {
        id: '2', user_id: 'u', category_id: 'c-need', type: 'expense', amount: 100_000,
        occurred_on: '2026-10-05', note: null, recurrence: 'none', parent_tx_id: null, income_kind: null, goal_id: null, debt_id: null, created_at: "",
      },
      {
        id: '3', user_id: 'u', category_id: 'c-want', type: 'expense', amount: 30_000,
        occurred_on: '2026-10-09', note: null, recurrence: 'none', parent_tx_id: null, income_kind: null, goal_id: null, debt_id: null, created_at: "",
      },
    ];
    const summaries = monthlySummaries(
      transactions,
      kinds,
      { income: 0, needs: 0 },
      1,
      new Date(2026, 9, 15)
    );
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      month: '2026-10',
      income: 300_000,
      needs: 100_000,
      wants: 30_000,
      spent: 130_000,
      savings: 170_000,
    });
  });

  it('déduit aussi les dépenses sans catégorie de l’épargne', () => {
    const rows = [
      tx({ occurred_on: '2026-10-02', amount: 200_000, type: 'income' }),
      tx({ occurred_on: '2026-10-04', amount: 15_000, category_id: null }),
    ];
    const summaries = monthlySummaries(rows, kinds, { income: 0, needs: 0 }, 1, new Date(2026, 9, 15));
    expect(summaries[0].spent).toBe(15_000);
    expect(summaries[0].savings).toBe(185_000);
  });

  it('n’applique le plancher de besoins estimé que si aucune dépense n’est saisie', () => {
    const now = new Date(2026, 9, 15);
    const withSpending = monthlySummaries(
      [
        tx({ occurred_on: '2026-10-02', amount: 200_000, type: 'income' }),
        tx({ occurred_on: '2026-10-05', amount: 10_000, category_id: 'c-need' }),
      ],
      kinds,
      { income: 0, needs: 80_000 },
      1,
      now
    );
    expect(withSpending[0].spent).toBe(10_000);
    expect(withSpending[0].savings).toBe(190_000);
    expect(withSpending[0].spentEstimated).toBe(0);

    const withoutSpending = monthlySummaries(
      [tx({ occurred_on: '2026-10-02', amount: 200_000, type: 'income' })],
      kinds,
      { income: 0, needs: 80_000 },
      1,
      now
    );
    expect(withoutSpending[0].spent).toBe(80_000);
    expect(withoutSpending[0].spentEstimated).toBe(80_000);
    expect(withoutSpending[0].savings).toBe(120_000);
  });

  it('utilise les moyennes d’onboarding sans transaction', () => {
    const summaries = monthlySummaries([], kinds, { income: 200_000, needs: 120_000 }, 1, new Date(2026, 9, 15));
    expect(summaries[0]).toMatchObject({ income: 200_000, needs: 120_000, savings: 80_000 });
  });
});

describe('besoins détaillés', () => {
  it('calcule un besoin au jour', () => {
    expect(recurringNeedMonthly({ basis: 'day', unitAmount: 500, days: 22 })).toBe(11_000);
  });

  it('garde un montant mensuel tel quel', () => {
    expect(recurringNeedMonthly({ basis: 'month', unitAmount: 40_000, days: 1 })).toBe(40_000);
  });

  it('ignore les valeurs négatives', () => {
    expect(recurringNeedMonthly({ basis: 'day', unitAmount: -500, days: 22 })).toBe(0);
    expect(recurringNeedMonthly(null)).toBe(0);
  });

  it('additionne transport, alimentation et logement', () => {
    const total = needsBreakdownTotal({
      transport: { basis: 'day', unitAmount: 500, days: 22 },
      food: { basis: 'day', unitAmount: 3_000, days: 30 },
      housing: { rent: 100_000, bills: 25_000, other: 15_000 },
    });
    expect(total).toBe(241_000);
  });

  it('renvoie 0 sans détail enregistré', () => {
    expect(needsBreakdownTotal(null)).toBe(0);
    expect(needsBreakdownTotal({} as never)).toBe(0);
  });
});

describe('message de coaching', () => {
  it('alerte quand les besoins dépassent les revenus', () => {
    expect(coachMessage(100_000, 130_000, 0).tone).toBe('danger');
  });

  it('encourage sous 10 %', () => {
    expect(coachMessage(200_000, 190_000, 0.05).tone).toBe('warning');
  });

  it('valide un objectif atteint', () => {
    expect(coachMessage(200_000, 100_000, 0.5).tone).toBe('positive');
  });

  it('ne culpabilise pas quand il n’y a pas de revenus', () => {
    expect(coachMessage(0, 0, 0).tone).toBe('neutral');
  });
});

describe('revenus irréguliers', () => {
  it('prend la médiane des mois complets, pas le meilleur mois', () => {
    const transactions = [
      tx({ type: 'income', amount: 200_000, occurred_on: '2026-10-04' }),
      tx({ type: 'income', amount: 100_000, occurred_on: '2026-09-04' }),
      tx({ type: 'income', amount: 900_000, occurred_on: '2026-11-02' }), // mois en cours
    ];
    expect(incomeMedian(transactions, 3, new Date(2026, 10, 15))).toEqual({
      median: 150_000,
      months: 2,
    });
  });

  it('ignore un mois sans revenu au lieu de le compter zéro', () => {
    const transactions = [tx({ type: 'income', amount: 120_000, occurred_on: '2026-10-10' })];
    expect(incomeMedian(transactions, 3, new Date(2026, 10, 15))).toEqual({
      median: 120_000,
      months: 1,
    });
  });

  it('renvoie zéro sans revenu enregistré', () => {
    expect(incomeMedian([], 3, new Date(2026, 10, 15))).toEqual({ median: 0, months: 0 });
  });
});

describe('bilan hebdomadaire', () => {
  const names = new Map([
    ['c1', 'Transport'],
    ['c2', 'Loisirs'],
  ]);
  const transactions = [
    tx({ id: 'a', type: 'income', amount: 200_000, occurred_on: '2026-11-03' }),
    tx({ id: 'b', category_id: 'c1', amount: 50_000, occurred_on: '2026-11-03' }),
    tx({ id: 'c', category_id: 'c2', amount: 30_000, occurred_on: '2026-11-04' }),
    tx({ id: 'd', type: 'income', amount: 100_000, occurred_on: '2026-10-28' }),
    tx({ id: 'e', category_id: 'c1', amount: 80_000, occurred_on: '2026-10-29' }),
  ];
  const review = weeklyReview(transactions, names, new Date(2026, 10, 4, 12));

  it('compare la semaine en cours à la précédente', () => {
    expect(review.from).toBe('2026-11-02');
    expect(review.to).toBe('2026-11-04');
    expect(review.income).toBe(200_000);
    expect(review.expenses).toBe(80_000);
    expect(review.saved).toBe(120_000);
    expect(review.previousSaved).toBe(20_000);
    expect(review.change).toBe(100_000);
  });

  it('identifie la catégorie la plus lourde de la semaine', () => {
    expect(review.topCategory).toEqual({ name: 'Transport', amount: 50_000 });
  });

  it('n’annonce aucune variation sans semaine précédente', () => {
    const fresh = weeklyReview(
      [tx({ type: 'income', amount: 10_000, occurred_on: '2026-11-03' })],
      names,
      new Date(2026, 10, 4, 12)
    );
    expect(fresh.change).toBeNull();
  });
});

describe('prochaine action utile', () => {
  const base = {
    onboarded: true,
    transactionCount: 12,
    monthIncome: 250_000,
    monthExpenses: 196_000,
    savingsRate: 0.216,
    goalRate: 0.2,
    emergencySaved: 400_000,
    emergencyTarget: 1_176_000,
    coverage: 0.1,
    activeGoals: 2,
  };

  it('demande de terminer l’onboarding avant tout', () => {
    expect(nextAction({ ...base, onboarded: false }).key).toBe('onboarding');
  });

  it('propose la première saisie quand la base est vide', () => {
    expect(nextAction({ ...base, transactionCount: 0 }).key).toBe('first-transaction');
  });

  it('signale un budget dépassé', () => {
    expect(nextAction({ ...base, monthExpenses: 300_000 }).key).toBe('over-budget');
  });

  it('priorise le fonds d’urgence sur le taux d’épargne', () => {
    expect(nextAction({ ...base, savingsRate: 0.05 }).key).toBe('emergency');
  });

  it('passe à l’objectif de taux quand le fonds est complet', () => {
    expect(
      nextAction({ ...base, emergencySaved: 1_200_000, savingsRate: 0.1 }).key
    ).toBe('rate');
  });

  it('propose un objectif quand il n’en existe aucun', () => {
    expect(
      nextAction({
        ...base,
        emergencySaved: 1_200_000,
        savingsRate: 0.25,
        activeGoals: 0,
      }).key
    ).toBe('no-goal');
  });

  it('termine sur une trajectoire positive', () => {
    expect(
      nextAction({
        ...base,
        emergencySaved: 1_200_000,
        savingsRate: 0.25,
        coverage: 0.4,
      }).key
    ).toBe('on-track');
  });

  it('donne toujours une action, quelle que soit la situation', () => {
    const action = nextAction({ ...base, emergencySaved: 0, emergencyTarget: 0 });
    expect(action.title.length).toBeGreaterThan(0);
    expect(action.cta.to.startsWith('/')).toBe(true);
  });
});

describe('objectifs', () => {
  it('borne la progression entre 0 et 1', () => {
    expect(goalProgress(50_000, 100_000)).toBe(0.5);
    expect(goalProgress(150_000, 100_000)).toBe(1);
    expect(goalProgress(-10, 100_000)).toBe(0);
  });

  it('renvoie 0 pour une cible nulle', () => {
    expect(goalProgress(10_000, 0)).toBe(0);
  });
});

describe('dettes et patrimoine net', () => {
  const debts: Debt[] = [
    debt({ balance: 400_000, monthly_payment: 40_000 }),
    debt({ balance: 100_000, monthly_payment: 10_000 }),
    debt({ direction: 'owed_to_me', title: 'Prêt à un ami', balance: 75_000 }),
  ];

  it('additionne seulement les mensualités des dettes que je dois', () => {
    expect(debtMonthlyTotal(debts)).toBe(50_000);
  });

  it('ignore la mensualité conservée d’une dette soldée', () => {
    expect(debtMonthlyTotal([debt({ balance: 0, monthly_payment: 50_000 })])).toBe(0);
  });

  it('sépare le solde dû des créances', () => {
    expect(debtBalanceTotal(debts)).toBe(500_000);
    expect(receivableTotal(debts)).toBe(75_000);
  });

  it('patrimoine net = assets + créances − dettes', () => {
    expect(netWorth(1_000_000, debts)).toBe(575_000);
  });

  it('peut être négatif quand les dettes dépassent les assets', () => {
    expect(netWorth(100_000, debts)).toBe(-325_000);
  });

  it('déduit les mensualités de l’épargne du mois courant', () => {
    const now = new Date(2026, 4, 15);
    const rows = [tx({ occurred_on: '2026-05-02', amount: 250_000, type: 'income' })];
    const summaries = monthlySummaries(
      rows,
      new Map(),
      { income: 250_000, needs: 100_000, debtPayments: 50_000 },
      2,
      now
    );
    const current = summaries[summaries.length - 1];
    expect(current.debtPayments).toBe(50_000);
    expect(current.savings).toBe(100_000);
  });

  it('laisse les mois passés sans remboursement automatique', () => {
    const now = new Date(2026, 4, 15);
    const rows = [tx({ occurred_on: '2026-04-02', amount: 250_000, type: 'income' })];
    const summaries = monthlySummaries(
      rows,
      new Map(),
      { income: 0, needs: 0, debtPayments: 50_000 },
      2,
      now
    );
    expect(summaries[0].debtPayments).toBe(0);
    expect(summaries[0].savings).toBe(250_000);
  });

  it('le remboursement réel remplace le forfait quand il est plus élevé', () => {
    const now = new Date(2026, 4, 15);
    const rows = [
      tx({ occurred_on: '2026-05-10', amount: 60_000, debt_id: 'd1' }),
      tx({ occurred_on: '2026-05-02', amount: 250_000, type: 'income' }),
    ];
    const summaries = monthlySummaries(
      rows,
      new Map(),
      { income: 250_000, needs: 100_000, debtPayments: 50_000 },
      1,
      now
    );
    expect(summaries[0].debtPayments).toBe(60_000);
    expect(summaries[0].savings).toBe(90_000);
  });

  it('compte un versement d’objectif rattaché à une dette comme remboursement', () => {
    const now = new Date(2026, 4, 15);
    const rows = [
      tx({ occurred_on: '2026-05-10', amount: 20_000, debt_id: 'd1', goal_id: 'g1' }),
      tx({ occurred_on: '2026-05-02', amount: 250_000, type: 'income' }),
    ];
    const summaries = monthlySummaries(
      rows,
      new Map(),
      { income: 250_000, needs: 100_000, debtPayments: 0 },
      1,
      now
    );
    expect(summaries[0].debtPayments).toBe(20_000);
    expect(summaries[0].savingsOut).toBe(0);
  });
});

describe('coût du crédit et ordre de remboursement', () => {
  it('cumule les versements et retire les reprises d’épargne', () => {
    const movements = [
      { id: 's1', user_id: 'u', kind: 'set_aside' as const, amount: 50_000, occurred_on: '2026-11-02', note: null, created_at: '' },
      { id: 's2', user_id: 'u', kind: 'set_aside' as const, amount: 30_000, occurred_on: '2026-12-02', note: null, created_at: '' },
      { id: 's3', user_id: 'u', kind: 'withdraw' as const, amount: 20_000, occurred_on: '2026-12-05', note: null, created_at: '' },
    ];

    expect(savingsLedger(movements, new Date(2026, 11, 15))).toEqual({ pot: 60_000, monthNet: 10_000 });
  });

  it('ne descend jamais sous zéro si une reprise dépasse les versements', () => {
    const movements = [
      { id: 's1', user_id: 'u', kind: 'set_aside' as const, amount: 10_000, occurred_on: '2026-12-02', note: null, created_at: '' },
      { id: 's2', user_id: 'u', kind: 'withdraw' as const, amount: 15_000, occurred_on: '2026-12-03', note: null, created_at: '' },
    ];
    expect(savingsLedger(movements, new Date(2026, 11, 15)).pot).toBe(0);
  });

  it('signale un mois où les dépenses et dettes dépassent les revenus', () => {
    expect(monthlyCashflow(100_000, 80_000, 30_000)).toBe(-10_000);
    expect(monthlyCashflow(100_000, 60_000, 20_000)).toBe(20_000);
  });

  it('additionne le pot libre, le fonds d’urgence et les objectifs en cours', () => {
    const goals = [
      { current_amount: 30_000, archived: false },
      { current_amount: 99_000, archived: true },
    ];
    expect(savingsTotal(50_000, 120_000, goals)).toBe(200_000);
  });

  it('calcule la durée et les intérêts d’un crédit amortissable', () => {
    const plan = debtRepaymentPlan(400_000, 50_000, 12);
    expect(plan?.months).toBe(9);
    expect(plan?.totalInterest).toBe(50_000);
  });

  it('sans intérêts, la durée est le quotient du solde', () => {
    expect(debtRepaymentPlan(100_000, 25_000, 0)).toEqual({ months: 4, totalInterest: 0 });
  });

  it('signale une mensualité qui ne couvre pas les intérêts', () => {
    expect(debtRepaymentPlan(400_000, 3_000, 12)).toBeNull();
  });

  it('une mensualité plus élevée réduit la durée et les intérêts', () => {
    const base = debtRepaymentPlan(400_000, 50_000, 12)!;
    const faster = debtRepaymentPlan(400_000, 55_000, 12)!;
    expect(faster.months).toBeLessThan(base.months);
    expect(faster.totalInterest).toBeLessThan(base.totalInterest);
  });

  it('ordonne en avalanche par taux décroissant', () => {
    const debts = [
      debt({ title: 'Petit', balance: 100_000, interest_rate: 3 }),
      debt({ title: 'Cher', balance: 500_000, interest_rate: 18 }),
      debt({ title: 'Moyen', balance: 300_000, interest_rate: 9 }),
    ];
    expect(debtPayoffOrder(debts, 'avalanche').map((item) => item.title)).toEqual([
      'Cher',
      'Moyen',
      'Petit',
    ]);
  });

  it('ordonne en boule de neige par plus petit solde', () => {
    const debts = [
      debt({ title: 'Petit', balance: 100_000, interest_rate: 3 }),
      debt({ title: 'Cher', balance: 500_000, interest_rate: 18 }),
      debt({ title: 'Moyen', balance: 300_000, interest_rate: 9 }),
    ];
    expect(debtPayoffOrder(debts, 'snowball').map((item) => item.title)).toEqual([
      'Petit',
      'Moyen',
      'Cher',
    ]);
  });

  it('mesure le poids des mensualités dans le revenu', () => {
    expect(debtToIncomeRatio(75_000, 250_000)).toBeCloseTo(0.3, 10);
    expect(debtToIncomeRatio(75_000, 0)).toBe(0);
  });

  it('reconstitue le patrimoine net mois par mois', () => {
    const now = new Date(2026, 4, 15);
    const debts = [debt({ balance: 50_000 })];
    const rows = [tx({ occurred_on: '2026-05-10', amount: 10_000, debt_id: 'd1' })];
    const history = netWorthHistory(rows, debts, 100_000, 2, now);
    expect(history[1].value).toBe(50_000);
    expect(history[0].value).toBe(40_000);
  });
});

describe('épargne confirmée et clôture', () => {
  const now = new Date(2026, 11, 7);
  const movement = (patch: Partial<SavingsMovement>): SavingsMovement => ({
    id: `s-${Math.random()}`,
    user_id: 'u',
    kind: 'set_aside',
    amount: 10_000,
    occurred_on: '2026-11-01',
    note: null,
    created_at: '',
    ...patch,
  });

  it('ne compte pas comme acquise la mise de côté des 30 derniers jours', () => {
    const result = confirmedSavings(
      100_000,
      [
        movement({ amount: 20_000, occurred_on: '2026-11-01' }), // > 30 jours
        movement({ amount: 30_000, occurred_on: '2026-12-01' }), // récent
      ],
      now
    );
    expect(result.recent).toBe(30_000);
    expect(result.confirmed).toBe(70_000);
  });

  it('ignore les reprises dans le calcul du récent', () => {
    const result = confirmedSavings(
      100_000,
      [movement({ kind: 'withdraw', amount: 40_000, occurred_on: '2026-12-05' })],
      now
    );
    expect(result.recent).toBe(0);
    expect(result.confirmed).toBe(100_000);
  });

  it('clôture un mois une fois le suivant commencé', () => {
    expect(isMonthClosed('2026-11', now)).toBe(true);
    expect(isMonthClosed('2026-12', now)).toBe(false);
  });
});

describe('reste à vivre et lissage des revenus', () => {
  it('divise le reste du mois par les jours restants', () => {
    const runway = cashRunway(
      { income: 600_000, spent: 400_000, outflows: 100_000 },
      new Date(2026, 11, 7)
    );
    expect(runway.remaining).toBe(100_000);
    expect(runway.daysLeft).toBe(25);
    expect(runway.perDay).toBe(4_000);
    expect(runway.horizon).toBe('2026-12-31');
  });

  it('peut être négatif quand le mois est dépassé', () => {
    const runway = cashRunway(
      { income: 100_000, spent: 150_000, outflows: 0 },
      new Date(2026, 11, 7)
    );
    expect(runway.remaining).toBe(-50_000);
  });

  it('vit sur la médiane des mois complets et mesure l’excédent', () => {
    const summary = (month: string, income: number) =>
      ({ month, income } as Parameters<typeof incomeSmoothing>[0][number]);
    const smoothing = incomeSmoothing(
      [
        summary('2026-09', 500_000),
        summary('2026-10', 700_000),
        summary('2026-11', 600_000),
        summary('2026-12', 900_000),
      ],
      new Date(2026, 11, 7)
    );
    expect(smoothing.baseline).toBe(600_000);
    expect(smoothing.months).toBe(3);
    expect(smoothing.excess).toBe(300_000);
    expect(smoothing.balance).toBe(300_000);
  });

  it('projette le prochain revenu mensuel au-delà d’aujourd’hui', () => {
    const income = tx({
      type: 'income',
      amount: 450_000,
      occurred_on: '2026-12-01',
      recurrence: 'monthly',
    });
    expect(nextIncomeDate([income], new Date(2026, 11, 7))).toBe('2027-01-01');
    expect(nextIncomeDate([], new Date(2026, 11, 7))).toBeNull();
  });

  it('arrête le reste à vivre au prochain revenu quand il est connu', () => {
    const runway = cashRunway(
      { income: 600_000, spent: 400_000, outflows: 100_000 },
      new Date(2026, 11, 7),
      '2026-12-20'
    );
    expect(runway.untilNextIncome).toBe(true);
    expect(runway.horizon).toBe('2026-12-20');
    expect(runway.daysLeft).toBe(14);
    expect(runway.perDay).toBeCloseTo(100_000 / 14, 2);
  });

  it('ne dépasse pas l’échéance quand le prochain revenu est déjà passé', () => {
    const runway = cashRunway(
      { income: 0, spent: 0, outflows: 0 },
      new Date(2026, 11, 7),
      '2026-12-01'
    );
    expect(runway.untilNextIncome).toBe(false);
    expect(runway.horizon).toBe('2026-12-31');
  });

  it('renvoie zéro sans mois complet de référence', () => {
    const smoothing = incomeSmoothing(
      [{ month: '2026-12', income: 400_000 } as Parameters<typeof incomeSmoothing>[0][number]],
      new Date(2026, 11, 7)
    );
    expect(smoothing.baseline).toBe(0);
    expect(smoothing.excess).toBe(0);
  });
});

describe('enveloppe de lissage et clôtures', () => {
  const movement = (patch: Partial<SavingsMovement>): SavingsMovement => ({
    id: `m-${Math.random()}`,
    user_id: 'u',
    kind: 'set_aside',
    amount: 10_000,
    occurred_on: '2026-10-05',
    note: null,
    target_kind: 'smoothing',
    created_at: '',
    ...patch,
  });

  it('mesure ce qui reste dans l’enveloppe après les reprises', () => {
    const envelope = smoothingEnvelope(
      [
        movement({ amount: 40_000, occurred_on: '2026-10-05' }),
        movement({ kind: 'withdraw', amount: 15_000, occurred_on: '2026-11-10' }),
        movement({ amount: 20_000, occurred_on: '2026-12-03' }),
        movement({ amount: 99_000, target_kind: 'goal' }),
      ],
      new Date(2026, 11, 7)
    );
    expect(envelope).toMatchObject({
      saved: 60_000,
      used: 15_000,
      balance: 45_000,
      savedThisMonth: 20_000,
      usedThisMonth: 0,
    });
    const withUse = smoothingEnvelope(
      [movement({ kind: 'withdraw', amount: 8_000, occurred_on: '2026-12-06' })],
      new Date(2026, 11, 7)
    );
    expect(withUse.usedThisMonth).toBe(8_000);
  });

  it('compte la série de mois clos sans trou', () => {
    const series = monthClosureSeries(
      [{ month_key: '2026-09' }, { month_key: '2026-10' }, { month_key: '2026-11' }],
      new Date(2026, 11, 7)
    );
    expect(series.streak).toBe(3);
    expect(series.lastMonth).toBe('2026-11');
    expect(series.pendingMonth).toBeNull();
  });

  it('signale le dernier mois complet encore ouvert', () => {
    const series = monthClosureSeries([{ month_key: '2026-10' }], new Date(2027, 0, 5));
    expect(series.pendingMonth).toBe('2026-12');
    expect(series.streak).toBe(1);
  });

  it('recule d’un mois en passant l’année', () => {
    expect(previousMonthKey('2026-01')).toBe('2025-12');
    expect(previousMonthKey('2026-12')).toBe('2026-11');
  });
});
