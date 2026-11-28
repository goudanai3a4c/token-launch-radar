// Token Launch Radar — model radar-2, the comparable-anchored valuation model.
//
// One sealed snapshot in, one ranked board out. The board covers every slug in the snapshot's
// watchlist and ranks every other rankable pre-token protocol the snapshot carries: the radar
// exists to find the early ones below the house's floor, so the floor is covered, never copied
// as the whole board. Protocols whose token already trades are kept apart in a live set and are
// never ranked: the market has already priced them, and their only job here is to be the anchor.
//
// The implied value of a pre-token protocol is
//
//   implied = round( tvl_usd x M_cat x G x A x C x S )
//
//   M_cat  the category multiple: the median mcap/TVL of the snapshot's own tokenised protocols
//          in the same category, shrunk toward the global median by the category's sample size
//          and clamped to [0.02, 3.0]. The market's own pricing of its tokens is the anchor;
//          no multiple is a constant of the model and no protocol name is special-cased.
//   G      growth: a saturating function of change_7d. Positive weeks help with diminishing
//          returns (asymptote 1.45), negative weeks hurt linearly to a floor of 0.55.
//          An unreported change scores a neutral 1.0.
//   A      maturity: 0.75 + 0.35 x min(age_days, 1460)/1460, from listed_at to the snapshot's
//          as_of. An unknown listing day scores 0.90. A long record with no token is evidence
//          of a real product; the cap stays modest because it is not proof of a launch.
//   C      chain breadth: 1 + 0.025 x min(chains - 1, 8), capped at 1.20.
//   S      structure: 0.55 for wrapped, staked or bridged products of another token (the bridge,
//          liquid staking, restaking and wrapped-bitcoin categories, or a name carrying the
//          whole word wrapped, staked or staking); 1 otherwise. A discount, not an exclusion:
//          the row stays on the board and the dashboard flags it.
//
// Determinism is a design constraint, not a hope: no clock, no randomness, no Date.parse, no
// transcendental functions. Ages are integer day counts from a civil-date algorithm; the only
// arithmetic is +, -, x, / and Math.round, which IEEE 754 pins exactly; every sort ends in a
// slug tiebreak, and slugs are unique, so every ordering is total. Two runs write the same bytes.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it and the board's rows carry it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the dashboard's live view carries, by market cap. */
export const LIVE_ROWS = 30;

/** The category multiples the model derived from the snapshot, for the dashboard to state. */
export interface MultipleRow {
  category: string;
  comparables: number;
  median: number;
  used: number;
}

/** The factor breakdown of one scored protocol: the dashboard shows the model's own inputs. */
export interface Factors {
  multiple: number;
  growth: number;
  maturity: number;
  breadth: number;
  structure: number;
  growth_known: boolean;
  structural: boolean;
}

/** One row of board.json: the ranked board's row, with the model's working kept beside it. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  model: Factors;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the dashboard shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model_summary: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  multiples: MultipleRow[];
  rows: BoardRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** Days from a civil date (Howard Hinnant's algorithm): integer arithmetic only, no Date. */
export function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = m > 2 ? m - 3 : m + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** A YYYY-MM-DD day as an epoch day count, or null when the text is not one. */
export function parseDay(text: string | null): number | null {
  if (text === null) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (m === null) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return daysFromCivil(y, mo, d);
}

/** Whole days from listed_at to as_of, clamped at zero; null when either day is unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  const a = parseDay(asOf);
  const b = parseDay(listedAt);
  if (a === null || b === null) return null;
  return Math.max(0, a - b);
}

/** The median of a non-empty list of finite numbers: sort, then the middle or the mean of two. */
export function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const MULTIPLE_MIN = 0.02;
const MULTIPLE_MAX = 3.0;
const SHRINKAGE = 6;

/** The category multiples: one per category the tokenised set prices, plus the global anchor. */
export function buildMultiples(protocols: SnapshotProtocol[]): { global: number; byCategory: Map<string, MultipleRow> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category);
      if (list === undefined) ratiosByCategory.set(p.category, [ratio]);
      else list.push(ratio);
    }
  }
  const global = all.length > 0 ? median(all) : 0;
  const byCategory = new Map<string, MultipleRow>();
  for (const category of [...ratiosByCategory.keys()].sort()) {
    const list = ratiosByCategory.get(category)!;
    const med = median(list);
    const used = Math.min(MULTIPLE_MAX, Math.max(MULTIPLE_MIN, (list.length * med + SHRINKAGE * global) / (list.length + SHRINKAGE)));
    byCategory.set(category, { category, comparables: list.length, median: round6(med), used: round6(used) });
  }
  return { global, byCategory };
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories whose product is another token wrapped, staked or bridged. */
const STRUCTURAL_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'Stablecoin Wrapper',
  'Anchor BTC',
  'Decentralized BTC',
]);

