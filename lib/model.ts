// Launch Atlas model: what would a token be worth if it launched today at
// the multiple the market already pays for tokenized protocols like it?
//
//   implied = TVL
//           x peerMultiple(category)   median mcap/TVL of tokenized peers in
//                                      the same category, winsorised and
//                                      shrunk toward the global median by
//                                      peer count, so one odd peer cannot
//                                      price a whole category
//           x growthFactor             1 + 0.35*tanh(change_7d / 25)
//           x ageFactor                0.72 + 0.28*(1 - exp(-ageDays/730))
//           x breadthFactor            1 + 0.02*min(chains-1, 10)
//
// Every input is a snapshot figure. No protocol name is special-cased.
// "Pre-token" means the snapshot records no token (gecko_id and symbol both
// null) -- a record, not proof. Wrapped/staked/bridged products of tokens
// that already trade, CEX balances and versioned redeployments are excluded
// from the board with the same rule that built the watchlist, then every
// remaining pre-token protocol is ranked: the watchlist is the floor, and
// the board is the whole eligible field below it too. Protocols whose token
// already trades are never ranked; they are the pricing evidence (peers)
// and a separate "already trading" list at the market's own values.

export interface Protocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols/watchlist missing');
  }
  return raw;
}

const DAY = 86_400_000;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}
const median = (xs: number[]) => quantile([...xs].sort((a, b) => a - b), 0.5);

// ---------------------------------------------------------------- peers

export interface PeerStats {
  category: string;
  peers: number; // tokenized protocols priced in this category
  rawMedian: number; // median mcap/TVL before shrinkage (0 when no peers)
  multiple: number; // shrunk, clamped multiple actually applied
  low: number; // shrunk 25th-percentile multiple (uncertainty band)
  high: number; // shrunk 75th-percentile multiple
  examples: { name: string; symbol: string | null; mcap: number; tvl: number; ratio: number }[];
}

export interface PeerBook {
  globalMedian: number;
  pricedPeers: number;
  byCategory: Map<string, PeerStats>;
}

/** Shrink a category statistic toward the global median in log space. */
function shrink(stat: number, n: number, global: number): number {
  if (n === 0 || stat <= 0) return global;
  return Math.exp((n * Math.log(stat) + 4 * Math.log(global)) / (n + 4));
}

/**
 * Price every category from the snapshot's tokenized protocols: those with a
 * recorded market cap. Ratios are winsorised to [0.01, 4] so a protocol with
 * a huge cap on dust TVL cannot drag its category.
 */
