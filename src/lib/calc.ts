import type {
  Allocation,
  Debt,
  Goal,
  MonthClosure,
  MonthSummary,
  NeedsBreakdown,
  NextAction,
  RecurringNeed,
  SavingsMovement,
  Transaction,
  WeeklyReview,
} from './types';

export const num = (value: unknown): number => {
  const parsed = typeof value === 'string' ? Number.parseFloat(value) : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Épargne = revenus − besoins courants (jamais négative dans l'affichage). */
export function savings(revenue: number, needs: number): number {
  return Math.max(0, revenue - needs);
}

/** Taux d'épargne = épargne ÷ revenus. */
export function savingsRate(revenue: number, needs: number): number {
  if (revenue <= 0) return 0;
  return savings(revenue, needs) / revenue;
}

/** Besoin récurrent mensuel = montant × jours par mois, ou montant mensuel direct. */
export function recurringNeedMonthly(need: RecurringNeed | null | undefined): number {
  if (!need) return 0;
  const amount = Math.max(0, num(need.unitAmount));
  if (need.basis === 'month') return amount;
  return amount * Math.max(0, num(need.days));
}

/** Total des besoins courants à partir du détail saisi (transport, alimentation, logement). */
export function needsBreakdownTotal(breakdown: NeedsBreakdown | null | undefined): number {
  if (!breakdown) return 0;
  const housing = breakdown.housing;
  return (
    recurringNeedMonthly(breakdown.transport) +
    recurringNeedMonthly(breakdown.food) +
    Math.max(0, num(housing?.rent)) +
    Math.max(0, num(housing?.bills)) +
    Math.max(0, num(housing?.other))
  );
}

/** Versement par poche = épargne × pourcentage / 100. */
export function pocketAmounts(savingsAmount: number, allocation: Allocation) {
  return {
    subsistence: (savingsAmount * num(allocation.pct_subsistence)) / 100,
    assets: (savingsAmount * num(allocation.pct_assets)) / 100,
    protection: (savingsAmount * num(allocation.pct_protection)) / 100,
  };
}

/** Total des mensualités des dettes que je dois (engagement récurrent). */
export function debtMonthlyTotal(debts: Debt[]): number {
  return debts
    // Une dette soldée garde sa mensualité en base pour pouvoir redevenir active
    // si un remboursement est supprimé, mais elle ne pèse plus sur la marge.
    .filter((debt) => debt.direction === 'owed_by_me' && num(debt.balance) > 0)
    .reduce((sum, debt) => sum + Math.max(0, num(debt.monthly_payment)), 0);
}

/** Solde restant dû sur mes dettes. */
export function debtBalanceTotal(debts: Debt[]): number {
  return debts
    .filter((debt) => debt.direction === 'owed_by_me')
    .reduce((sum, debt) => sum + Math.max(0, num(debt.balance)), 0);
}

/** Total des créances : ce qu'on me doit encore. */
export function receivableTotal(debts: Debt[]): number {
  return debts
    .filter((debt) => debt.direction === 'owed_to_me')
    .reduce((sum, debt) => sum + Math.max(0, num(debt.balance)), 0);
}

/** Part du revenu absorbée par les mensualités de dette (0 sans revenu). */
export function debtToIncomeRatio(monthlyDebt: number, income: number): number {
  if (income <= 0) return 0;
  return Math.max(0, num(monthlyDebt)) / income;
}

export interface RepaymentPlan {
  months: number;
  totalInterest: number;
}

/**
 * Durée et intérêts restants d'un crédit à mensualité constante.
 * Formule d'amortissement : n = −ln(1 − r·B/M) / ln(1 + r).
 * Null si la mensualité ne couvre pas les intérêts du mois.
 */
export function debtRepaymentPlan(
  balance: number,
  monthlyPayment: number,
  annualRate: number | null
): RepaymentPlan | null {
  const b = Math.max(0, num(balance));
  const m = Math.max(0, num(monthlyPayment));
  if (b === 0) return { months: 0, totalInterest: 0 };
  if (m <= 0) return null;
  const r = Math.max(0, num(annualRate)) / 1200;
  if (r === 0) {
    const months = Math.ceil(b / m);
    return { months, totalInterest: 0 };
  }
  if (m <= b * r) return null;
  const months = Math.ceil(-Math.log(1 - (r * b) / m) / Math.log(1 + r));
  return { months, totalInterest: round2(Math.max(0, months * m - b)) };
}

/** Ordre de remboursement : avalanche (taux) ou boule de neige (petit solde). */
export function debtPayoffOrder(debts: Debt[], strategy: 'avalanche' | 'snowball'): Debt[] {
  const active = debts.filter(
    (debt) => debt.direction === 'owed_by_me' && num(debt.balance) > 0
  );
  return [...active].sort((a, b) => {
    if (strategy === 'avalanche') {
      return num(b.interest_rate) - num(a.interest_rate) || num(a.balance) - num(b.balance);
    }
    return num(a.balance) - num(b.balance) || num(b.interest_rate) - num(a.interest_rate);
  });
}

/** Patrimoine net = assets + créances − dettes. Peut être négatif. */
export function netWorth(assetsValue: number, debts: Debt[]): number {
  return round2(
    Math.max(0, num(assetsValue)) + receivableTotal(debts) - debtBalanceTotal(debts)
  );
}

/**
 * Patrimoine net reconstitué mois par mois : solde actuel des dettes auquel on
 * rajoute les remboursements postérieurs au mois considéré. Les assets et les
 * créances sont pris à leur valeur actuelle (pas d'historique de valorisation).
 */
export function netWorthHistory(
  transactions: Transaction[],
  debts: Debt[],
  assetsValue: number,
  monthsBack = 12,
  now = new Date()
): Array<{ month: string; value: number }> {
  const buckets: string[] = [];
  for (let i = monthsBack - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const repayments = new Map<string, number>(buckets.map((key) => [key, 0]));
  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.debt_id) continue;
    const key = tx.occurred_on.slice(0, 7);
    if (!repayments.has(key)) continue;
    repayments.set(key, (repayments.get(key) ?? 0) + num(tx.amount));
  }

  const base = Math.max(0, num(assetsValue)) + receivableTotal(debts);
  const currentDebt = debtBalanceTotal(debts);
  let futureRepayments = 0;
  const values = new Array<number>(buckets.length);
  for (let i = buckets.length - 1; i >= 0; i -= 1) {
    values[i] = round2(base - (currentDebt + futureRepayments));
    futureRepayments += repayments.get(buckets[i]) ?? 0;
  }
  return buckets.map((month, index) => ({ month, value: values[index] }));
}

/** Cible du fonds d'urgence = besoins du mois × mois d'urgence. */
export function emergencyTarget(monthlyNeeds: number, months: number): number {
  return Math.max(0, monthlyNeeds) * Math.max(1, months);
}

export function monthsToEmergencyFund(
  target: number,
  alreadySaved: number,
  monthlyProtection: number
): number | null {
  const missing = Math.max(0, target - alreadySaved);
  if (missing === 0) return 0;
  if (monthlyProtection <= 0) return null;
  return Math.ceil(missing / monthlyProtection);
}

/** Capital de liberté = besoins mensuels × 12 × 25 (règle des 4 %). */
export function freedomCapital(monthlyNeeds: number): number {
  return Math.max(0, monthlyNeeds) * 12 * 25;
}

/** Revenu passif mensuel = capital × 0,04 / 12. */
export function passiveIncome(capital: number): number {
  return (capital * 0.04) / 12;
}

/** Part des besoins couverts = revenu passif ÷ besoins mensuels. */
export function needsCovered(capital: number, monthlyNeeds: number): number {
  if (monthlyNeeds <= 0) return 0;
  return passiveIncome(capital) / monthlyNeeds;
}

export interface ProjectionInput {
  startCapital: number;
  monthlyContribution: number;
  annualReturn: number; // en pourcentage, 2 à 15
  months: number;
}

/** capital(n) = capital × (1 + i) + versement, avec i = rendement / 1200. */
export function projectCapital({
  startCapital,
  monthlyContribution,
  annualReturn,
  months,
}: ProjectionInput): number {
  const i = annualReturn / 1200;
  let capital = Math.max(0, startCapital);
  for (let m = 0; m < months; m += 1) {
    capital = capital * (1 + i) + Math.max(0, monthlyContribution);
  }
  return capital;
}

/** Série mensuelle de croissance pour la courbe. */
export function projectionSeries(input: ProjectionInput): number[] {
  const i = input.annualReturn / 1200;
  let capital = Math.max(0, input.startCapital);
  const series = [capital];
  for (let m = 0; m < input.months; m += 1) {
    capital = capital * (1 + i) + Math.max(0, input.monthlyContribution);
    series.push(capital);
  }
  return series;
}

/** Nombre de mois avant que le capital atteigne la cible (null si hors horizon). */
export function monthsToFreedom(
  startCapital: number,
  monthlyContribution: number,
  annualReturn: number,
  target: number,
  horizonMonths = 40 * 12
): number | null {
  if (target <= 0) return 0;
  const i = annualReturn / 1200;
  let capital = Math.max(0, startCapital);
  if (capital >= target) return 0;
  if (monthlyContribution <= 0 && i <= 0) return null;
  for (let m = 1; m <= horizonMonths; m += 1) {
    capital = capital * (1 + i) + Math.max(0, monthlyContribution);
    if (capital >= target) return m;
  }
  return null;
}

/** Nombre de mois avant que le revenu passif couvre 100 % des besoins. */
export function monthsToCoverNeeds(
  startCapital: number,
  monthlyContribution: number,
  annualReturn: number,
  monthlyNeeds: number
): number | null {
  return monthsToFreedom(
    startCapital,
    monthlyContribution,
    annualReturn,
    freedomCapital(monthlyNeeds)
  );
}

/** Découpe les transactions en synthèses mensuelles (12 derniers mois). */
export function monthlySummaries(
  transactions: Transaction[],
  categoryKinds: Map<string, 'need' | 'want' | null>,
  fallback: { income: number; needs: number; debtPayments?: number },
  monthsBack = 12,
  now = new Date()
): MonthSummary[] {
  const currentKey = currentMonthKey(now);
  const fallbackIncome = Math.max(0, num(fallback.income));
  const fallbackNeeds = Math.max(0, num(fallback.needs));
  const fallbackDebt = Math.max(0, num(fallback.debtPayments));

  // On enregistre d'abord les montants réellement saisis, mois par mois.
  const recorded = new Map<
    string,
    {
      income: number;
      needs: number;
      wants: number;
      other: number;
      savingsOut: number;
      debt: number;
    }
  >();
  const buckets: string[] = [];
  for (let i = monthsBack - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    buckets.push(key);
    recorded.set(key, { income: 0, needs: 0, wants: 0, other: 0, savingsOut: 0, debt: 0 });
  }
  for (const tx of transactions) {
    const key = tx.occurred_on.slice(0, 7);
    const bucket = recorded.get(key);
    if (!bucket) continue;
    const amount = num(tx.amount);
    if (tx.type === 'income') {
      bucket.income += amount;
    } else if (tx.debt_id) {
      // Remboursement de dette : sort de l'épargne, compté à part. Testé avant
      // l'objectif : un versement sur un objectif rattaché à une dette
      // rembourse bien la dette.
      bucket.debt += amount;
    } else if (tx.goal_id) {
      // Versement sur objectif : sort de l'épargne, sans gonfler les besoins.
      bucket.savingsOut += amount;
    } else {
      const kind = tx.category_id ? categoryKinds.get(tx.category_id) : null;
      if (kind === 'need') bucket.needs += amount;
      else if (kind === 'want') bucket.wants += amount;
      // Dépense sans catégorie : elle sort quand même du compte, donc de l'épargne.
      else bucket.other += amount;
    }
  }

  return buckets.map((key) => {
    const r = recorded.get(key)!;
    const isCurrent = key === currentKey;
    const incomeEstimated = isCurrent && r.income <= 0 ? fallbackIncome : 0;
    const income = r.income > 0 ? r.income : isCurrent ? fallbackIncome : 0;
    // Dès qu'une dépense est saisie, seules les dépenses réelles comptent : on
    // n'invente plus un plancher de besoins qui gonflerait l'épargne affichée.
    // Les moyennes d'inscription ne servent que si rien n'est encore saisi.
    const recordedSpending = r.needs + r.wants + r.other;
    const hasRecordedSpending = recordedSpending > 0;
    const spentEstimated = isCurrent && !hasRecordedSpending ? fallbackNeeds : 0;
    const needs = hasRecordedSpending || !isCurrent ? r.needs : fallbackNeeds;
    const spent = hasRecordedSpending || !isCurrent ? recordedSpending : fallbackNeeds;
    // Remboursements de dettes : le remboursement réel remplace le forfait
    // dès qu'il est supérieur, sinon la mensualité prévue reste l'engagement
    // du mois. Les mois passés ne comptent que le réel enregistré.
    const debtPayments = isCurrent ? Math.max(r.debt, fallbackDebt) : r.debt;
    // L'épargne, c'est ce qui reste une fois tout le reste payé. Les versements
    // sur objectifs en font partie : c'est de l'argent mis de côté, pas dépensé.
    const savingsAmount = Math.max(0, income - spent - debtPayments);
    return {
      month: key,
      income,
      needs,
      wants: r.wants,
      savings: savingsAmount,
      savingsOut: r.savingsOut,
      debtPayments,
      incomeEstimated,
      spent,
      spentEstimated,
    };
  });
}

export const currentMonthKey = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

export interface SavingsLedger {
  /** Argent réellement mis de côté aujourd'hui (versements − reprises). */
  pot: number;
  /** Net mis de côté ce mois-ci ; négatif quand l'épargne a été reprise. */
  monthNet: number;
}

/**
 * Solde du pot d'épargne et mouvement net du mois. On ne peut pas avoir un pot
 * négatif : une reprise supérieure aux versements est une saisie à corriger.
 */
export function savingsLedger(movements: SavingsMovement[], now = new Date()): SavingsLedger {
  const monthKey = currentMonthKey(now);
  let pot = 0;
  let monthNet = 0;
  for (const movement of movements) {
    const signed = (movement.kind === 'withdraw' ? -1 : 1) * num(movement.amount);
    pot += signed;
    if (movement.occurred_on.slice(0, 7) === monthKey) monthNet += signed;
  }
  return { pot: Math.max(0, round2(pot)), monthNet: round2(monthNet) };
}

/** Reste du mois : négatif quand les dépenses dépassent les revenus. */
export function monthlyCashflow(income: number, spent: number, debtPayments: number): number {
  return round2(num(income) - num(spent) - num(debtPayments));
}

/** Épargne totale : pot libre + fonds d'urgence + objectifs en cours. */
export function savingsTotal(
  pot: number,
  emergency: number,
  goals: Pick<Goal, 'current_amount' | 'archived'>[]
): number {
  const goalsSaved = goals.reduce(
    (sum, goal) => sum + (goal.archived ? 0 : num(goal.current_amount)),
    0
  );
  return round2(num(pot) + num(emergency) + goalsSaved);
}

/** Un mois est clos dès que le mois suivant a commencé. */
export function isMonthClosed(monthKey: string, now = new Date()): boolean {
  return monthKey < currentMonthKey(now);
}

export interface ConfirmedSavings {
  total: number;
  /** Mis de côté il y a moins de 30 jours : trop récent pour être acquis. */
  recent: number;
  /** Argent qui tenait déjà il y a 30 jours. */
  confirmed: number;
  days: number;
}

/**
 * Épargne confirmée : le stock d'épargne moins ce qui a été mis de côté dans les
 * 30 derniers jours. C'est le test de survie : de l'argent encore là un mois
 * après être sorti du budget est vraiment épargné.
 */
export function confirmedSavings(
  total: number,
  movements: SavingsMovement[],
  now = new Date(),
  days = 30
): ConfirmedSavings {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const cutoffISO = isoDay(cutoff);
  let recent = 0;
  for (const movement of movements) {
    if (movement.kind !== 'set_aside') continue;
    if (movement.occurred_on.slice(0, 10) > cutoffISO) recent += num(movement.amount);
  }
  const stock = Math.max(0, round2(num(total)));
  return {
    total: stock,
    recent: round2(recent),
    confirmed: round2(Math.max(0, stock - recent)),
    days,
  };
}

export interface Runway {
  /** Ce qu'il reste à dépenser d'ici le prochain revenu (ou la fin du mois). */
  remaining: number;
  daysLeft: number;
  perDay: number;
  horizon: string;
  /** Vrai quand l'horizon est la prochaine entrée d'argent, pas la fin du mois. */
  untilNextIncome: boolean;
}

/**
 * Reste à vivre : revenus du mois moins ce qui est déjà sorti (dépenses,
 * remboursements, versements) rapporté aux jours qui restent jusqu'au prochain
 * revenu attendu, ou à la fin du mois quand aucune date n'est connue.
 */
export function cashRunway(
  input: { income: number; spent: number; outflows: number },
  now = new Date(),
  nextIncome: string | null = null
): Runway {
  const remaining = round2(num(input.income) - num(input.spent) - num(input.outflows));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let target = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  let untilNextIncome = false;
  if (nextIncome) {
    const next = new Date(`${nextIncome}T00:00:00`);
    if (!Number.isNaN(next.getTime()) && next.getTime() > today.getTime()) {
      target = next;
      untilNextIncome = true;
    }
  }
  const daysLeft = Math.max(
    1,
    Math.round((target.getTime() - today.getTime()) / 86_400_000) + 1
  );
  return {
    remaining,
    daysLeft,
    perDay: round2(remaining / daysLeft),
    horizon: isoDay(target),
    untilNextIncome,
  };
}

/**
 * Date du prochain revenu récurrent attendu. On projette chaque revenu mensuel
 * à partir de sa dernière occurrence jusqu'à dépasser aujourd'hui, et on garde
 * la plus proche : c'est la prochaine entrée d'argent.
 */
export function nextIncomeDate(
  transactions: Transaction[],
  now = new Date()
): string | null {
  const today = isoDay(now);
  let next: string | null = null;
  for (const tx of transactions) {
    if (tx.type !== 'income' || tx.recurrence !== 'monthly') continue;
    const day = tx.occurred_on.slice(0, 10);
    if (day > today) continue;
    const [year, month, date] = day.split('-').map(Number);
    for (let step = 1; step <= 24; step += 1) {
      const projection = isoDay(new Date(year, month - 1 + step, date));
      if (projection > today) {
        if (!next || projection < next) next = projection;
        break;
      }
    }
  }
  return next;
}

export interface IncomeSmoothing {
  /** Médiane des mois complets : le revenu sur lequel on peut compter. */
  baseline: number;
  months: number;
  /** Revenu du mois au-dessus de la base : à ne pas dépenser. */
  excess: number;
  /** Cumul des écarts au-dessus de la base : le coussin des mois creux. */
  balance: number;
}

/**
 * Lissage des revenus irréguliers : on vit sur la médiane des mois complets, et
 * les mois au-dessus d'elle alimentent un coussin pour les mois creux.
 */
export function incomeSmoothing(
  summaries: MonthSummary[],
  now = new Date(),
  monthsBack = 3
): IncomeSmoothing {
  const currentKey = currentMonthKey(now);
  const complete = summaries
    .filter((item) => item.month < currentKey)
    .slice(-Math.max(1, monthsBack));
  const values = complete
    .map((item) => num(item.income))
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const baseline =
    values.length === 0
      ? 0
      : round2(
          values.length % 2 === 0
            ? (values[middle - 1] + values[middle]) / 2
            : values[middle]
        );
  const current = summaries.find((item) => item.month === currentKey);
  const currentIncome = num(current?.income);
  const excess = baseline > 0 ? round2(Math.max(0, currentIncome - baseline)) : 0;
  const balance = baseline > 0
    ? round2(
        Math.max(
          0,
          summaries.reduce(
            (sum, item) =>
              sum + (num(item.income) > 0 ? num(item.income) - baseline : 0),
            0
          )
        )
      )
    : 0;
  return { baseline, months: values.length, excess, balance };
}

export interface SmoothingEnvelope {
  /** Ce qui reste dans l'enveloppe pour les mois creux. */
  balance: number;
  saved: number;
  used: number;
  /** Déjà alimentée ce mois-ci. */
  savedThisMonth: number;
  /** Déjà reprise ce mois-ci pour un mois creux. */
  usedThisMonth: number;
}

/**
 * Enveloppe de lissage : un vrai compartiment d'épargne, alimenté les bons mois
 * et repris les mois creux. Il fait partie du pot, mais il est fléché.
 */
export function smoothingEnvelope(
  movements: SavingsMovement[],
  now = new Date()
): SmoothingEnvelope {
  const monthKey = currentMonthKey(now);
  let saved = 0;
  let used = 0;
  let savedThisMonth = 0;
  let usedThisMonth = 0;
  for (const movement of movements) {
    if (movement.target_kind !== 'smoothing') continue;
    const amount = num(movement.amount);
    if (movement.kind === 'withdraw') {
      used += amount;
      if (movement.occurred_on.slice(0, 7) === monthKey) usedThisMonth += amount;
      continue;
    }
    saved += amount;
    if (movement.occurred_on.slice(0, 7) === monthKey) savedThisMonth += amount;
  }
  return {
    balance: round2(Math.max(0, saved - used)),
    saved: round2(saved),
    used: round2(used),
    savedThisMonth: round2(savedThisMonth),
    usedThisMonth: round2(usedThisMonth),
  };
}

export const previousMonthKey = (key: string): string => {
  const [year, month] = key.split('-').map(Number);
  const date = new Date(year, month - 2, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

export interface ClosureSeries {
  /** Mois clos, du plus ancien au plus récent. */
  months: string[];
  /** Mois consécutifs clos d'affilée jusqu'au dernier. */
  streak: number;
  lastMonth: string | null;
  /** Dernier mois complet qui attend encore son rituel de clôture. */
  pendingMonth: string | null;
}

/**
 * Série des clôtures : un mois clos une fois ne bouge plus, et la série ne
 * compte que les mois qui se suivent sans trou.
 */
export function monthClosureSeries(
  closures: Pick<MonthClosure, 'month_key'>[],
  now = new Date()
): ClosureSeries {
  const months = [...new Set(closures.map((closure) => closure.month_key))].sort();
  const closed = new Set(months);
  const lastMonth = months.length > 0 ? months[months.length - 1] : null;
  let streak = 0;
  if (lastMonth) {
    let cursor = lastMonth;
    while (closed.has(cursor)) {
      streak += 1;
      cursor = previousMonthKey(cursor);
    }
  }
  const latestComplete = previousMonthKey(currentMonthKey(now));
  return {
    months,
    streak,
    lastMonth,
    pendingMonth: closed.has(latestComplete) ? null : latestComplete,
  };
}

export const monthLabel = (key: string): string => {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1)
    .toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
    .replace(/^./, (c) => c.toUpperCase());
};

export const shortMonthLabel = (key: string): string => {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('fr-FR', { month: 'short' });
};

/* ------------------------------------------------------------- Revenus irréguliers */

/**
 * Base de calcul des revenus variables : médiane des mois complets qui ont
 * porté au moins un revenu. Un mois sans revenu n'écrase pas la médiane,
 * contrairement à une moyenne qui la tirerait vers zéro.
 */
export function incomeMedian(
  transactions: Transaction[],
  monthsBack = 3,
  now = new Date()
): { median: number; months: number } {
  const keys: string[] = [];
  for (let i = 1; i <= monthsBack; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const totals = new Map<string, number>(keys.map((key) => [key, 0]));
  for (const tx of transactions) {
    if (tx.type !== 'income') continue;
    const key = tx.occurred_on.slice(0, 7);
    if (!totals.has(key)) continue;
    totals.set(key, (totals.get(key) ?? 0) + num(tx.amount));
  }
  const values = [...totals.values()].filter((value) => value > 0).sort((a, b) => a - b);
  if (values.length === 0) return { median: 0, months: 0 };
  const middle = Math.floor(values.length / 2);
  const median =
    values.length % 2 === 0 ? (values[middle - 1] + values[middle]) / 2 : values[middle];
  return { median: round2(median), months: values.length };
}

/* ------------------------------------------------------------------ Bilan hebdo */

const isoDay = (date: Date): string => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

/** Lundi de la semaine contenant `now`. */
export function weekStart(now = new Date()): Date {
  const day = now.getDay(); // 0 = dimanche
  const offset = day === 0 ? 6 : day - 1;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
}

/**
 * Bilan de la semaine en cours, comparé à la semaine précédente.
 * Les dépenses comptent ici toutes les sorties, besoins comme envies.
 */
export function weeklyReview(
  transactions: Transaction[],
  categoryNames: Map<string, string>,
  now = new Date()
): WeeklyReview {
  const start = weekStart(now);
  const previousStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7);
  const from = isoDay(start);
  const to = isoDay(now);
  const previousFrom = isoDay(previousStart);

  let income = 0;
  let expenses = 0;
  let previousSaved = 0;
  let previousIncome = 0;
  let previousExpenses = 0;
  const byCategory = new Map<string, number>();

  for (const tx of transactions) {
    const day = tx.occurred_on.slice(0, 10);
    const amount = num(tx.amount);
    const inCurrent = day >= from && day <= to;
    const inPrevious = day >= previousFrom && day < from;
    if (!inCurrent && !inPrevious) continue;
    if (tx.type === 'income') {
      if (inCurrent) income += amount;
      else previousIncome += amount;
      continue;
    }
    if (inCurrent) {
      expenses += amount;
      const name = (tx.category_id ? categoryNames.get(tx.category_id) : null) ?? 'Sans catégorie';
      byCategory.set(name, (byCategory.get(name) ?? 0) + amount);
    } else {
      previousExpenses += amount;
    }
  }

  previousSaved = savings(previousIncome, previousExpenses);
  const saved = savings(income, expenses);
  const hadPrevious = previousIncome > 0 || previousExpenses > 0;
  const top = [...byCategory.entries()].sort((a, b) => b[1] - a[1])[0];

  return {
    from,
    to,
    income: round2(income),
    expenses: round2(expenses),
    saved: round2(saved),
    previousSaved: round2(previousSaved),
    change: hadPrevious ? round2(saved - previousSaved) : null,
    topCategory: top ? { name: top[0], amount: round2(top[1]) } : null,
  };
}

/* ------------------------------------------------- Prochaine action utile (coach) */

export interface NextActionInput {
  onboarded: boolean;
  transactionCount: number;
  monthIncome: number;
  monthExpenses: number;
  savingsRate: number;
  goalRate: number;
  emergencySaved: number;
  emergencyTarget: number;
  coverage: number;
  activeGoals: number;
}

/**
 * Une seule action à la fois, choisie par la règle la plus prioritaire.
 * Aucune IA : le même état donne toujours la même recommandation.
 */
export function nextAction(input: NextActionInput): NextAction {
  if (!input.onboarded) {
    return {
      key: 'onboarding',
      tone: 'neutral',
      title: 'Termine ton estimation',
      body: "Trois minutes pour que Libre connaisse tes revenus et tes besoins réels.",
      cta: { label: 'Continuer', to: '/onboarding' },
    };
  }
  if (input.transactionCount === 0) {
    return {
      key: 'first-transaction',
      tone: 'neutral',
      title: 'Note ta première dépense',
      body: 'Dès la première saisie, ton épargne devient réelle au lieu d’être une estimation.',
      cta: { label: 'Ajouter', to: '/epargner' },
    };
  }
  if (input.monthIncome <= 0) {
    return {
      key: 'no-income',
      tone: 'neutral',
      title: 'Ajoute ton revenu du mois',
      body: 'Sans revenu enregistré, Libre ne peut pas calculer ton taux d’épargne.',
      cta: { label: 'Saisir un revenu', to: '/epargner' },
    };
  }
  if (input.monthExpenses > input.monthIncome) {
    return {
      key: 'over-budget',
      tone: 'danger',
      title: 'Tes dépenses dépassent tes revenus',
      body: 'Commence par réduire un besoin récurrent de 10 % : c’est le levier le plus rapide.',
      cta: { label: 'Voir le détail', to: '/epargner' },
    };
  }
  if (input.emergencySaved < input.emergencyTarget) {
    const missing = input.emergencyTarget - input.emergencySaved;
    return {
      key: 'emergency',
      tone: 'warning',
      title: 'Complète ton fonds d’urgence',
      body: `Il manque ${Math.round(missing).toLocaleString('fr-FR')} pour atteindre ton coussin de sécurité.`,
      cta: { label: 'Verser', to: '/investir' },
    };
  }
  if (input.savingsRate < input.goalRate) {
    const points = Math.round((input.goalRate - input.savingsRate) * 100);
    return {
      key: 'rate',
      tone: 'warning',
      title: 'Il te manque ' + points + ' points',
      body: 'Chaque point gagné sur ton taux d’épargne rapproche ta liberté d’un mois.',
      cta: { label: 'Ajuster', to: '/epargner' },
    };
  }
  if (input.activeGoals === 0) {
    return {
      key: 'no-goal',
      tone: 'neutral',
      title: 'Ouvre un objectif',
      body: 'Un fonds, un projet, une formation : un objectif chiffré donne une raison à ton épargne.',
      cta: { label: 'Créer un objectif', to: '/epargner' },
    };
  }
  if (input.coverage < 0.25) {
    return {
      key: 'assets',
      tone: 'neutral',
      title: 'Fais travailler ton épargne',
      body: 'Tes assets couvrent moins d’un quart de tes besoins. Ajoute une source de revenu.',
      cta: { label: 'Ajouter un asset', to: '/investir' },
    };
  }
  return {
    key: 'on-track',
    tone: 'positive',
    title: 'Tu es sur la bonne trajectoire',
    body: 'Continue à verser chaque mois et vérifie ton horizon dans le simulateur.',
    cta: { label: 'Voir mon horizon', to: '/liberte' },
  };
}

/** Progression d'un objectif, entre 0 et 1. */
export function goalProgress(current: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(1, num(current) / target));
}

export interface CoachMessage {
  tone: 'danger' | 'warning' | 'neutral' | 'positive';
  title: string;
  body: string;
}

/** Message de coaching selon le taux d'épargne. */
export function coachMessage(
  revenue: number,
  needs: number,
  rate: number,
  goalPct = 20,
  provisional = false
): CoachMessage {
  if (revenue > 0 && needs > revenue) {
    return {
      tone: 'danger',
      title: 'Tes besoins dépassent tes revenus',
      body: "Ce mois-ci, tu dépenses plus que tu ne gagnes. Commence par un besoin à réduire de 10 % avant d'ajouter une envie.",
    };
  }
  if (revenue === 0) {
    return {
      tone: 'neutral',
      title: 'Ajoute tes premiers revenus',
      body: 'Dès que tu enregistres un revenu et une dépense, Libre calcule ton épargne réelle.',
    };
  }
  if (rate <= 0) {
    return {
      tone: 'danger',
      title: 'Aucune épargne ce mois-ci',
      body: 'Tes revenus couvrent tout juste tes besoins. Mets de côté une petite somme dès la prochaine paie, même 1 000 FCFA.',
    };
  }
  if (rate < 0.1) {
    return {
      tone: 'warning',
      title: 'Tu épargnes moins de 10 %',
      body: 'Un bon début. Vise 10 % en réduisant un besoin récurrent, puis 20 % sans changer ton niveau de vie.',
    };
  }
  if (rate < goalPct / 100) {
    return {
      tone: 'neutral',
      title: "Tu approches de l'objectif",
      body: `Tu es à ${Math.round(rate * 100)} %. Chaque point gagné rapproche ta liberté. Continue sur cette lancée.`,
    };
  }
  // Mois en cours : la projection peut encore bouger, on ne félicite pas.
  if (provisional) {
    return {
      tone: 'neutral',
      title: 'Objectif en bonne voie · provisoire',
      body: `Tu es à ${Math.round(rate * 100)} % sur les chiffres saisis pour l'instant. Le mois n'est pas fini : le verdict tombera à la clôture, une fois tout payé.`,
    };
  }
  return {
    tone: 'positive',
    title: 'Objectif atteint, bravo',
    body: "Ton taux d'épargne dépasse ton objectif sur un mois clos. Oriente cette épargne vers des assets pour qu'elle travaille pour toi.",
  };
}