const STRUCTURAL_NAME = /\b(wrapped|staked|staking)\b/i;

/** Whether the protocol is a wrapped, staked or bridged product of a token that already trades. */
export function isStructural(p: SnapshotProtocol): boolean {
  return (p.category !== null && STRUCTURAL_CATEGORIES.has(p.category)) || STRUCTURAL_NAME.test(p.name);
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The growth factor G for one change_7d reading. */
export function growthFactor(change7d: number | null): { factor: number; known: boolean } {
  if (change7d === null || !Number.isFinite(change7d)) return { factor: 1, known: false };
  if (change7d >= 0) {
    const g = Math.min(change7d, 300);
    return { factor: 1 + 0.45 * (1 - 1 / (1 + g / 60)), known: true };
  }
  const g = Math.max(change7d, -60);
  return { factor: 1 + (0.45 * g) / 60, known: true };
}

/** The maturity factor A for one age in days. */
export function maturityFactor(age: number | null): number {
  if (age === null) return 0.9;
  return 0.75 + (0.35 * Math.min(Math.max(age, 0), 1460)) / 1460;
}

/** The chain breadth factor C for a chain count. */
export function breadthFactor(chainCount: number): number {
  return 1 + 0.025 * Math.min(Math.max(chainCount - 1, 0), 8);
}

/** One protocol scored: its implied value before ranking, and the factors that produced it. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  multiples: { global: number; byCategory: Map<string, MultipleRow> },
): { implied: number; factors: Factors; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const cat = p.category === null ? undefined : multiples.byCategory.get(p.category);
  const multiple = cat === undefined ? Math.min(MULTIPLE_MAX, Math.max(MULTIPLE_MIN, multiples.global)) : cat.used;
  const g = growthFactor(p.change_7d);
  const structural = isStructural(p);
  const factors: Factors = {
    multiple,
    growth: g.factor,
    maturity: maturityFactor(age),
    breadth: breadthFactor(p.chains.length),
    structure: structural ? 0.55 : 1,
    growth_known: g.known,
    structural,
  };
  const implied = Math.max(1, Math.round(p.tvl_usd * factors.multiple * factors.growth * factors.maturity * factors.breadth * factors.structure));
  return { implied, factors, age };
}

const bySlugAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The protocols the board ranks, strongest first, with ranks 1..n and strictly falling values. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const multiples = buildMultiples(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = snapshot.protocols.find((q) => q.slug === slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const { implied, factors, age } = scoreProtocol(p, snapshot.as_of, multiples);
    return { p, implied, factors, age };
  });
  scored.sort((a, b) => b.implied - a.implied || bySlugAsc(a.p.slug, b.p.slug));
  // The gate asks only that value never rises as rank ascends; the board promises more, a strict
  // fall, so no two neighbours share a value and the ranking reads as a ranking. Values here are
  // in the tens of thousands at the smallest, far above the row count, so the fall never binds.
  for (let i = 1; i < scored.length; i++) {
    const prev = scored[i - 1]!.implied;
    if (scored[i]!.implied >= prev) scored[i]!.implied = Math.max(1, prev - 1);
  }
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    on_watchlist: watchlist.has(s.p.slug),
    implied_value_usd: s.implied,
    model: {
      multiple: round6(s.factors.multiple),
      growth: round6(s.factors.growth),
      maturity: round6(s.factors.maturity),
      breadth: round6(s.factors.breadth),
      structure: s.factors.structure,
      growth_known: s.factors.growth_known,
      structural: s.factors.structural,
    },
    farm_steps: farmSteps(s.p, s.age),
  }));
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

const L2_CHAINS = new Set(['Arbitrum', 'Base', 'Optimism', 'zkSync Era', 'Linea', 'Scroll', 'Mantle', 'Blast', 'Mode', 'Taiko', 'Starknet', 'Arbitrum Nova', 'Manta', 'Zora']);

/** A realistic gas budget for one transaction on the protocol's main chain. */
function gasFor(chain: string): string {
  if (chain === 'Ethereum') return 'about $12 of gas';
  if (chain === 'Solana') return 'about $1 of gas';
  if (L2_CHAINS.has(chain)) return 'about $2 of gas';
  return 'about $3 of gas';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  if (p.tvl_usd >= 10_000_000) return 50;
  return 25;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core farm action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow no more than $${Math.floor(capital / 4)} against it so the position counts on both sides of the market`;
  if (c.includes('dex') || c.includes('liquidity manager')) return `Provide $${capital} split evenly between USDC and the pool's other asset in ${name}'s main pool on ${chain}`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC from Ethereum to ${chain} through ${name}, then deposit the bridged funds in an app on the far side instead of bridging straight back`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the liquid receipt token in the same wallet`;
  if (c.includes('derivative') || c.includes('option') || c.includes('interest rate')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position, half long and half short, so the account trades without betting on direction`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield') || c.includes('farm') || c.includes('basis')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares; pick the vault with the most depositors, not the highest advertised rate`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the farming wallet`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it rather than swapping out the same day`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} for a position you actually hold, and keep the policy until it expires`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and take one position in its most liquid market`;
  if (c.includes('launchpad')) return `Register the wallet on ${name} and commit $${capital} to one live launch on ${chain}`;
  if (c.includes('payment') || c.includes('card')) return `Deposit $${capital} into ${name} and route one real payment or card purchase a week through it`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open`;
}

/** A step as one string, clamped into the gate's 20..600 characters once trimmed. */
function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open.`;
  return s;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time, derived from the
 * protocol's own record (category, main chain, TVL band, age), never from a list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  return [
    stepText(
      `Set up a fresh wallet for ${p.name} alone, fund it on ${chain}, and keep its seed phrase offline; one wallet per protocol keeps every farm's activity attributable`,
      `${gas} for the first funding transaction`,
      '10 minutes',
    ),
    stepText(actionFor(p, capital, chain), `$${capital} of capital plus ${gas}`, '15 minutes to set up'),
    stepText(
      `Repeat one qualifying action on ${p.name} every week: a deposit, a withdrawal and re-deposit, a swap or a vote, so the wallet shows a pattern of use and not a single touch`,
      `${gas} a week`,
      '10 minutes a week',
    ),
    stepText(
      `Hold the ${p.name} position for at least ${hold} days so the activity stands in more than one weekly snapshot of the protocol's records`,
      `the $${capital} stays in the position for the whole period`,
      `${hold} days`,
    ),
    stepText(
      `Open ${p.name}'s own points or rewards page, check the wallet's standing there, and claim only from the link the protocol itself publishes; a claim page asking for a fee is a phishing copy`,
      'no fee to check, and never pay to claim',
      '10 minutes',
    ),
    stepText(
      `Log the wallet, the dates and every transaction hash for ${p.name} in a farm log, then unwind the position in one transaction once the hold ends or the protocol announces its token`,
      `${gas} to unwind`,
      '15 minutes',
    ),
  ];
}

/** The live-token protocols, by market cap, for the dashboard's live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round6(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const multiples = buildMultiples(snapshot.protocols);
  const multipleRows = [...multiples.byCategory.values()].sort((a, b) => bySlugAsc(a.category, b.category));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model_summary:
      'implied value = TVL x category multiple (the median mcap/TVL of this snapshot\'s tokenised protocols in the same category, shrunk to the global median) x growth (saturating, from the 7-day TVL change) x maturity (days listed with no token) x chain breadth x structure (0.55 for wrapped, staked or bridged products)',
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.on_watchlist).length,
    live_size: live.length,
    multiples: multipleRows,
    rows: board,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: the gate's board rules, checked at home. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const validSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!validSlugs.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
    if (seen.has(r.slug)) return `${r.slug} appears twice`;
    seen.add(r.slug);
    if (r.name.length === 0) return `${r.slug} has an empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const trimmed = s.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${r.slug} has a farm step of ${trimmed.length} characters`;
    }
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `row ${byRank[i]!.slug} outranks ${byRank[i - 1]!.slug} on implied value`;
  }
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
