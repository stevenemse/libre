import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Pencil,
  Plus,
  Receipt,
  Target,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  useAddGoal,
  useAddSavings,
  useCategorizeTransactions,
  useCloseMonth,
  useCollectReceivable,
  useContributeGoal,
  useDeleteDebt,
  useDeleteGoal,
  useDeleteSaving,
  useDeleteTransaction,
  useMoveSavings,
  useMoveSavingsBack,
  useRepayDebt,
  useRestoreTransaction,
  useSaveDebt,
  useWorkspace,
} from '../lib/queries';
import { useTxSheet } from '../components/AppShell';
import {
  Alert,
  CoachNote,
  EmptyState,
  FieldError,
  IconCircle,
  ProgressBar,
  SectionTitle,
  Sheet,
  cn,
} from '../components/ui';
import { currencyLabel, formatAmount, formatDate, formatPercent, todayISO } from '../lib/format';
import {
  coachMessage,
  confirmedSavings,
  currentMonthKey,
  debtBalanceTotal,
  debtMonthlyTotal,
  debtPayoffOrder,
  debtRepaymentPlan,
  debtToIncomeRatio,
  goalProgress,
  isMonthClosed,
  monthClosureSeries,
  monthLabel,
  monthlyCashflow,
  monthlySummaries,
  netWorth,
  netWorthHistory,
  num,
  receivableTotal,
  savingsRate,
  savingsLedger,
  savingsTotal,
  shortMonthLabel,
} from '../lib/calc';
import { categoryIcon } from '../lib/icons';
import { suggestCategoryId, uncategorizedExpenses } from '../lib/categorize';
import {
  applyDebtPayment,
  debtCounterparties,
  findDebtByCounterparty,
  normalizeCounterparty,
} from '../lib/debts';
import { debtBosses } from '../lib/game';
import { TransactionSheet } from '../components/TransactionSheet';
import type { Debt, Goal, SavingsMovement, Transaction, TxType } from '../lib/types';

const POCKET_LABEL: Record<string, string> = {
  subsistence: 'Subsistance',
  assets: 'Assets',
  protection: 'Protection',
};

const INCOME_KIND_LABEL: Record<string, string> = {
  fixed: 'fixe',
  variable: 'variable',
  one_off: 'ponctuel',
};