export function buildPeerBook(snapshot: Snapshot): PeerBook {
  const priced = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratio = (p: Protocol) => clamp(p.mcap_usd! / p.tvl_usd, 0.01, 4);
  const globalMedian = median(priced.map(ratio));

  const groups = new Map<string, Protocol[]>();
  for (const p of priced) {
    const key = p.category ?? 'Uncategorised';
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  const byCategory = new Map<string, PeerStats>();
  for (const [category, members] of groups) {
    const ratios = members.map(ratio).sort((a, b) => a - b);
    const n = members.length;
    const multiple = clamp(shrink(median(ratios), n, globalMedian), 0.03, 1.2);
    // Uncertainty widens as evidence thins: a one-peer category gets at
    // least a x/1.47 .. x1.47 band, a fifteen-peer one only x/1.08 .. x1.08.
    const widen = 1 + 1.4 / (n + 2);
    byCategory.set(category, {
      category,
      peers: n,
      rawMedian: median(ratios),
      multiple,
      low: clamp(Math.min(shrink(quantile(ratios, 0.25), n, globalMedian), multiple / widen), 0.02, multiple),
      high: clamp(Math.max(shrink(quantile(ratios, 0.75), n, globalMedian), multiple * widen), multiple, 2.5),
      examples: [...members]
        .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
        .slice(0, 4)
        .map((p) => ({ name: p.name, symbol: p.symbol, mcap: p.mcap_usd!, tvl: p.tvl_usd, ratio: ratio(p) })),
    });
  }
  return { globalMedian, pricedPeers: priced.length, byCategory };
}

function peerStatsFor(book: PeerBook, category: string | null): PeerStats {
  const hit = book.byCategory.get(category ?? 'Uncategorised');
  if (hit) return hit;
  // No tokenized peer in this category: price at the global median and say so.
  return {
    category: category ?? 'Uncategorised',
    peers: 0,
    rawMedian: 0,
    multiple: clamp(book.globalMedian, 0.03, 1.2),
    low: clamp(book.globalMedian * 0.45, 0.02, 1),
    high: clamp(book.globalMedian * 2.1, 0.05, 2),
    examples: [],
  };
}

// ---------------------------------------------------------------- eligibility

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Records no token in the snapshot (a record, never proof of absence). */
export const recordsNoToken = (p: Protocol) => p.gecko_id === null && p.symbol === null;

/**
 * Board-eligible: records no token and is not a wrapped, staked or bridged
 * product of a token that already trades, an exchange balance, or a
 * versioned redeployment of an older protocol.
 */
export function isEligible(p: Protocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (/\s[Vv]?\d+(\.\d+)?$/.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

// ---------------------------------------------------------------- scoring

export interface Scored {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl: number;
  change7d: number | null;
  ageDays: number | null; // days tracked with no token recorded
  listedAt: string | null;
  watchlist: boolean;
  peerMultiple: number;
  peerCount: number;
  peerRawMedian: number;
  growthFactor: number;
  ageFactor: number;
  breadthFactor: number;
  baseValue: number; // TVL x peer multiple, before adjustments
  implied: number;
  bandLow: number;
  bandHigh: number;
  confidence: 'A' | 'B' | 'C';
  confidenceWhy: string;
  peers: PeerStats['examples'];
  farmSteps: string[];
}

export function scoreProtocol(p: Protocol, snapshot: Snapshot, book: PeerBook): Scored {
  const stats = peerStatsFor(book, p.category);
  const asOf = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  const ageDays = p.listed_at === null ? null : Math.max(0, Math.round((asOf - Date.parse(`${p.listed_at}T00:00:00Z`)) / DAY));

  const growthFactor = p.change_7d === null ? 1 : 1 + 0.35 * Math.tanh(p.change_7d / 25);
  const ageFactor = ageDays === null ? 0.86 : 0.72 + 0.28 * (1 - Math.exp(-ageDays / 730));
  const breadthFactor = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 10);
  const baseValue = p.tvl_usd * stats.multiple;
  const adjust = growthFactor * ageFactor * breadthFactor;
  const implied = Math.max(1, Math.round(baseValue * adjust));

  // Confidence grades the evidence, not the upside: priced peers in the
  // category, a known listing date, a reported 7d change, and real scale.
  let points = 0;
  const why: string[] = [];
  if (stats.peers >= 6) { points += 2; why.push(`${stats.peers} priced peers`); }
  else if (stats.peers >= 2) { points += 1; why.push(`${stats.peers} priced peers`); }
  else why.push(stats.peers === 1 ? 'only 1 priced peer' : 'no priced peer in category');
  if (ageDays !== null) points += 1; else why.push('listing date unreported');
  if (p.change_7d !== null) points += 1; else why.push('7d change unreported');
  if (p.tvl_usd >= 50_000_000) points += 1;
  const confidence = points >= 4 ? 'A' : points >= 3 ? 'B' : 'C';

  return {
    slug: p.slug,
    name: p.name,
    category: p.category ?? 'Uncategorised',
    chains: p.chains,
    tvl: p.tvl_usd,
    change7d: p.change_7d,
    ageDays,
    listedAt: p.listed_at,
    watchlist: snapshot.watchlist.includes(p.slug),
    peerMultiple: stats.multiple,
    peerCount: stats.peers,
    peerRawMedian: stats.rawMedian,
    growthFactor,
    ageFactor,
    breadthFactor,
    baseValue: Math.round(baseValue),
    implied,
    bandLow: Math.max(1, Math.round(p.tvl_usd * stats.low * adjust)),
    bandHigh: Math.max(implied, Math.round(p.tvl_usd * stats.high * adjust)),
    confidence,
    confidenceWhy: why.join(' · '),
    peers: stats.examples,
    farmSteps: farmPlan(p),
  };
}

// ---------------------------------------------------------------- farm plans
// Concrete, category-shaped plans. Amounts scale with protocol size: a whale
// protocol needs a bigger footprint to be noticed than a $6M one. Every step
// states its cost and cadence; none promises an airdrop, because the
// snapshot records no token and no plan can change that.

function sizeTier(tvl: number): { seed: string; monthly: string; label: string } {
  if (tvl >= 500_000_000) return { seed: '$2,500-$5,000', monthly: '$500-$1,000/mo', label: 'large' };
  if (tvl >= 100_000_000) return { seed: '$1,000-$2,500', monthly: '$250-$500/mo', label: 'mid-size' };
  if (tvl >= 25_000_000) return { seed: '$500-$1,000', monthly: '$100-$250/mo', label: 'small' };
  return { seed: '$250-$500', monthly: '$50-$100/mo', label: 'early' };
}

const cheapChain = (p: Protocol) =>
  p.chains.find((c) => !/ethereum/i.test(c)) ?? p.chains[0] ?? 'its cheapest chain';

type Playbook = (p: Protocol, t: ReturnType<typeof sizeTier>, chain: string) => string[];

const PLAYBOOKS: Record<string, Playbook> = {
  Lending: (p, t, chain) => [
    `Supply ${t.seed} of a major stablecoin or ETH into ${p.name} on ${chain} and leave it earning for at least 90 days; cost is the capital plus ~$2-10 gas, time 20 minutes to set up.`,
    `Borrow 30-50% against that collateral and repay in full twice over the next 60 days, so the account shows both sides of the market; budget ~$5-20 in gas and interest per cycle.`,
    `Add ${t.monthly} of fresh supply each month instead of one lump sum, building a deposit history that survives a snapshot taken on any single day.`,
    `Use a second market or a second chain deployment of ${p.name} with at least $100 for 30+ days; breadth across markets is cheap (~$5 gas) and hard to fake later.`,
    `Vote or delegate in any governance forum, points dashboard or testnet ${p.name} runs, 15 minutes a week; off-chain participation is often weighted and costs nothing but time.`,
    `Review monthly: if TVL falls 30%+ or a token is announced, stop adding and withdraw gradually over 2-4 weeks rather than in one exit transaction.`,
  ],
  Dexs: (p, t, chain) => [
    `Provide ${t.seed} of liquidity to a major pair on ${p.name} (${chain}) and keep the position open 90+ days; expect impermanent-loss risk on volatile pairs, prefer stable/stable or ETH/stable.`,
    `Swap $100-$500 through ${p.name} once a week for 8-12 weeks, varying pairs and sizes; each swap costs ~$0.10-3 in gas plus 0.05-0.3% fees, roughly $40-120 total.`,
    `Add ${t.monthly} to the LP position monthly and claim/re-stake any fees instead of withdrawing them, compounding the on-chain footprint.`,
    `Try every product surface ${p.name} ships (limit orders, perps, aggregator, testnet) with $25-$100 each; early-feature users are a classic eligibility cohort, cost under $20 in fees.`,
    `Hold the LP position through at least one volatile week without pulling it; duration under stress is the signal sybil filters cannot manufacture cheaply.`,
    `Track weekly volume and TVL: if both halve within a month, cut the position by half and reassess before adding more.`,
  ],
  Derivatives: (p, t, chain) => [
    `Deposit ${t.seed} of margin collateral into ${p.name} on ${chain} and keep it there 90+ days; cost is capital at risk plus ~$2-10 gas to fund the account.`,
    `Trade small, real size weekly for 8-12 weeks ($200-$1,000 notional, low leverage), paying roughly $5-30 total in fees; volume history matters more than PnL, so do not chase it.`,
    `Provide liquidity to the vault or insurance fund with 20-30% of the deposit if ${p.name} offers one, for 60+ days; read the loss-sharing terms first, this capital can be drawn on.`,
    `Use limit orders, TP/SL and any points or referral program ${p.name} runs; feature breadth costs minutes, not money.`,
    `Keep margin utilisation moderate and never let the account liquidate; a clean 3-month history beats a blown-up whale account in most eligibility reviews.`,
    `Reassess monthly against open interest: if OI falls 40%+ from entry, withdraw half and wait for the trend to turn.`,
  ],
  RWA: (p, t, chain) => [
    `Buy or mint ${t.seed} of ${p.name}'s tokenised asset on ${chain} after completing any KYC it requires; allow 30-60 minutes for onboarding and keep documents ready.`,
    `Hold for at least two distribution or yield cycles (typically 60-90 days) and reinvest payouts rather than cashing out, so the holding period is unambiguous.`,
    `Add ${t.monthly} on a fixed monthly date; steady accumulation reads as a real holder, not a snapshot farmer.`,
    `Use the asset as collateral or in a liquidity pool inside ${p.name}'s ecosystem with $100+ for 30 days if supported, showing second-order usage.`,
    `Join investor calls, governance or community channels and keep the same wallet throughout; identity continuity is worth more than extra wallets here.`,
    `Check redemption terms quarterly: know the notice period and fees before you need the exit, and stop adding if attestations or audits lapse.`,
  ],
  'Risk Curators': (p, t, chain) => [
    `Deposit ${t.seed} into a vault curated by ${p.name} on ${chain} (via its underlying lending market) and hold 90+ days; cost is capital plus ~$5-15 gas.`,
    `Spread across two or three of ${p.name}'s vaults or risk tiers with at least $250 each, so the footprint is curator-wide, not one vault deep.`,
    `Add ${t.monthly} monthly and reinvest yield; curator points, where they exist, usually weight time-weighted balance, so duration beats size spikes.`,
    `Follow ${p.name}'s risk reports and allocation changes monthly (15 minutes); moving with a curator's reallocation shows an engaged depositor, and protects capital.`,
    `Use the same wallet on a second chain deployment of ${p.name} with $100+ for 30 days to register multi-chain presence cheaply.`,
    `Exit trigger: if a curated market takes a bad-debt event or yields compress below base rates for 2 months, withdraw over 2 weeks and rotate.`,
  ],
  'Onchain Capital Allocator': (p, t, chain) => [
    `Deposit ${t.seed} into a ${p.name} vault or strategy on ${chain} and stay allocated 90+ days; read the strategy's assets and withdrawal queue before funding (~$5-15 gas).`,
    `Split across two strategies with different risk profiles, at least $250 each, rather than concentrating in the highest-yield one.`,
    `Top up ${t.monthly} on a monthly schedule and let yield compound inside the vault; time-weighted balance is the metric allocators can measure.`,
    `Bridge or deposit from a second chain ${p.name} supports with $100+ once, proving cross-chain usage for ~$2-8 in bridge fees.`,
    `Track the vault's underlying allocations monthly; if it rotates into illiquid or unaudited markets, halve the position within a week.`,
    `Keep one wallet and a clean history for the full period; splitting across fresh wallets dilutes exactly the record this farm is building.`,
  ],
  Yield: (p, t, chain) => [
    `Stake or deposit ${t.seed} into ${p.name}'s core yield product on ${chain} and hold 90+ days; compare the quoted APY against its source before committing.`,
    `Compound rewards weekly instead of claiming to a wallet; each compound is ~$0.50-5 gas, roughly $10-40 over a quarter.`,
    `Add ${t.monthly} monthly on a fixed date to build a time-weighted balance rather than a single snapshot-day spike.`,
    `Use a second product or chain deployment of ${p.name} with $100+ for 30 days; product breadth is a cheap, durable signal.`,
    `If ${p.name} runs points, quests or a testnet, complete them with the same wallet, 20 minutes a week, at near-zero cost.`,
    `Review monthly: if real yield (excluding incentives) turns negative for 4 straight weeks, withdraw half and reassess.`,
  ],
  'Yield Aggregator': (p, t, chain) => [
    `Deposit ${t.seed} into a flagship ${p.name} vault on ${chain} and hold 90+ days; check the vault's strategy and performance fee first (~$5-15 gas).`,
    `Add a second vault in a different asset class with $250+ so usage is not single-strategy.`,
    `Top up ${t.monthly} monthly and auto-compound; aggregators measure time-weighted deposits, so consistency beats one large deposit.`,
    `Migrate or rebalance once when ${p.name} launches a new vault version, early movers are a recognisable cohort and it costs one transaction.`,
    `Use any governance, points or boost program ${p.name} offers with the same wallet, 15 minutes a week.`,
    `Exit if the vault underperforms its underlying base rate for 2 consecutive months after fees; rotate, do not chase headline APY.`,
  ],
  CDP: (p, t, chain) => [
    `Open a collateralised position in ${p.name} on ${chain} with ${t.seed} of collateral at a conservative ratio (keep liquidation at least 40% away) and hold 90+ days.`,
    `Mint a modest amount of the stablecoin and actually use it: swap, LP or spend $100+ rather than leaving it idle, then repay half after 30 days.`,
    `Add collateral ${t.monthly} monthly and keep the health factor boring; a position that never nears liquidation is the record you want.`,
    `Provide liquidity for the stablecoin in a major pool with $250+ for 60 days if ${p.name} incentivises it, earning fees while deepening the peg.`,
    `Participate in risk-parameter governance or forums monthly; CDP protocols weight engaged minters when they design distributions.`,
    `Watch the peg and collateral mix weekly: if the stablecoin trades 2%+ off peg for a week, repay debt and cut exposure by half.`,
  ],
  Payments: (p, t, chain) => [
    `Route real payments through ${p.name} on ${chain}: start with ${t.seed} of working balance and make at least 8-12 genuine transfers over 90 days.`,
    `Use it for a recurring payment (a subscription, a contractor, a friend you actually owe) monthly; regularity is the signal, amounts can be $20-$200.`,
    `Open channels, accounts or cards ${p.name} offers and keep them funded for 60+ days rather than opening and abandoning them.`,
    `Bring one counterparty: pay someone who then transacts onward, since payment networks weight two-sided usage and it costs nothing extra.`,
    `Try each new rail or integration ${p.name} ships with a $10-$50 test payment in its first month.`,
    `Keep records of fees paid; if monthly cost exceeds the value of usage for 2 months, scale back to a minimal presence.`,
  ],
};

const GENERIC: Playbook = (p, t, chain) => [
  `Put ${t.seed} to work in ${p.name}'s core product on ${chain} (deposit, stake or provide liquidity, whichever is native) and hold the position 90+ days; budget ~$5-15 in gas to enter.`,
  `Use the product weekly for 8-12 weeks in small, varied amounts ($25-$250 per action) so the account shows a habit, not a single snapshot-day deposit.`,
  `Add ${t.monthly} on a fixed monthly date; time-weighted balance is the metric most distribution designs can actually measure.`,
  `Touch a second surface of ${p.name} (another chain, product, testnet or points program) with $100+ or 20 minutes a week, whichever it asks for.`,
  `Keep one wallet for the whole farm and join its governance or community channels; continuity is worth more than extra wallets.`,
  `Review monthly against TVL and activity: if both fall 40%+ from entry, halve the position; if a token is announced, follow the official claim path only.`,
];

export function farmPlan(p: Protocol): string[] {
  const playbook = PLAYBOOKS[p.category ?? ''] ?? GENERIC;
  return playbook(p, sizeTier(p.tvl_usd), cheapChain(p));
}

// ---------------------------------------------------------------- board

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string;
  tvl: number;
  mcap: number;
  ratio: number;
  change7d: number | null;
}

export interface Radar {
  asOf: string;
  source: string;
  floorUsd: number;
  totalProtocols: number;
  watchlistSize: number;
  pricedPeers: number;
  globalMedian: number;
  rows: Scored[];
  live: LiveRow[];
  categories: { name: string; peers: number; rawMedian: number; multiple: number }[];
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const book = buildPeerBook(snapshot);
  const watch = new Set(snapshot.watchlist);
  // Every eligible pre-token protocol, plus any watchlist slug the eligibility
  // rule would have missed (the watchlist is a floor, never dropped).
  const chosen = new Map<string, Protocol>();
  for (const p of snapshot.protocols) if (isEligible(p) || watch.has(p.slug)) chosen.set(p.slug, p);

  const rows = [...chosen.values()]
    .map((p) => scoreProtocol(p, snapshot, book))
    .sort((a, b) => b.implied - a.implied || b.tvl - a.tvl || a.slug.localeCompare(b.slug));

  const board: BoardRow[] = rows.map((r, i) => ({
    slug: r.slug,
    name: r.name,
    rank: i + 1,
    implied_value_usd: r.implied,
    farm_steps: r.farmSteps,
  }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, 48)
    .map((p) => ({
      slug: p.slug, name: p.name, symbol: p.symbol,
      category: p.category ?? 'Uncategorised', tvl: p.tvl_usd,
      mcap: p.mcap_usd!, ratio: p.mcap_usd! / Math.max(1, p.tvl_usd),
      change7d: p.change_7d,
    }));

  const categories = [...book.byCategory.values()]
    .map((s) => ({ name: s.category, peers: s.peers, rawMedian: s.rawMedian, multiple: s.multiple }))
    .sort((a, b) => b.peers - a.peers || a.name.localeCompare(b.name));

  return {
    board,
    radar: {
      asOf: snapshot.as_of,
      source: snapshot.source,
      floorUsd: snapshot.floor_usd,
      totalProtocols: snapshot.protocols.length,
      watchlistSize: snapshot.watchlist.length,
      pricedPeers: book.pricedPeers,
      globalMedian: book.globalMedian,
      rows,
      live,
      categories,
    },
  };
}

/**
 * The dashboard's data file: one assignment, no network, deterministic bytes.
 * Farm steps are omitted here -- the page regenerates them from the same
 * category playbooks (dashboard/app.js), so board and page cannot drift in
 * substance, and data.js stays lean.
 */
export function dataScript(radar: Radar): string {
  const lean = { ...radar, rows: radar.rows.map(({ farmSteps: _steps, ...row }) => row) };
  return `window.RADAR = ${JSON.stringify(lean)};\n`;
}

/** Self-check mirroring the gate's board rules; returns the first issue. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `rows=${board.length}`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Infinity;
  for (const [i, r] of board.entries()) {
    if (r.rank !== i + 1) return `rank gap at ${r.slug}`;
    if (!slugs.has(r.slug) || seen.has(r.slug)) return `slug ${r.slug}`;
    seen.add(r.slug);
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `value ${r.slug}`;
    if (r.implied_value_usd > prev) return `values rise at ${r.slug}`;
    prev = r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `steps ${r.slug}`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `step length ${r.slug}`;
  }
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist missing ${slug}`;
  return null;
}
