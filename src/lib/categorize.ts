import type { Transaction } from './types';

export interface CategoryOption {
  id: string;
  name: string;
  type: string;
}

const normalize = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

interface Rule {
  pattern: RegExp;
  names: string[];
}

/**
 * Règles lisibles, dans l'ordre : le premier mot-clé reconnu gagne. Les noms
 * visent les catégories par défaut, la comparaison ignore accents et casse.
 */
const RULES: Rule[] = [
  {
    pattern: /march|aliment|nourrit|epic|boucher|poisson|riz|huile|pain|legume|fruit|viande|petit-dej/i,
    names: ['Nourriture'],
  },
  {
    pattern: /taxi|bus|transport|essence|carburant|gazoil|diesel|deplacement|moto|clando|car/i,
    names: ['Transport'],
  },
  { pattern: /loyer|appart|logement/i, names: ['Loyer'] },
  {
    pattern: /facture|electric|internet|eau|abonnement|orange|mtn|wave|senelec|recharge/i,
    names: ['Factures'],
  },
  {
    pattern: /pharmac|sante|medecin|hopital|analys|consultation|infirmier|dentiste/i,
    names: ['Santé'],
  },
  {
    pattern: /ecole|scolar|formation|cours|livre|universite|inscription|frais scolaire/i,
    names: ['Scolarité'],
  },
  {
    pattern: /resto|restau|anniversaire|sortie|cinema|bar|maquis|concert|fete/i,
    names: ['Sorties'],
  },
  {
    pattern: /jeu|loisir|sport|gym|netflix|streaming|abonnement video/i,
    names: ['Loisirs'],
  },
  {
    pattern: /vetement|habit|chauss|tissu|coiffure|beaute|cosmetique|parfum/i,
    names: ['Shopping'],
  },
  { pattern: /cadeau|don|aide|tontine/i, names: ['Shopping', 'Sorties'] },
];

/**
 * Catégorie suggérée pour une transaction sans catégorie, à partir de sa note.
 * Aucune IA : même note, même résultat. Null quand rien ne correspond.
 */
export function suggestCategoryId(
  note: string | null | undefined,
  categories: CategoryOption[],
  type: 'income' | 'expense' = 'expense'
): string | null {
  const text = normalize(note ?? '');
  if (!text) return null;
  const pool = categories.filter((category) => category.type === type);
  if (pool.length === 0) return null;

  for (const rule of RULES) {
    if (!rule.pattern.test(text)) continue;
    for (const name of rule.names) {
      const match = pool.find((category) => normalize(category.name) === normalize(name));
      if (match) return match.id;
    }
  }

  // Dernier recours : la note contient le nom d'une catégorie existante.
  return pool.find((category) => text.includes(normalize(category.name)))?.id ?? null;
}

/**
 * Dépenses du mois sans catégorie. Les remboursements de dettes et versements
 * sur objectifs sont exclus : ils ne sont ni un besoin ni une envie.
 */
export function uncategorizedExpenses(
  transactions: Transaction[],
  monthKey: string
): Transaction[] {
  return transactions.filter(
    (tx) =>
      tx.type === 'expense' &&
      !tx.category_id &&
      !tx.debt_id &&
      !tx.goal_id &&
      tx.occurred_on.slice(0, 7) === monthKey
  );
}