function HistoryChart({
  data,
  currency,
}: {
  data: Array<{ month: string; savings: number; income: number }>;
  currency: string;
}) {
  const width = 640;
  const height = 190;
  const paddingX = 8;
  const paddingTop = 18;
  const paddingBottom = 26;
  const max = Math.max(1, ...data.map((item) => item.savings));
  const slot = (width - paddingX * 2) / data.length;
  const barWidth = Math.min(28, slot * 0.55);
  const plotHeight = height - paddingTop - paddingBottom;

  return (
    <figure className="mt-4">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[190px] w-full"
        role="img"
        aria-label={`Épargne des 12 derniers mois. ${data
          .map((item) => `${shortMonthLabel(item.month)} : ${formatAmount(item.savings, currency)}`)
          .join(', ')}`}
      >
        <line
          x1={paddingX}
          x2={width - paddingX}
          y1={height - paddingBottom}
          y2={height - paddingBottom}
          className="stroke-line"
          strokeWidth={1}
        />
        {data.map((item, index) => {
          const x = paddingX + slot * index + (slot - barWidth) / 2;
          const barHeight = Math.max(item.savings > 0 ? 4 : 2, (item.savings / max) * plotHeight);
          const isCurrent = index === data.length - 1;
          return (
            <g key={item.month}>
              <rect
                x={x}
                y={height - paddingBottom - barHeight}
                width={barWidth}
                height={barHeight}
                rx={barWidth / 2}
                fill={isCurrent ? '#A8FF00' : 'rgba(168,255,0,0.28)'}
              >
                <title>{`${monthLabel(item.month)} : ${formatAmount(item.savings, currency)} ${currencyLabel(currency)}`}</title>
              </rect>
              <text
                x={x + barWidth / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize="11"
                fill="rgba(139,151,167,0.9)"
                fontFamily="Urbanist, system-ui, sans-serif"
              >
                {shortMonthLabel(item.month).replace('.', '')}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="sr-only">
        Épargne mensuelle sur 12 mois. Le mois en cours est mis en évidence en vert citron.
      </figcaption>
    </figure>
  );
}

function NetWorthChart({
  data,
  currency,
}: {
  data: Array<{ month: string; value: number }>;
  currency: string;
}) {
  const width = 640;
  const height = 170;
  const padding = { top: 16, right: 10, bottom: 24, left: 10 };
  const max = Math.max(1, ...data.map((item) => item.value));
  const min = Math.min(0, ...data.map((item) => item.value));
  const span = max - min || 1;
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const x = (index: number) =>
    padding.left + (data.length === 1 ? 0 : (index / (data.length - 1)) * plotW);
  const y = (value: number) => padding.top + plotH - ((value - min) / span) * plotH;
  const line = data.map((item, index) => `${x(index).toFixed(1)},${y(item.value).toFixed(1)}`);
  const zeroY = y(0);

  return (
    <figure className="mt-4">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[170px] w-full"
        role="img"
        aria-label={`Patrimoine net des 12 derniers mois. ${data
          .map((item) => `${shortMonthLabel(item.month)} : ${formatAmount(item.value, currency)}`)
          .join(', ')}`}
      >
        <line
          x1={padding.left}
          x2={width - padding.right}
          y1={zeroY}
          y2={zeroY}
          className="stroke-line"
          strokeDasharray="4 4"
        />
        <path
          d={`M ${line.join(' L ')}`}
          fill="none"
          stroke="#A8FF00"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
        {data.map((item, index) => (
          <text
            key={item.month}
            x={x(index)}
            y={height - 8}
            textAnchor="middle"
            fontSize="10"
            fill="rgba(139,151,167,0.9)"
            fontFamily="Urbanist, system-ui, sans-serif"
          >
            {shortMonthLabel(item.month).replace('.', '')}
          </text>
        ))}
      </svg>
      <figcaption className="sr-only">
        Patrimoine net mensuel sur 12 mois : assets et créances actuels moins le solde de dette
        reconstitué à la fin de chaque mois.
      </figcaption>
    </figure>
  );
}

export default function Save() {
  const { userId } = useAuth();
  const { data } = useWorkspace(userId);
  const { open: openTx } = useTxSheet();
  const deleteTransaction = useDeleteTransaction(userId);
  const restoreTransaction = useRestoreTransaction(userId);
  const addGoal = useAddGoal(userId);
  const contributeGoal = useContributeGoal(userId);
  const deleteGoal = useDeleteGoal(userId);
  const saveDebt = useSaveDebt(userId);
  const deleteDebt = useDeleteDebt(userId);
  const repayDebt = useRepayDebt(userId);
  const addSavings = useAddSavings(userId);
  const deleteSaving = useDeleteSaving(userId);
  const moveSavings = useMoveSavings(userId);
  const moveSavingsBack = useMoveSavingsBack(userId);
  const collectReceivable = useCollectReceivable(userId);
  const closeMonth = useCloseMonth(userId);
  const categorize = useCategorizeTransactions(userId);
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalDate, setGoalDate] = useState('');
  const [goalPocket, setGoalPocket] = useState<Goal['pocket']>(null);
  const [goalDebt, setGoalDebt] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);
  const [funding, setFunding] = useState<Goal | null>(null);
  const [fundAmount, setFundAmount] = useState('');
  const [fundSource, setFundSource] = useState<'new' | 'pot'>('new');
  const [fundError, setFundError] = useState<string | null>(null);
  const [month, setMonth] = useState(currentMonthKey());
  const [filter, setFilter] = useState<'all' | TxType>('all');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [editingOpen, setEditingOpen] = useState(false);
  const [deleted, setDeleted] = useState<Transaction | null>(null);

  const [debtOpen, setDebtOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<Debt | null>(null);
  const [debtTitle, setDebtTitle] = useState('');
  const [debtDirection, setDebtDirection] = useState<Debt['direction']>('owed_by_me');
  const [debtCounterparty, setDebtCounterparty] = useState('');
  const [debtBalance, setDebtBalance] = useState('');
  const [debtMonthly, setDebtMonthly] = useState('');
  const [debtRate, setDebtRate] = useState('');
  const [debtError, setDebtError] = useState<string | null>(null);
  const [repaying, setRepaying] = useState<Debt | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayError, setRepayError] = useState<string | null>(null);
  const [repayDate, setRepayDate] = useState(todayISO());
  const [payoffStrategy, setPayoffStrategy] = useState<'avalanche' | 'snowball'>('avalanche');
  const [savingOpen, setSavingOpen] = useState(false);
  const [savingKind, setSavingKind] = useState<SavingsMovement['kind']>('set_aside');
  const [savingAmount, setSavingAmount] = useState('');
  const [savingDate, setSavingDate] = useState(todayISO());
  const [savingNote, setSavingNote] = useState('');
  const [savingError, setSavingError] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState('emergency');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState(todayISO());
  const [transferError, setTransferError] = useState<string | null>(null);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverTarget, setRecoverTarget] = useState('emergency');
  const [recoverAmount, setRecoverAmount] = useState('');
  const [recoverDate, setRecoverDate] = useState(todayISO());
  const [recoverError, setRecoverError] = useState<string | null>(null);
  const [collecting, setCollecting] = useState<Debt | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectDate, setCollectDate] = useState(todayISO());
  const [collectError, setCollectError] = useState<string | null>(null);

  const counterparties = useMemo(
    () => debtCounterparties(data?.debts ?? [], debtDirection),
    [data?.debts, debtDirection]
  );
  const mergeTarget = useMemo(
    () =>
      editingDebt
        ? undefined
        : findDebtByCounterparty(data?.debts ?? [], debtDirection, debtCounterparty),
    [data?.debts, debtDirection, debtCounterparty, editingDebt]
  );
  const bossById = useMemo(
    () =>
      new Map(
        debtBosses(data?.debts ?? [], data?.transactions ?? []).map((boss) => [boss.id, boss])
      ),
    [data?.debts, data?.transactions]
  );

  // Suppression réversible : le temps de lire le message, on peut annuler.
  useEffect(() => {
    if (!deleted) return;
    const timer = window.setTimeout(() => setDeleted(null), 6000);
    return () => window.clearTimeout(timer);
  }, [deleted]);

  const removeTransaction = (tx: Transaction) => {
    deleteTransaction.mutate(tx);
    setDeleted(tx);
  };

  const derived = useMemo(() => {
    if (!data) return null;
    const kinds = new Map<string, 'need' | 'want' | null>(
      data.categories.map((category) => [category.id, category.kind])
    );
    const debtMonthly = debtMonthlyTotal(data.debts);
    const summaries = monthlySummaries(
      data.transactions,
      kinds,
      {
        income: num(data.profile.avg_income),
        needs: num(data.profile.avg_needs),
        debtPayments: debtMonthly,
      },
      12
    );
    const hasMonth = summaries.some((item) => item.month === month);
    const selected = summaries.find((item) => item.month === month) ?? {
      month,
      income: 0,
      needs: 0,
      wants: 0,
      savings: 0,
      savingsOut: 0,
      debtPayments: 0,
      incomeEstimated: 0,
      spent: 0,
      spentEstimated: 0,
    };
    const monthTransactions = data.transactions
      .filter((tx) => tx.occurred_on.slice(0, 7) === month)
      .filter((tx) => (filter === 'all' ? true : tx.type === filter))
      .sort((a, b) => (a.occurred_on < b.occurred_on ? 1 : -1));
    const assetsValue = data.assets.reduce((sum, asset) => sum + num(asset.value), 0);
    const ledger = savingsLedger(data.savings ?? []);
    return {
      summaries,
      selected,
      hasMonth,
      monthTransactions,
      debtMonthly,
      debtBalance: debtBalanceTotal(data.debts),
      receivable: receivableTotal(data.debts),
      assetsValue,
      savingsPot: ledger.pot,
      savingsMonthNet: ledger.monthNet,
      savingsRecent: (data.savings ?? []).slice(0, 6),
      emergencySaved: num(data.emergency.amount_saved),
      goalsSaved: data.goals.reduce((sum, goal) => sum + num(goal.current_amount), 0),
      savingsTotal: savingsTotal(ledger.pot, data.emergency.amount_saved, data.goals),
      netAssets: netWorth(assetsValue, data.debts),
      netWorthHistory: netWorthHistory(data.transactions, data.debts, assetsValue),
      confirmed: confirmedSavings(
        savingsTotal(ledger.pot, num(data.emergency.amount_saved), data.goals),
        data.savings ?? []
      ),
      monthClosed: isMonthClosed(month),
    };
  }, [data, month, filter]);

  if (!data || !derived) return null;

  const currency = data.profile.currency;
  const goalRate = num(data.profile.savings_rate_goal) / 100;
  const rate = savingsRate(
    derived.selected.income,
    derived.selected.spent + derived.selected.debtPayments
  );
  const coach = coachMessage(
    derived.selected.income,
    derived.selected.spent,
    rate,
    num(data.profile.savings_rate_goal),
    !derived.monthClosed
  );
  const overBudget = derived.selected.spent > derived.selected.income && derived.selected.income > 0;
  const months = [...derived.summaries].reverse();
  const incomeForRatio =
    derived.selected.income > 0 ? derived.selected.income : num(data.profile.avg_income);
  const debtRatio = debtToIncomeRatio(derived.debtMonthly, incomeForRatio);
  const activeDebts = data.debts.filter((debt) => !debt.archived);
  const archivedDebts = data.debts.filter((debt) => debt.archived);
  const archivedLoans = archivedDebts.filter((debt) => debt.direction === 'owed_by_me').length;
  const archivedReceivables = archivedDebts.length - archivedLoans;
  const archivedTitle =
    archivedLoans > 0 && archivedReceivables > 0
      ? 'Archivées'
      : archivedReceivables > 0
        ? 'Créances encaissées'
        : 'Dettes soldées';
  const orderedDebts = debtPayoffOrder(activeDebts, payoffStrategy);
  const cashflow = monthlyCashflow(
    derived.selected.income,
    derived.selected.spent,
    derived.selected.debtPayments
  );

  const recoverGoal = data.goals.find((goal) => goal.id === recoverTarget) ?? null;
  const goalAvailable = recoverGoal ? num(recoverGoal.current_amount) : 0;

  const closureSeries = monthClosureSeries(data.closures ?? []);
  const closuresByMonth = [...(data.closures ?? [])].sort((a, b) =>
    a.month_key.localeCompare(b.month_key)
  );
  const latestClosure = closuresByMonth[closuresByMonth.length - 1] ?? null;
  const previousClosure =
    closuresByMonth.length > 1 ? closuresByMonth[closuresByMonth.length - 2] : null;
  const closureDelta =
    latestClosure && previousClosure
      ? num(latestClosure.savings) - num(previousClosure.savings)
      : null;
  const uncategorized = uncategorizedExpenses(derived.monthTransactions, month);
  const suggestions = uncategorized
    .map((tx) => ({ id: tx.id, categoryId: suggestCategoryId(tx.note, data.categories) }))
    .filter((item): item is { id: string; categoryId: string } => Boolean(item.categoryId));

  const parseAmount = (value: string) =>
    Number.parseFloat(value.replace(/\s/g, '').replace(',', '.')) || 0;

  const repayPreview = repaying
    ? applyDebtPayment(num(repaying.balance), parseAmount(repayAmount))
    : null;

  const submitGoal = async (event: React.FormEvent) => {
    event.preventDefault();
    setGoalError(null);
    const target = parseAmount(goalTarget);
    if (!goalName.trim()) {
      setGoalError('Donne un nom à ton objectif.');
      return;
    }
    if (target <= 0) {
      setGoalError('Indique un montant cible supérieur à zéro.');
      return;
    }
    try {
      await addGoal.mutateAsync({
        name: goalName.trim(),
        target_amount: target,
        target_date: goalDate || null,
        pocket: goalPocket,
        debt_id: goalDebt || null,
        monthly_contribution: 0,
      });
      setGoalOpen(false);
      setGoalName('');
      setGoalTarget('');
      setGoalDate('');
      setGoalPocket(null);
      setGoalDebt('');
    } catch (err) {
      setGoalError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    }
  };

  const openDebt = (debt: Debt | null) => {
    setEditingDebt(debt);
    setDebtTitle(debt?.title ?? '');
    setDebtDirection(debt?.direction ?? 'owed_by_me');
    setDebtCounterparty(debt?.counterparty ?? '');
    setDebtBalance(debt ? String(num(debt.balance)) : '');
    setDebtMonthly(debt ? String(num(debt.monthly_payment)) : '');
    setDebtRate(debt?.interest_rate != null ? String(num(debt.interest_rate)) : '');
    setDebtError(null);
    setDebtOpen(true);
  };

  const submitDebt = async (event: React.FormEvent) => {
    event.preventDefault();
    setDebtError(null);
    const balance = parseAmount(debtBalance);
    const monthly = parseAmount(debtMonthly);
    const title = mergeTarget ? mergeTarget.title : debtTitle.trim();
    if (!title) {
      setDebtError('Donne un nom à cette dette ou créance.');
      return;
    }
    if (balance <= 0 && monthly <= 0) {
      setDebtError('Indique au moins un solde restant ou une mensualité.');
      return;
    }
    try {
      await saveDebt.mutateAsync({
        id: editingDebt?.id,
        title,
        direction: debtDirection,
        counterparty: debtCounterparty.trim() || null,
        balance: Math.max(0, balance),
        monthly_payment: Math.max(0, monthly),
        interest_rate: debtRate.trim() ? Math.max(0, parseAmount(debtRate)) : null,
        due_date: editingDebt?.due_date ?? null,
      });
      setDebtOpen(false);
      setEditingDebt(null);
    } catch (err) {
      setDebtError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    }
  };

  const submitRepay = async (event: React.FormEvent) => {
    event.preventDefault();
    setRepayError(null);
    if (!repaying) return;
    const amount = parseAmount(repayAmount);
    const balance = num(repaying.balance);
    if (amount <= 0) {
      setRepayError('Saisis un montant supérieur à zéro.');
      return;
    }
    if (balance <= 0) {
      setRepayError('Cette dette est déjà soldée.');
      return;
    }
    try {
      await repayDebt.mutateAsync({
        id: repaying.id,
        amount: Math.min(amount, balance),
        occurred_on: repayDate || todayISO(),
      });
      setRepaying(null);
      setRepayAmount('');
      setRepayDate(todayISO());
    } catch (err) {
      setRepayError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    }
  };

  const submitSaving = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingError(null);
    const amount = parseAmount(savingAmount);
    if (amount <= 0) {
      setSavingError('Saisis un montant supérieur à zéro.');
      return;
    }
    if (savingKind === 'withdraw' && amount > derived.savingsPot) {
      setSavingError(
        `Ton épargne disponible est de ${formatAmount(derived.savingsPot, currency)}.`
      );
      return;
    }
    try {
      await addSavings.mutateAsync({
        kind: savingKind,
        amount,
        occurred_on: savingDate || todayISO(),
        note: savingNote,
      });
      setSavingOpen(false);
      setSavingAmount('');
      setSavingNote('');
    } catch (err) {
      setSavingError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    }
  };

  const submitTransfer = async (event: React.FormEvent) => {
    event.preventDefault();
    setTransferError(null);
    const amount = parseAmount(transferAmount);
    if (amount <= 0) {
      setTransferError('Saisis un montant supérieur à zéro.');
      return;
    }
    if (amount > derived.savingsPot) {
      setTransferError(
        `Ton pot libre est de ${formatAmount(derived.savingsPot, currency)}.`
      );
      return;
    }
    try {
      await moveSavings.mutateAsync({
        targetKind: transferTarget === 'emergency' ? 'emergency' : 'goal',
        targetId: transferTarget === 'emergency' ? null : transferTarget,
        amount,
        occurredOn: transferDate || todayISO(),
      });
      setTransferOpen(false);
      setTransferAmount('');
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : 'Transfert impossible.');
    }
  };

  const submitFund = async (event: React.FormEvent) => {
    event.preventDefault();
    setFundError(null);
    const amount = parseAmount(fundAmount);
    if (!funding) return;
    if (amount <= 0) {
      setFundError('Saisis un montant supérieur à zéro.');
      return;
    }
    if (fundSource === 'pot' && amount > derived.savingsPot) {
      setFundError(`Ton pot libre est de ${formatAmount(derived.savingsPot, currency)}.`);
      return;
    }
    try {
      // Un seul geste, deux sources : de l'argent neuf (il sort du reste à vivre)
      // ou de l'argent déjà mis de côté (il change juste de compartiment).
      if (fundSource === 'pot') {
        await moveSavings.mutateAsync({
          targetKind: 'goal',
          targetId: funding.id,
          amount,
          occurredOn: todayISO(),
        });
      } else {
        await contributeGoal.mutateAsync({ id: funding.id, amount });
      }
      setFunding(null);
      setFundAmount('');
    } catch (err) {
      setFundError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    }
  };

  const submitRecover = async (event: React.FormEvent) => {
    event.preventDefault();
    setRecoverError(null);
    const amount = parseAmount(recoverAmount);
    if (amount <= 0) {
      setRecoverError('Saisis un montant supérieur à zéro.');
      return;
    }
    const available = recoverTarget === 'emergency' ? derived.emergencySaved : goalAvailable;
    if (amount > available) {
      setRecoverError(`Il n'y a que ${formatAmount(available, currency)} sur ce compartiment.`);
      return;
    }
    try {
      await moveSavingsBack.mutateAsync({
        targetKind: recoverTarget === 'emergency' ? 'emergency' : 'goal',
        targetId: recoverTarget === 'emergency' ? null : recoverTarget,
        amount,
        occurredOn: recoverDate || todayISO(),
      });
      setRecoverOpen(false);
      setRecoverAmount('');
    } catch (err) {
      setRecoverError(err instanceof Error ? err.message : 'Transfert impossible.');
    }
  };

  const submitCollect = async (event: React.FormEvent) => {
    event.preventDefault();
    setCollectError(null);
    if (!collecting) return;
    const amount = parseAmount(collectAmount);
    const balance = num(collecting.balance);
    if (amount <= 0) {
      setCollectError('Saisis un montant supérieur à zéro.');
      return;
    }
    try {
      await collectReceivable.mutateAsync({
        id: collecting.id,
        amount: Math.min(amount, balance),
        occurredOn: collectDate || todayISO(),
      });
      setCollecting(null);
      setCollectAmount('');
      setCollectDate(todayISO());
    } catch (err) {
      setCollectError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    }
  };

  return (
    <div className="fade-up space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label">Épargner</p>
          <h1 className="mt-1 text-[30px] leading-tight sm:text-[38px]">Ton épargne</h1>
        </div>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="month-select">
            Choisir un mois
          </label>
          <select
            id="month-select"
            className="field h-11 w-auto appearance-none pr-8 text-[13px]"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          >
            {months.map((item) => (
              <option key={item.month} value={item.month}>
                {monthLabel(item.month)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary h-11 px-4 text-[13px]"
            onClick={() => openTx('expense')}
          >
            <Plus size={16} strokeWidth={2} />
            Ajouter
          </button>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="card p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="label flex items-center gap-2">
                {monthLabel(month)}
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                    derived.monthClosed
                      ? 'bg-accent/12 text-accent-text'
                      : 'bg-slate2 text-mist'
                  )}
                >
                  {derived.monthClosed ? 'Mois clos' : 'Provisoire'}
                </span>
              </p>
              <p className="num mt-2 text-[38px] font-semibold leading-none">
                {formatAmount(derived.selected.savings, currency)}
                <span className="ml-2 text-[14px] font-medium text-mist">
                  {currencyLabel(currency)}
                </span>
              </p>
              <p className="mt-2 text-[13px] text-mist">
                {derived.selected.income > 0
                  ? `${formatPercent(rate)} de tes revenus, objectif ${Math.round(goalRate * 100)} %`
                  : 'Aucun revenu sur ce mois'}
              </p>
              {derived.monthClosed ? (
                <p className="mt-1 text-[12px] font-medium text-accent-text">
                  {rate >= goalRate ? 'Objectif atteint sur ce mois clos.' : 'Mois clos, écart définitif avec ton objectif.'}
                </p>
              ) : (
                <p className="mt-1 text-[12px] text-mist">
                  Verdict provisoire : le mois n'est pas terminé, tout peut encore bouger.
                </p>
              )}
            </div>
            <IconCircle icon={Wallet} tone="accent" />
          </div>

          <div className="mt-6">
            <ProgressBar
              value={goalRate > 0 ? rate / goalRate : 0}
              ariaLabel="Taux d'épargne par rapport à ton objectif"
            />
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Revenus', value: derived.selected.income },
              { label: 'Besoins', value: derived.selected.needs },
              { label: 'Envies', value: derived.selected.wants },
              { label: 'Remboursements', value: derived.selected.debtPayments },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl bg-slate2/70 p-3">
                <dt className="text-[12px] text-mist">{item.label}</dt>
                <dd className="num mt-1 text-[15px] font-semibold">
                  {formatAmount(item.value, currency)}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="card p-5 sm:p-6">
          <p className="label">Ton coach</p>
          <div className="mt-3">
            <CoachNote tone={coach.tone} title={coach.title}>
              {coach.body}
            </CoachNote>
          </div>
          {overBudget ? (
            <div className="mt-4">
              <Alert tone="danger" title="Besoins au-dessus des revenus">
                Réduis d'abord un besoin récurrent de 10 % : c'est le levier le plus rapide.
              </Alert>
            </div>
          ) : null}
          <p className="mt-4 text-[12px] leading-relaxed text-mist">
            Épargne = revenus − toutes tes dépenses (besoins et envies) − remboursements de dettes.
            Les versements sur objectifs ne la réduisent pas : c'est de l'argent déjà mis de côté.
          </p>
        </section>
      </div>

      <section className="card p-5 sm:p-6" aria-labelledby="closure-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="label">Clôture mensuelle</p>
            <h2 id="closure-title" className="mt-1 text-[18px]">
              {closureSeries.pendingMonth
                ? `Clore ${monthLabel(closureSeries.pendingMonth)}`
                : latestClosure
                  ? `${monthLabel(latestClosure.month_key)} est clos`
                  : 'Rien à clore pour le moment'}
            </h2>
            <p className="mt-1 max-w-[62ch] text-[13px] text-mist">
              {closureSeries.pendingMonth
                ? 'Le mois est terminé. Fige son résumé : il devient ton chiffre définitif, comparé au mois précédent.'
                : latestClosure
                  ? 'Ce résumé est figé : il ne bougera plus, même si une dépense oubliée est saisie plus tard.'
                  : 'Le mois en cours se clôturera de lui-même à la fin du mois.'}
            </p>
          </div>
          {closureSeries.pendingMonth ? (
            <button
              type="button"
              className="btn btn-primary h-11 text-[13px]"
              disabled={closeMonth.isPending}
              onClick={() => closeMonth.mutate(closureSeries.pendingMonth as string)}
            >
              <CheckCircle2 size={15} strokeWidth={2} /> Clôturer{' '}
              {monthLabel(closureSeries.pendingMonth)}
            </button>
          ) : latestClosure ? (
            <span className="pill">Clos le {formatDate(latestClosure.closed_at.slice(0, 10))}</span>
          ) : null}
        </div>
        {closeMonth.error ? (
          <p className="mt-2 text-[12px] text-coral-text">{closeMonth.error.message}</p>
        ) : null}
        {latestClosure ? (
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <dt className="label">Épargné</dt>
              <dd className="num mt-1 text-[17px] font-semibold">
                {formatAmount(num(latestClosure.savings), currency)}
              </dd>
            </div>
            <div>
              <dt className="label">Taux</dt>
              <dd className="num mt-1 text-[17px] font-semibold">
                {formatPercent(num(latestClosure.savings_rate))}
              </dd>
            </div>
            <div>
              <dt className="label">Revenus</dt>
              <dd className="num mt-1 text-[17px] font-semibold">
                {formatAmount(num(latestClosure.income), currency)}
              </dd>
            </div>
            <div>
              <dt className="label">Épargne confirmée</dt>
              <dd className="num mt-1 text-[17px] font-semibold">
                {formatAmount(num(latestClosure.confirmed_savings), currency)}
              </dd>
            </div>
          </dl>
        ) : null}
        {closureDelta !== null && previousClosure ? (
          <p className="mt-3 text-[12px] text-mist">
            <span className="font-semibold text-ink">
              {closureDelta >= 0 ? '+' : '−'}
              {formatAmount(Math.abs(closureDelta), currency)}
            </span>{' '}
            par rapport à {monthLabel(previousClosure.month_key)} (
            {formatAmount(num(previousClosure.savings), currency)} épargnés).
          </p>
        ) : null}
        {closuresByMonth.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            {closuresByMonth.slice(-6).map((closure) => (
              <span key={closure.month_key} className="pill">
                {shortMonthLabel(closure.month_key)} · {formatAmount(num(closure.savings), currency)}
              </span>
            ))}
            {closureSeries.streak >= 2 ? (
              <span className="pill">{closureSeries.streak} mois clos d’affilée</span>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="label">Ton épargne</p>
            <p className="num mt-2 text-[30px] font-semibold leading-none">
              {formatAmount(derived.savingsTotal, currency)}
              <span className="ml-2 text-[13px] font-medium text-mist">
                {currencyLabel(currency)}
              </span>
            </p>
            <p className="mt-1 text-[12px] text-mist">
              {derived.savingsMonthNet === 0
                ? 'Aucun versement ce mois'
                : `${derived.savingsMonthNet > 0 ? '+' : '−'}${formatAmount(
                    Math.abs(derived.savingsMonthNet),
                    currency
                  )} mis de côté ce mois`}
            </p>
            <p className="mt-2 text-[12px] text-mist">
              <span className="font-semibold text-snow">
                {formatAmount(derived.confirmed.confirmed, currency)} confirmés
              </span>{' '}
              — ce qui tenait déjà il y a {derived.confirmed.days} jours.{' '}
              {derived.confirmed.recent > 0
                ? `${formatAmount(derived.confirmed.recent, currency)} trop récents pour être acquis.`
                : 'Rien d’arrivé trop récemment.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary h-11 text-[13px]"
              onClick={() => {
                setSavingKind('set_aside');
                setSavingAmount('');
                setSavingNote('');
                setSavingDate(todayISO());
                setSavingError(null);
                setSavingOpen(true);
              }}
            >
              <Plus size={15} strokeWidth={2} /> Mettre de côté
            </button>
            {derived.savingsPot > 0 ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary h-11 text-[13px]"
                  onClick={() => {
                    setTransferTarget('emergency');
                    setTransferAmount('');
                    setTransferDate(todayISO());
                    setTransferError(null);
                    setTransferOpen(true);
                  }}
                >
                  Transférer
                </button>
                <button
                  type="button"
                  className="btn btn-secondary h-11 text-[13px]"
                  onClick={() => {
                    setSavingKind('withdraw');
                    setSavingAmount(
                      cashflow < 0 ? String(Math.min(-cashflow, derived.savingsPot)) : ''
                    );
                    setSavingNote('');
                    setSavingDate(todayISO());
                    setSavingError(null);
                    setSavingOpen(true);
                  }}
                >
                  Reprendre
                </button>
              </>
            ) : null}
            {derived.emergencySaved > 0 || derived.goalsSaved > 0 ? (
              <button
                type="button"
                className="btn btn-secondary h-11 text-[13px]"
                onClick={() => {
                  setRecoverTarget(
                    derived.emergencySaved > 0
                      ? 'emergency'
                      : (data.goals.find((goal) => num(goal.current_amount) > 0)?.id ?? 'emergency')
                  );
                  setRecoverAmount('');
                  setRecoverDate(todayISO());
                  setRecoverError(null);
                  setRecoverOpen(true);
                }}
              >
                Récupérer
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-4">
          <div className="flex h-2 overflow-hidden rounded-full bg-ink/10">
            {[
              { key: 'pot', value: derived.savingsPot, className: 'bg-lime' },
              { key: 'emergency', value: derived.emergencySaved, className: 'bg-ink/60' },
              { key: 'goals', value: derived.goalsSaved, className: 'bg-coral' },
            ].map((part) => (
              <div
                key={part.key}
                className={part.className}
                style={{
                  width:
                    derived.savingsTotal > 0
                      ? `${(part.value / derived.savingsTotal) * 100}%`
                      : '0%',
                }}
              />
            ))}
          </div>
          <ul className="mt-3 space-y-1.5 text-[13px]">
            <li className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-lime" aria-hidden="true" />
              <span className="flex-1 text-mist">Pot libre</span>
              <span className="num font-medium">
                {formatAmount(derived.savingsPot, currency)}
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-ink/60" aria-hidden="true" />
              <span className="flex-1 text-mist">Fonds d’urgence</span>
              <span className="num font-medium">
                {formatAmount(derived.emergencySaved, currency)}
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-coral" aria-hidden="true" />
              <span className="flex-1 text-mist">Objectifs</span>
              <span className="num font-medium">
                {formatAmount(derived.goalsSaved, currency)}
              </span>
            </li>
          </ul>
        </div>

        {cashflow < 0 ? (
          <div className="mt-4">
            <Alert
              tone="warning"
              title={`Il te manque ${formatAmount(-cashflow, currency)} ce mois-ci`}
            >
              Tes dépenses et tes remboursements dépassent tes revenus.{' '}
              {derived.savingsPot > 0
                ? `Ton épargne mise de côté (${formatAmount(
                    derived.savingsPot,
                    currency
                  )}) absorbe cet écart : reprends ${formatAmount(
                    Math.min(-cashflow, derived.savingsPot),
                    currency
                  )} pour que le mois reste juste.`
                : `Rien n'est encore mis de côté : ce mois est financé par autre chose (aide, crédit, vente).`}
            </Alert>
          </div>
        ) : null}

        {derived.savingsRecent.length > 0 ? (
          <ul className="mt-4 divide-y divide-line">
            {derived.savingsRecent.map((movement) => (
              <li key={movement.id} className="flex items-center gap-3 py-2 text-[13px]">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {movement.note ||
                      (movement.kind === 'withdraw' ? 'Reprise d’épargne' : 'Mis de côté')}
                  </p>
                  <p className="text-[12px] text-mist">{formatDate(movement.occurred_on)}</p>
                </div>
                <span className="num font-semibold">
                  {movement.kind === 'withdraw' ? '−' : '+'}
                  {formatAmount(num(movement.amount), currency)}
                </span>
                {movement.target_kind ? null : (
                  <button
                    type="button"
                    className="flex h-11 w-11 items-center justify-center rounded-full text-mist transition-colors hover:bg-coral/10 hover:text-coral-text"
                    aria-label={`Supprimer le mouvement du ${formatDate(movement.occurred_on)}`}
                    onClick={() => deleteSaving.mutate(movement.id)}
                  >
                    <Trash2 size={15} strokeWidth={1.75} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[12px] leading-relaxed text-mist">
            Mets de côté ce que tu ne dépenses pas : c'est ton épargne réelle, séparée de ce qui
            reste à vivre.
          </p>
        )}

        <p className="mt-4 border-t border-line pt-3 text-[12px] leading-relaxed text-mist">
          Tout cet argent est à toi : le pot libre sert aux imprévus du quotidien, le fonds d’urgence
          aux coups durs, les objectifs à un projet précis. Un transfert déplace l’argent d’un
          compartiment à l’autre sans le dupliquer, et reste inscrit dans l’historique.
        </p>
      </section>

      <section data-tour="goals">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[22px]">Objectifs</h2>
          <button
            type="button"
            className="btn btn-secondary h-11 text-[13px]"
            onClick={() => setGoalOpen(true)}
          >
            <Plus size={15} strokeWidth={2} />
            Nouvel objectif
          </button>
        </div>

        {data.goals.length === 0 ? (
          <EmptyState icon={Target} title="Aucun objectif pour l'instant">
            Un fonds, un projet, une formation : un objectif chiffré donne une raison à ton épargne.
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {data.goals.map((goal) => {
              const progress = goalProgress(num(goal.current_amount), num(goal.target_amount));
              const remaining = Math.max(0, num(goal.target_amount) - num(goal.current_amount));
              return (
                <li key={goal.id} className="card p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold">{goal.name}</p>
                      <p className="mt-0.5 text-[12px] text-mist">
                        {goal.debt_id
                          ? `Remboursement · ${data.debts.find((debt) => debt.id === goal.debt_id)?.title ?? 'dette'}`
                          : goal.pocket
                            ? POCKET_LABEL[goal.pocket]
                            : 'Objectif libre'}
                        {goal.target_date ? ` · ${formatDate(goal.target_date)}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-mist transition-colors hover:bg-coral/10 hover:text-coral-text"
                      aria-label={`Supprimer l'objectif ${goal.name}`}
                      onClick={() => {
                        if (window.confirm(`Supprimer l'objectif « ${goal.name} » ?`)) {
                          deleteGoal.mutate(goal.id);
                        }
                      }}
                    >
                      <Trash2 size={15} strokeWidth={1.75} />
                    </button>
                  </div>

                  <p className="num mt-3 text-[20px] font-semibold leading-none">
                    {formatAmount(num(goal.current_amount), currency)}
                    <span className="ml-1.5 text-[12px] font-medium text-mist">
                      / {formatAmount(num(goal.target_amount), currency)}
                    </span>
                  </p>
                  <div className="mt-3">
                    <ProgressBar
                      value={progress}
                      height={8}
                      ariaLabel={`Progression de l'objectif ${goal.name}`}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[12px] text-mist">
                    <span>{Math.round(progress * 100)} %</span>
                    <span>
                      {remaining > 0
                        ? `Reste ${formatAmount(remaining, currency)}`
                        : 'Objectif atteint'}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="btn btn-ghost mt-3 h-11 w-full text-[13px] text-accent-text"
                    onClick={() => {
                      setFunding(goal);
                      setFundAmount('');
                      setFundSource(derived.savingsPot > 0 ? 'pot' : 'new');
                      setFundError(null);
                    }}
                  >
                    <Plus size={14} strokeWidth={2} />
                    Verser sur cet objectif
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section data-tour="debts">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[22px]">Dettes et créances</h2>
          <button
            type="button"
            className="btn btn-secondary h-11 text-[13px]"
            onClick={() => openDebt(null)}
          >
            <Plus size={15} strokeWidth={2} />
            Nouvelle dette
          </button>
        </div>

        {data.debts.length === 0 ? (
          <EmptyState icon={CreditCard} title="Aucune dette enregistrée">
            Un crédit, un prêt d'un proche, une avance : déclare-le pour que tes mensualités
            entrent dans ta marge réelle et ton patrimoine net.
          </EmptyState>
        ) : (
          <>
            <div className="card mb-3 grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
              {[
                { label: 'Dettes restantes', value: derived.debtBalance },
                { label: 'Mensualités', value: derived.debtMonthly },
                { label: 'Créances', value: derived.receivable },
                { label: 'Patrimoine net', value: derived.netAssets },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl bg-slate2/70 p-3">
                  <p className="text-[12px] text-mist">{item.label}</p>
                  <p className="num mt-1 text-[15px] font-semibold">
                    {formatAmount(item.value, currency)}
                  </p>
                </div>
              ))}
            </div>

            {debtRatio > 0.3 ? (
              <div className="mb-3">
                <Alert
                  tone={debtRatio > 0.4 ? 'danger' : 'warning'}
                  title={`Tes dettes absorbent ${formatPercent(debtRatio)} de ton revenu`}
                >
                  Au-delà de 30 %, ta marge se réduit vite. Priorise le remboursement et évite
                  d'ajouter une nouvelle mensualité avant d'avoir allégé celle-ci.
                </Alert>
              </div>
            ) : null}

            {orderedDebts.length >= 2 ? (
              <div className="card mb-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="label">Ordre de remboursement conseillé</p>
                  <div
                    className="flex gap-1.5"
                    role="group"
                    aria-label="Stratégie de remboursement"
                  >
                    <button
                      type="button"
                      className="pill"
                      aria-pressed={payoffStrategy === 'avalanche'}
                      onClick={() => setPayoffStrategy('avalanche')}
                    >
                      Avalanche
                    </button>
                    <button
                      type="button"
                      className="pill"
                      aria-pressed={payoffStrategy === 'snowball'}
                      onClick={() => setPayoffStrategy('snowball')}
                    >
                      Boule de neige
                    </button>
                  </div>
                </div>
                <ol className="mt-3 space-y-2">
                  {orderedDebts.map((debt, index) => (
                    <li key={debt.id} className="flex items-center gap-3 text-[13px]">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-[12px] font-bold text-ink">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium">{debt.title}</span>
                      <span className="num text-mist">
                        {formatAmount(num(debt.balance), currency)}
                      </span>
                      {num(debt.interest_rate) > 0 ? (
                        <span className="num text-mist">
                          {formatPercent(num(debt.interest_rate) / 100, 1)}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-[12px] leading-relaxed text-mist">
                  {payoffStrategy === 'avalanche'
                    ? "Avalanche : le taux le plus élevé d'abord. C'est l'ordre qui coûte le moins d'intérêts."
                    : 'Boule de neige : le plus petit solde d’abord, pour gagner vite une victoire et garder la motivation.'}
                </p>
              </div>
            ) : null}

            {activeDebts.length === 0 ? (
              <p className="card p-4 text-[13px] leading-relaxed text-mist">
                Toutes tes dettes sont soldées. Elles sont archivées plus bas, avec leur
                historique.
              </p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {activeDebts.map((debt) => {
                const owedByMe = debt.direction === 'owed_by_me';
                const boss = bossById.get(debt.id);
                return (
                  <li key={debt.id} className="card p-4 sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold">{debt.title}</p>
                        <p className="mt-0.5 text-[12px] text-mist">
                          {owedByMe ? 'Je dois' : 'On me doit'}
                          {debt.counterparty ? ` · ${debt.counterparty}` : ''}
                          {debt.interest_rate != null
                            ? ` · ${formatPercent(num(debt.interest_rate) / 100, 1)}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          className="flex h-11 w-11 items-center justify-center rounded-full text-mist transition-colors hover:bg-veil hover:text-snow"
                          onClick={() => openDebt(debt)}
                          aria-label={`Modifier ${debt.title}`}
                        >
                          <Pencil size={15} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          className="flex h-11 w-11 items-center justify-center rounded-full text-mist transition-colors hover:bg-coral/10 hover:text-coral-text"
                          onClick={() => {
                            if (window.confirm(`Supprimer « ${debt.title} » ?`)) {
                              deleteDebt.mutate(debt.id);
                            }
                          }}
                          aria-label={`Supprimer ${debt.title}`}
                        >
                          <Trash2 size={15} strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 flex items-baseline justify-between gap-3">
                      <p className="num text-[20px] font-semibold leading-none">
                        {formatAmount(num(debt.balance), currency)}
                        <span className="ml-1.5 text-[12px] font-medium text-mist">
                          {owedByMe ? 'restants' : 'à recevoir'}
                        </span>
                      </p>
                      {owedByMe && num(debt.monthly_payment) > 0 ? (
                        <p className="num text-[13px] font-medium text-mist">
                          {formatAmount(num(debt.monthly_payment), currency)} / mois
                        </p>
                      ) : null}
                    </div>

                    {owedByMe && boss && boss.original > 0 ? (
                      <div className="mt-3">
                        <ProgressBar
                          value={boss.progress}
                          height={6}
                          tone={boss.cleared ? 'accent' : 'danger'}
                          ariaLabel={`Progression du remboursement de ${debt.title}`}
                        />
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-mist">
                          <span>
                            {boss.cleared
                              ? 'Boss vaincu'
                              : `${Math.round(boss.progress * 100)} % remboursé`}
                          </span>
                          <span>
                            {boss.repaid > 0
                              ? `${formatAmount(boss.repaid, currency)} remboursés`
                              : 'Suivi à partir de maintenant'}
                          </span>
                        </div>
                      </div>
                    ) : null}

                    {owedByMe
                      ? (() => {
                          const plan = debtRepaymentPlan(
                            num(debt.balance),
                            num(debt.monthly_payment),
                            debt.interest_rate
                          );
                          const faster = debtRepaymentPlan(
                            num(debt.balance),
                            num(debt.monthly_payment) * 1.1,
                            debt.interest_rate
                          );
                          return (
                            <div className="mt-2 space-y-0.5 text-[12px] text-mist">
                              {plan ? (
                                <p>
                                  {plan.months} mois restants
                                  {plan.totalInterest > 0
                                    ? ` · ${formatAmount(plan.totalInterest, currency)} d'intérêts`
                                    : ' · sans intérêts'}
                                </p>
                              ) : (
                                <p>Mensualité insuffisante pour couvrir les intérêts : augmente-la.</p>
                              )}
                              {plan && faster && plan.months > faster.months ? (
                                <p className="text-accent-text">
                                  Avec +10 % ({formatAmount(num(debt.monthly_payment) * 1.1, currency)}) :{' '}
                                  {faster.months} mois
                                  {plan.totalInterest > 0
                                    ? `, ${formatAmount(plan.totalInterest - faster.totalInterest, currency)} d'intérêts économisés`
                                    : ''}
                                  .
                                </p>
                              ) : null}
                            </div>
                          );
                        })()
                      : null}

                    {owedByMe && num(debt.balance) > 0 ? (
                      <button
                        type="button"
                        className="btn btn-ghost mt-3 h-11 w-full text-[13px] text-accent-text"
                        onClick={() => {
                          setRepaying(debt);
                          setRepayAmount(num(debt.monthly_payment) > 0 ? String(num(debt.monthly_payment)) : '');
                          setRepayDate(todayISO());
                          setRepayError(null);
                        }}
                      >
                        <Wallet size={14} strokeWidth={2} />
                        Rembourser
                      </button>
                    ) : !owedByMe && num(debt.balance) > 0 ? (
                      <button
                        type="button"
                        className="btn btn-ghost mt-3 h-11 w-full text-[13px] text-accent-text"
                        onClick={() => {
                          setCollecting(debt);
                          setCollectAmount(String(num(debt.balance)));
                          setCollectDate(todayISO());
                          setCollectError(null);
                        }}
                      >
                        <Wallet size={14} strokeWidth={2} />
                        Encaisser
                      </button>
                    ) : null}
                  </li>
                );
              })}
              </ul>
            )}

            {archivedDebts.length > 0 ? (
              <div className="card mt-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="label">{archivedTitle}</p>
                  <span className="text-[12px] text-mist">
                    {archivedDebts.length} archivée{archivedDebts.length > 1 ? 's' : ''}
                  </span>
                </div>
                <ul className="mt-3 space-y-2">
                  {archivedDebts.map((debt) => (
                    <li key={debt.id} className="flex items-center gap-3 text-[13px]">
                      <CheckCircle2
                        size={16}
                        strokeWidth={2}
                        className="shrink-0 text-accent-text"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">{debt.title}</span>
                      <span className="shrink-0 text-[12px] font-medium text-accent-text">
                        {debt.direction === 'owed_by_me' ? 'Soldée' : 'Encaissée'}
                      </span>
                      <button
                        type="button"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-mist transition-colors hover:bg-coral/10 hover:text-coral-text"
                        onClick={() => {
                          if (window.confirm(`Supprimer « ${debt.title} » de l'historique ?`)) {
                            deleteDebt.mutate(debt.id);
                          }
                        }}
                        aria-label={`Supprimer ${debt.title}`}
                      >
                        <Trash2 size={15} strokeWidth={1.75} />
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[12px] leading-relaxed text-mist">
                  Une dette remboursée ou une créance encaissée quitte la liste active et reste ici
                  avec son historique. Elle ne pèse plus sur ta marge ni sur tes besoins du mois, et
                  redevient active si tu supprimes un remboursement ou un encaissement.
                </p>
              </div>
            ) : null}

            <div className="card mt-3 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SectionTitle>Patrimoine net</SectionTitle>
                <p className="text-[12px] text-mist">Assets + créances − dettes</p>
              </div>
              <NetWorthChart data={derived.netWorthHistory} currency={currency} />
            </div>
          </>
        )}
      </section>

      <section className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle>Histoire sur 12 mois</SectionTitle>
          <p className="text-[12px] text-mist">Épargne mensuelle</p>
        </div>
        <HistoryChart data={derived.summaries} currency={currency} />
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[22px]">Transactions</h2>
          <div className="flex gap-1.5" role="group" aria-label="Filtrer les transactions">
            {(
              [
                { key: 'all', label: 'Tout' },
                { key: 'income', label: 'Revenus' },
                { key: 'expense', label: 'Dépenses' },
              ] as const
            ).map((option) => (
              <button
                key={option.key}
                type="button"
                className="pill"
                aria-pressed={filter === option.key}
                onClick={() => setFilter(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {uncategorized.length > 0 ? (
          <div className="card mb-3 flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-[14px] font-medium">
                {uncategorized.length} dépense{uncategorized.length > 1 ? 's' : ''} sans catégorie
                {month === currentMonthKey() ? ' ce mois' : ' sur ce mois'}
              </p>
              <p className="mt-1 text-[12px] text-mist">
                Sans catégorie, elles faussent besoins, envies et conseils. Libre devine la
                catégorie à partir de la note.
              </p>
            </div>
            {suggestions.length > 0 ? (
              <button
                type="button"
                className="btn btn-secondary h-11 text-[13px]"
                disabled={categorize.isPending}
                onClick={() => categorize.mutate(suggestions)}
              >
                Catégoriser automatiquement ({suggestions.length})
              </button>
            ) : (
              <p className="text-[12px] text-mist">Aucune note reconnaissable.</p>
            )}
            {categorize.error ? (
              <p className="w-full text-[12px] text-coral-text">{categorize.error.message}</p>
            ) : null}
          </div>
        ) : null}

        {derived.monthTransactions.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="Rien sur ce mois"
            action={
              <button type="button" className="btn btn-primary" onClick={() => openTx('expense')}>
                Ajouter une dépense
              </button>
            }
          >
            Ajoute ta première dépense pour voir ton épargne calculée automatiquement.
          </EmptyState>
        ) : (
          <ul className="card divide-y divide-line p-2">
            {derived.monthTransactions.map((tx) => {
              const category = data.categories.find((item) => item.id === tx.category_id);
              const Icon = categoryIcon(category?.icon, category?.name);
              return (
                <li key={tx.id} className="group flex items-center gap-3 px-2 py-3">
                  <IconCircle icon={Icon} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium">
                      {tx.note || category?.name || (tx.type === 'income' ? 'Revenu' : 'Dépense')}
                    </p>
                    <p className="flex items-center gap-1.5 text-[12px] text-mist">
                      {tx.type === 'income' ? (
                        <ArrowDownLeft size={12} aria-hidden="true" />
                      ) : (
                        <ArrowUpRight size={12} aria-hidden="true" />
                      )}
                      {formatDate(tx.occurred_on)} · {category?.name ?? 'Sans catégorie'}
                      {!category && tx.type === 'expense' && !tx.debt_id && !tx.goal_id
                        ? (() => {
                            const suggestedId = suggestCategoryId(tx.note, data.categories);
                            const suggested = data.categories.find((item) => item.id === suggestedId);
                            if (!suggested) return null;
                            return (
                              <button
                                type="button"
                                className="pill"
                                disabled={categorize.isPending}
                                onClick={() =>
                                  categorize.mutate([{ id: tx.id, categoryId: suggested.id }])
                                }
                                aria-label={`Catégoriser ${tx.note || 'cette dépense'} en ${suggested.name}`}
                              >
                                → {suggested.name}
                              </button>
                            );
                          })()
                        : null}
                      {tx.type === 'income' && tx.income_kind
                        ? ` · revenu ${INCOME_KIND_LABEL[tx.income_kind]}`
                        : ''}
                      {tx.recurrence !== 'none' ? ' · récurrent' : ''}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'num text-[14px] font-semibold',
                      tx.type === 'income' ? 'text-accent-text' : 'text-snow'
                    )}
                  >
                    {tx.type === 'income' ? '+' : '−'}
                    {formatAmount(num(tx.amount), currency)}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="flex h-11 w-11 items-center justify-center rounded-full text-mist transition-colors hover:bg-veil hover:text-snow"
                      onClick={() => {
                        setEditing(tx);
                        setEditingOpen(true);
                      }}
                      aria-label={`Modifier ${tx.note || category?.name || 'la transaction'}`}
                    >
                      <Pencil size={15} strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      className="flex h-11 w-11 items-center justify-center rounded-full text-mist transition-colors hover:bg-coral/10 hover:text-coral-text"
                      onClick={() => removeTransaction(tx)}
                      aria-label={`Supprimer ${tx.note || category?.name || 'la transaction'}`}
                    >
                      <Trash2 size={15} strokeWidth={1.75} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="text-[12px] text-mist">
        Les transactions récurrentes sont générées automatiquement à leur échéance.
      </p>

      <Sheet
        open={goalOpen}
        onClose={() => setGoalOpen(false)}
        title="Nouvel objectif"
        subtitle="Un montant, une date, et Libre suit ta progression."
      >
        <form onSubmit={submitGoal} className="space-y-4">
          <div>
            <label htmlFor="goal-name" className="field-label">
              Nom de l'objectif
            </label>
            <input
              id="goal-name"
              className="field"
              value={goalName}
              onChange={(event) => setGoalName(event.target.value)}
              placeholder="Ex. Fonds d'urgence"
              maxLength={60}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="goal-target" className="field-label">
                Montant cible
              </label>
              <input
                id="goal-target"
                className="field"
                inputMode="decimal"
                value={goalTarget}
                onChange={(event) => setGoalTarget(event.target.value)}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="goal-date" className="field-label">
                Date cible <span className="font-normal text-mist">(facultatif)</span>
              </label>
              <input
                id="goal-date"
                type="date"
                className="field"
                value={goalDate}
                onChange={(event) => setGoalDate(event.target.value)}
              />
            </div>
          </div>

          <div>
            <label htmlFor="goal-debt" className="field-label">
              Dette à rembourser <span className="font-normal text-mist">(facultatif)</span>
            </label>
            <select
              id="goal-debt"
              className="field"
              value={goalDebt}
              onChange={(event) => setGoalDebt(event.target.value)}
            >
              <option value="">Aucune — épargne classique</option>
              {data.debts
                .filter(
                  (debt) =>
                    debt.direction === 'owed_by_me' && !debt.archived && num(debt.balance) > 0
                )
                .map((debt) => (
                  <option key={debt.id} value={debt.id}>
                    {debt.title}
                  </option>
                ))}
            </select>
            <p className="label mt-1">
              Le versement réduit alors le solde de la dette au lieu de remplir une poche.
            </p>
          </div>

          <div>
            <span className="field-label">Poche</span>
            <div className="flex flex-wrap gap-2">
              {([null, 'subsistence', 'assets', 'protection'] as Array<Goal['pocket']>).map(
                (pocket) => (
                  <button
                    key={pocket ?? 'none'}
                    type="button"
                    className="pill"
                    aria-pressed={goalPocket === pocket}
                    onClick={() => setGoalPocket(pocket)}
                  >
                    {pocket ? POCKET_LABEL[pocket] : 'Libre'}
                  </button>
                )
              )}
            </div>
          </div>

          <FieldError>{goalError}</FieldError>

          <button type="submit" className="btn btn-primary w-full" disabled={addGoal.isPending}>
            {addGoal.isPending ? 'Création…' : "Créer l'objectif"}
          </button>
        </form>
      </Sheet>

      <Sheet
        open={Boolean(funding)}
        onClose={() => setFunding(null)}
        title="Verser sur un objectif"
        subtitle={funding?.name ?? undefined}
      >
        <form onSubmit={submitFund} className="space-y-4">
          <div>
            <label htmlFor="fund-amount" className="field-label">
              Montant
            </label>
            <input
              id="fund-amount"
              className="field h-16 text-[24px] font-semibold"
              inputMode="decimal"
              value={fundAmount}
              onChange={(event) => setFundAmount(event.target.value)}
              placeholder="0"
            />
          </div>
          <div>
            <span className="field-label">Source</span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="pill"
                aria-pressed={fundSource === 'new'}
                onClick={() => {
                  setFundSource('new');
                  setFundError(null);
                }}
              >
                Nouvel argent
              </button>
              <button
                type="button"
                className="pill"
                aria-pressed={fundSource === 'pot'}
                onClick={() => {
                  setFundSource('pot');
                  setFundError(null);
                }}
                disabled={derived.savingsPot <= 0}
              >
                Pot libre ({formatAmount(derived.savingsPot, currency)})
              </button>
            </div>
            <p className="label mt-1">
              {fundSource === 'pot'
                ? "L'argent change de compartiment : ton épargne totale ne bouge pas."
                : 'Cet argent sort de ton reste à vivre et devient de l’épargne.'}
            </p>
          </div>
          <FieldError>{fundError}</FieldError>
          <button
            type="submit"
            className="btn btn-primary w-full"
            disabled={contributeGoal.isPending}
          >
            {contributeGoal.isPending ? 'Enregistrement…' : 'Ajouter à cet objectif'}
          </button>
        </form>
      </Sheet>

      <Sheet
        open={debtOpen}
        onClose={() => {
          setDebtOpen(false);
          setEditingDebt(null);
        }}
        title={editingDebt ? 'Modifier la dette' : 'Nouvelle dette ou créance'}
        subtitle="Son solde et sa mensualité entrent dans tes calculs."
      >
        <form onSubmit={submitDebt} className="space-y-4">
          <div>
            <span className="field-label">Sens</span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="pill"
                aria-pressed={debtDirection === 'owed_by_me'}
                onClick={() => setDebtDirection('owed_by_me')}
              >
                Je dois
              </button>
              <button
                type="button"
                className="pill"
                aria-pressed={debtDirection === 'owed_to_me'}
                onClick={() => setDebtDirection('owed_to_me')}
              >
                On me doit
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="debt-title" className="field-label">
              Nom de la dette
            </label>
            <input
              id="debt-title"
              className="field disabled:opacity-70"
              value={mergeTarget ? mergeTarget.title : debtTitle}
              onChange={(event) => setDebtTitle(event.target.value)}
              placeholder="Ex. Crédit moto"
              maxLength={60}
              disabled={Boolean(mergeTarget)}
            />
            {mergeTarget ? (
              <p className="label mt-1">Le nom de la dette existante est conservé.</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="debt-counterparty" className="field-label">
              {debtDirection === 'owed_by_me' ? 'Prêteur' : 'Débiteur'}{' '}
              <span className="font-normal text-mist">(facultatif)</span>
            </label>
            <input
              id="debt-counterparty"
              className="field"
              value={debtCounterparty}
              onChange={(event) => setDebtCounterparty(event.target.value)}
              placeholder={
                debtDirection === 'owed_by_me' ? 'Ex. Banque, un proche' : 'Ex. Un ami, un client'
              }
              maxLength={60}
              list="debt-counterparties"
              autoComplete="off"
            />
            <datalist id="debt-counterparties">
              {counterparties.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {counterparties.length > 0 ? (
              <div className="mt-2">
                <p className="label">
                  {debtDirection === 'owed_by_me' ? 'Prêteurs existants' : 'Débiteurs existants'}
                </p>
                <div
                  className="mt-1 flex flex-wrap gap-1.5"
                  role="group"
                  aria-label={
                    debtDirection === 'owed_by_me' ? 'Prêteurs existants' : 'Débiteurs existants'
                  }
                >
                  {counterparties.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className="pill"
                      aria-pressed={
                        normalizeCounterparty(debtCounterparty) === normalizeCounterparty(name)
                      }
                      onClick={() => setDebtCounterparty(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="label mt-1">
                Saisis un nom : il sera proposé pour tes prochaines dettes.
              </p>
            )}
            {mergeTarget ? (
              <div className="mt-3">
                <Alert tone="info" title={`Fusion avec « ${mergeTarget.title} »`}>
                  Le solde et la mensualité seront ajoutés à cette dette existante. Solde actuel :{' '}
                  {formatAmount(num(mergeTarget.balance), currency)} {currencyLabel(currency)}.
                </Alert>
              </div>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="debt-balance" className="field-label">
                Solde restant
              </label>
              <input
                id="debt-balance"
                className="field"
                inputMode="decimal"
                value={debtBalance}
                onChange={(event) => setDebtBalance(event.target.value)}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="debt-monthly" className="field-label">
                Mensualité
              </label>
              <input
                id="debt-monthly"
                className="field"
                inputMode="decimal"
                value={debtMonthly}
                onChange={(event) => setDebtMonthly(event.target.value)}
                placeholder="0"
              />
            </div>
          </div>

          <div>
            <label htmlFor="debt-rate" className="field-label">
              Taux d'intérêt annuel <span className="font-normal text-mist">(facultatif)</span>
            </label>
            <div className="relative">
              <input
                id="debt-rate"
                className="field pr-10"
                inputMode="decimal"
                value={debtRate}
                onChange={(event) => setDebtRate(event.target.value)}
                placeholder="0"
              />
              <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[12px] text-mist">
                %
              </span>
            </div>
          </div>

          <FieldError>{debtError}</FieldError>

          <button type="submit" className="btn btn-primary w-full" disabled={saveDebt.isPending}>
            {saveDebt.isPending
              ? 'Enregistrement…'
              : editingDebt
                ? 'Mettre à jour'
                : mergeTarget
                  ? 'Ajouter à cette dette'
                  : 'Enregistrer'}
          </button>
        </form>
      </Sheet>

      <Sheet
        open={Boolean(repaying)}
        onClose={() => setRepaying(null)}
        title={repayPreview?.settles ? 'Solder la dette' : 'Rembourser une dette'}
        subtitle={
          repaying
            ? `${repaying.title} · ${formatAmount(num(repaying.balance), currency)} restants`
            : undefined
        }
      >
        <form onSubmit={submitRepay} className="space-y-4">
          <div>
            <label htmlFor="repay-amount" className="field-label">
              Montant du versement
            </label>
            <input
              id="repay-amount"
              className="field h-16 text-[24px] font-semibold"
              inputMode="decimal"
              value={repayAmount}
              onChange={(event) => {
                setRepayAmount(event.target.value);
                setRepayError(null);
              }}
              placeholder="0"
            />
            {repaying ? (
              <div
                className="mt-2 flex flex-wrap gap-1.5"
                role="group"
                aria-label="Montants de versement proposés"
              >
                {num(repaying.monthly_payment) > 0 ? (
                  <button
                    type="button"
                    className="pill"
                    onClick={() => {
                      setRepayAmount(
                        String(Math.min(num(repaying.monthly_payment), num(repaying.balance)))
                      );
                      setRepayError(null);
                    }}
                  >
                    Mensualité
                  </button>
                ) : null}
                {[25, 50].map((percent) => (
                  <button
                    key={percent}
                    type="button"
                    className="pill"
                    onClick={() => {
                      setRepayAmount(String(Math.round(num(repaying.balance) * (percent / 100))));
                      setRepayError(null);
                    }}
                  >
                    {percent} %
                  </button>
                ))}
                <button
                  type="button"
                  className="pill"
                  onClick={() => {
                    setRepayAmount(String(num(repaying.balance)));
                    setRepayError(null);
                  }}
                >
                  Tout solder
                </button>
              </div>
            ) : null}
          </div>

          <div>
            <label htmlFor="repay-date" className="field-label">
              Date du versement
            </label>
            <input
              id="repay-date"
              type="date"
              className="field"
              value={repayDate}
              max={todayISO()}
              onChange={(event) => setRepayDate(event.target.value)}
            />
          </div>

          {repayPreview ? (
            <div className="rounded-2xl bg-slate2/70 p-3 text-[13px]">
              {repayPreview.capped ? (
                <p className="text-amber-text">
                  Le surplus n'est pas imputé : {formatAmount(repayPreview.applied, currency)}{' '}
                  seront déduits du solde.
                </p>
              ) : repayPreview.applied > 0 ? (
                repayPreview.settles ? (
                  <p className="text-accent-text">Ce versement solde la dette.</p>
                ) : (
                  <p>
                    Paiement partiel : reste{' '}
                    {formatAmount(repayPreview.remaining, currency)} à rembourser.
                  </p>
                )
              ) : (
                <p className="text-mist">
                  Chaque versement, même partiel, réduit le solde et la mensualité reste suivie.
                </p>
              )}
            </div>
          ) : null}

          <FieldError>{repayError}</FieldError>
          <button type="submit" className="btn btn-primary w-full" disabled={repayDebt.isPending}>
            {repayDebt.isPending
              ? 'Enregistrement…'
              : repayPreview?.settles
                ? 'Solder la dette'
                : 'Enregistrer le versement'}
          </button>
        </form>
      </Sheet>

      <Sheet
        open={recoverOpen}
        onClose={() => setRecoverOpen(false)}
        title="Récupérer de l'épargne"
        subtitle="L'argent revient sur le pot libre : ton total d'épargne ne change pas."
      >
        <form onSubmit={submitRecover} className="space-y-4">
          <div>
            <label htmlFor="recover-amount" className="field-label">
              Montant
            </label>
            <input
              id="recover-amount"
              className="field h-16 text-[24px] font-semibold"
              inputMode="decimal"
              value={recoverAmount}
              onChange={(event) => {
                setRecoverAmount(event.target.value);
                setRecoverError(null);
              }}
              placeholder="0"
            />
          </div>
          <div>
            <label htmlFor="recover-source" className="field-label">
              Depuis
            </label>
            <select
              id="recover-source"
              className="field"
              value={recoverTarget}
              onChange={(event) => setRecoverTarget(event.target.value)}
            >
              {derived.emergencySaved > 0 ? (
                <option value="emergency">
                  Fonds d’urgence · {formatAmount(derived.emergencySaved, currency)}
                </option>
              ) : null}
              {data.goals
                .filter((goal) => num(goal.current_amount) > 0)
                .map((goal) => (
                  <option key={goal.id} value={goal.id}>
                    Objectif · {goal.name} ({formatAmount(num(goal.current_amount), currency)})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="recover-date" className="field-label">
              Date
            </label>
            <input
              id="recover-date"
              type="date"
              className="field"
              value={recoverDate}
              max={todayISO()}
              onChange={(event) => setRecoverDate(event.target.value)}
            />
          </div>
          <FieldError>{recoverError}</FieldError>
          <button
            type="submit"
            className="btn btn-primary w-full"
            disabled={moveSavingsBack.isPending}
          >
            {moveSavingsBack.isPending ? 'Transfert…' : 'Récupérer sur le pot'}
          </button>
        </form>
      </Sheet>

      <Sheet
        open={Boolean(collecting)}
        onClose={() => setCollecting(null)}
        title="Encaisser une créance"
        subtitle={
          collecting
            ? `${collecting.title} · ${formatAmount(num(collecting.balance), currency)} à recevoir`
            : undefined
        }
      >
        <form onSubmit={submitCollect} className="space-y-4">
          <div>
            <label htmlFor="collect-amount" className="field-label">
              Montant reçu
            </label>
            <input
              id="collect-amount"
              className="field h-16 text-[24px] font-semibold"
              inputMode="decimal"
              value={collectAmount}
              onChange={(event) => {
                setCollectAmount(event.target.value);
                setCollectError(null);
              }}
              placeholder="0"
            />
            {collecting ? (
              <button
                type="button"
                className="pill mt-2"
                onClick={() => setCollectAmount(String(num(collecting.balance)))}
              >
                Tout encaisser
              </button>
            ) : null}
          </div>
          <div>
            <label htmlFor="collect-date" className="field-label">
              Date de l'encaissement
            </label>
            <input
              id="collect-date"
              type="date"
              className="field"
              value={collectDate}
              max={todayISO()}
              onChange={(event) => setCollectDate(event.target.value)}
            />
          </div>
          <FieldError>{collectError}</FieldError>
          <button
            type="submit"
            className="btn btn-primary w-full"
            disabled={collectReceivable.isPending}
          >
            {collectReceivable.isPending ? 'Enregistrement…' : 'Encaisser'}
          </button>
        </form>
      </Sheet>

      <Sheet
        open={savingOpen}
        onClose={() => setSavingOpen(false)}
        title={savingKind === 'withdraw' ? "Reprendre de l'épargne" : 'Mettre de côté'}
        subtitle={
          savingKind === 'withdraw'
            ? `${formatAmount(derived.savingsPot, currency)} disponibles`
            : 'Cet argent sort de ton reste à vivre et devient ton épargne.'
        }
      >
        <form onSubmit={submitSaving} className="space-y-4">
          <div>
            <label htmlFor="saving-amount" className="field-label">
              Montant
            </label>
            <input
              id="saving-amount"
              className="field h-16 text-[24px] font-semibold"
              inputMode="decimal"
              value={savingAmount}
              onChange={(event) => {
                setSavingAmount(event.target.value);
                setSavingError(null);
              }}
              placeholder="0"
            />
          </div>
          <div>
            <label htmlFor="saving-date" className="field-label">
              Date
            </label>
            <input
              id="saving-date"
              type="date"
              className="field"
              value={savingDate}
              max={todayISO()}
              onChange={(event) => setSavingDate(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="saving-note" className="field-label">
              Note <span className="font-normal text-mist">(facultatif)</span>
            </label>
            <input
              id="saving-note"
              className="field"
              value={savingNote}
              onChange={(event) => setSavingNote(event.target.value)}
              placeholder="Ex. épargne du mois"
              maxLength={60}
            />
          </div>
          <FieldError>{savingError}</FieldError>
          <button type="submit" className="btn btn-primary w-full" disabled={addSavings.isPending}>
            {addSavings.isPending
              ? 'Enregistrement…'
              : savingKind === 'withdraw'
                ? "Reprendre de l'épargne"
                : 'Mettre de côté'}
          </button>
        </form>
      </Sheet>

      <Sheet
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Transférer de l'épargne"
        subtitle={`Pot libre : ${formatAmount(derived.savingsPot, currency)}`}
      >
        <form onSubmit={submitTransfer} className="space-y-4">
          <div>
            <label htmlFor="transfer-amount" className="field-label">
              Montant
            </label>
            <input
              id="transfer-amount"
              className="field h-16 text-[24px] font-semibold"
              inputMode="decimal"
              value={transferAmount}
              onChange={(event) => {
                setTransferAmount(event.target.value);
                setTransferError(null);
              }}
              placeholder="0"
            />
          </div>
          <div>
            <label htmlFor="transfer-target" className="field-label">
              Vers
            </label>
            <select
              id="transfer-target"
              className="field"
              value={transferTarget}
              onChange={(event) => setTransferTarget(event.target.value)}
            >
              <option value="emergency">Fonds d’urgence (réserve)</option>
              {data.goals.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  Objectif · {goal.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="transfer-date" className="field-label">
              Date
            </label>
            <input
              id="transfer-date"
              type="date"
              className="field"
              value={transferDate}
              max={todayISO()}
              onChange={(event) => setTransferDate(event.target.value)}
            />
          </div>
          <FieldError>{transferError}</FieldError>
          <button
            type="submit"
            className="btn btn-primary w-full"
            disabled={moveSavings.isPending}
          >
            {moveSavings.isPending ? 'Transfert…' : 'Transférer'}
          </button>
        </form>
      </Sheet>

      {deleted ? (
        <div
          className="fixed inset-x-0 bottom-24 z-50 px-4 lg:bottom-6"
          role="status"
          aria-live="polite"
        >
          <div className="mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-line bg-slate1 p-2.5 shadow-[0_18px_50px_rgba(0,0,0,0.35)]">
            <p className="min-w-0 flex-1 truncate px-1 text-[13px] text-mist">
              Transaction supprimée
              {deleted.note ? ` · ${deleted.note}` : ''}
            </p>
            <button
              type="button"
              className="btn btn-secondary h-11 px-3 text-[13px]"
              onClick={async () => {
                const tx = deleted;
                setDeleted(null);
                await restoreTransaction.mutateAsync(tx);
              }}
            >
              Annuler
            </button>
            <button
              type="button"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-mist transition-colors hover:bg-veil hover:text-snow"
              aria-label="Fermer le message"
              onClick={() => setDeleted(null)}
            >
              <X size={16} strokeWidth={2} />
            </button>
          </div>
        </div>
      ) : null}

      <TransactionSheet
        open={editingOpen}
        onClose={() => {
          setEditingOpen(false);
          setEditing(null);
        }}
        userId={userId}
        currency={currency}
        editing={editing}
      />
    </div>
  );
}
