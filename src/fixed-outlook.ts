import { addMonth, cardForPurchase, cardPaymentDate, cycleYm, recurringDate } from './utils';
import type { Card, Sub, Entry, UpcomingDebit } from './utils';

type Bill = { id: string; date: string; amount: number; card?: string };
type Kind = 'confirmed' | 'expected' | 'atRisk';
type Line = {
  subId: string; name: string; kind: Kind; amount: number; chargeDate: string;
  annual: boolean; paymentDate: string; card: string; paymentPeriod: string; approximatePeriod: boolean;
  budgetOnly?: boolean; reason: string; sourceId?: string;
};
type Options = {
  today: string; cards?: Card[]; cutoffDay?: number;
  // 利用期間のみ確認済みで、次回購入の根拠がない契約
  prepaidIds?: ReadonlySet<string>;
  // 同一利用者・同一取得元で、明示削除・返金・終了などを除いた年払いの照合候補のみ。
  annualWatch?: readonly Sub[];
  refunds?: ReadonlyMap<string, readonly Bill[]>;
  inferredAnnual?: ReadonlyMap<string, Sub>;
  statementComplete?: (card:string, renewal:string) => boolean;
  collection?: 'complete' | 'partial' | 'unknown';
};
const iso = (v: unknown): v is string => typeof v === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v))
  && new Date(v).toISOString().slice(0, 10) === v;
const validBill = (v: unknown): v is Bill => {
  const b = v as Partial<Bill> | null;
  return !!b && typeof b.id === 'string' && !!b.id && iso(b.date)
    && typeof b.amount === 'number' && Number.isSafeInteger(b.amount) && b.amount > 0
    && (b.card === undefined || typeof b.card === 'string');
};

// 直前の2か月に同じ組合せで反復し、直近月で一部だけ確認できた場合に限定。
// 金額・カード・日付が合わなければ値上げや契約変更と区別できない。
function missingParts(history: Bill[], latest: Bill[], last: string) {
  if (!latest.length || !last) return [];
  const month = last.slice(0,7);
  const previous = (n: number) => history.filter(b => b.date.slice(0,7) === addMonth(month, -n));
  const common = previous(1), earlier = previous(2);
  if (common.length <= latest.length || common.length !== earlier.length) return [];
  function remaining(rows: Bill[], subset: Bill[]) {
    const rest = rows.slice();
    for (const b of subset) {
      const i = rest.findIndex(r => b.amount === r.amount && b.card === r.card
        && Math.abs(Number(b.date.slice(8)) - Number(r.date.slice(8))) <= 3);
      if (i < 0) return null;
      rest.splice(i,1);
    }
    return rest;
  }
  if (!remaining(earlier, common)) return [];
  return remaining(common, latest) ?? [];
}

function prepaid(plan: string) {
  const label = plan.normalize('NFKC');
  if (/前払/.test(label)) return true;
  if (/毎月|月額|か月目|ヶ月目/.test(label)) return false;
  return /(?:^|[^0-9])(?:[2-9]|[1-9][0-9]+)\s*[かヶカ箇]月/.test(label);
}

// 確定は明細上の利用額。支払月の割当は予測であり、口座引落済みを意味しない。
// 固定費見通し用の候補。台帳や保存済みの契約には反映しない。
export function fixedOutlook(subs: readonly Sub[], ym: string, options: Options) {
  const { today, cards = [], cutoffDay = 0, annualWatch = [], prepaidIds } = options;
  if (!iso(today) || !iso(ym + '-01')) throw new RangeError('Invalid date');
  const lines: Line[] = [];
  const unpriced = new Set<string>();
  const review = new Map<string, Set<string>>();
  const flag = (s: Sub, message: string) => {
    if (!review.has(s.id)) review.set(s.id, new Set());
    review.get(s.id)!.add(message);
  };
  const hold = (s: Sub, message: string) => {
    unpriced.add(s.id);
    flag(s, message);
  };
  const key = (s: Sub) => String(s.subscriptionSync?.key || s.id);
  const current = new Set(subs.map(key));
  const currentIds = new Set(subs.map(s => s.id));
  const normalized = (s: Sub) => String(s.name || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
  const manualNames = new Set(subs.filter(s=>!s.subscriptionSync).map(normalized));
  const seen = new Set<string>();
  const watchOverlap = (s: Sub) => annualWatch.includes(s) && manualNames.has(normalized(s));
  const now = cycleYm(today, cutoffDay);
  const inWindow = ym >= now;
  const annual = new Map<string, {name:string; amount:number; period:string}>();
  const annualHint = (s: Sub, amount: number, period: string) => {
    if (period && (period < ym || period >= addMonth(ym,12))) return;
    const prior = annual.get(s.id);
    if (!prior || (period && (!prior.period || period < prior.period)))
      annual.set(s.id, { name:s.name, amount, period });
  };
  const place = (s: Sub, kind: Kind, amount: number, date: string,
                 account: string, reason: string, sourceId?: string) => {
    // 過去の周期から、全額返金された当月分をもう一度発生させない。
    // 反転対象があるのはこの契約・決済経路・利用月のみ。翌月の解約までは推定しない。
    if (kind !== 'confirmed' && options.refunds?.get(key(s))?.some(r =>
      r.date.slice(0,7) === date.slice(0,7) && r.amount === amount
      && (r.card || '') === account && Math.abs(Number(r.date.slice(8)) - Number(date.slice(8))) <= 3)) return;
    const card = account ? cards.find(c => c.name === account) || cardForPurchase(account, cards) : undefined;
    const due = account ? cardPaymentDate(date, card) : date;
    const paymentPeriod = due ? cycleYm(due, cutoffDay) : addMonth(date.slice(0, 7), 1);
    const isYearly = s.cycle === 'yearly' || reason === '年払いの可能性';
    if (isYearly && (!watchOverlap(s) || kind === 'confirmed')) annualHint(s, amount, paymentPeriod);
    if (paymentPeriod !== ym) return;
    if (!due) flag(s, 'カード日程不明・翌月概算');
    lines.push({subId:s.id,
      budgetOnly: !s.subscriptionSync && !s.renewal && !s.renewalDay && s.category === '通信' && s.name === '通信費', annual:isYearly, paymentDate:due, name:s.name, kind, amount, chargeDate:date, card:card?.name || account,
      paymentPeriod, approximatePeriod:!due, reason, sourceId});
  };

  function collect(s: Sub, watch: boolean) {
    const x = s.subscriptionSync;
    if (s.hidden || seen.has(key(s))) return;
    if (watch && (current.has(key(s)) || currentIds.has(s.id) || s.cycle !== 'yearly'
      || !x?.cycleKnown || x.status === 'canceled' || x.conflict || !iso(s.renewal) || !iso(x.lastChargedOn)
      || s.renewal <= x.lastChargedOn || s.renewal < addMonth(today.slice(0,7), -3) + '-01')) return;
    const overlapsManual = watch && watchOverlap(s);
    seen.add(key(s));
    // 同一サービス内の重複のみを排除。合算明細の別サービスは別々に残す。
    const bills = new Map<string, Bill>();
    const reversals = options.refunds?.get(key(s)) || [];
    let removed = false;
    if (!watch && Array.isArray(x?.history)) for (const b of x.history) {
      if (!validBill(b)) { flag(s, '明細の形式を確認'); continue; }
      if (reversals.some(r => r.id === b.id && r.date === b.date && r.amount === b.amount
          && (r.card || '') === (b.card || ''))) { removed = true; continue; }
      if (b.date <= today) bills.set(b.id, b);
    }
    const sorted = [...bills.values()].sort((a,b) => a.date.localeCompare(b.date));
    const last = sorted.at(-1)?.date || (iso(x?.lastChargedOn) && x.lastChargedOn <= today ? x.lastChargedOn : '');
    const end = iso(s.endDate) ? s.endDate : '';
    const canceled = x?.status === 'canceled' || !!x?.conflict;
    const boundary = end || (canceled && iso(x?.canceledOn) ? x.canceledOn : '');
    for (const b of sorted) {
      const afterNotice = canceled && iso(x?.canceledOn) && b.date > x.canceledOn;
      const late = !!boundary && b.date > boundary;
      const before = lines.length;
      place(s, 'confirmed', b.amount, b.date, b.card ?? s.card ?? '',
        late ? '終了後の明細' : afterNotice ? '解約手続き後の明細' : '取得済み明細', b.id);
      if (lines.length > before && (late || afterNotice))
        flag(s, late ? '終了後の明細・最終精算か要確認' : '解約手続き後の請求・最終精算か要確認');
    }
    if (x?.mailReview) flag(s,'解約メールの対象・手続きを確認');
    if (x?.conflict && !sorted.length) flag(s, '解約情報と請求が矛盾');
    if (canceled || (end && end < today) || !inWindow) return;
    if (removed && !sorted.length && !x?.manualCycle && !(Array.isArray(x?.evidence) && x.evidence.length)) {
      hold(s, '全額返金済み。次回の更新を確認'); return;
    }
    if (prepaidIds?.has(s.id) || prepaid(String(s.plan || ''))) {
      flag(s, '前払い・次回更新を確認'); return;
    }
    if (x?.likelyEnded && !x.mailReview && iso(s.renewal) && options.statementComplete?.(s.card || '',s.renewal)) {
      flag(s, '終了見込み・更新後15日間の明細に請求なし。見通しから除外');
      return;
    }
    // ポイントでのみ更新する契約と変動料金は円の定額として計上しない。
    if (s.amount === '' && (Number(x?.pointsCost) > 0 || x?.variablePrice)) return;
    if (s.cycle === 'yearly' && end && !s.renewal && !s.autoRenew && x?.activeOn) return;
    if (x?.billingGap && !x.mailReview && !x.manualCycle) return;
    const amount = Number(s.amount);
    if (String(s.amount).trim() === '' || !Number.isSafeInteger(amount) || amount < 0) {
      hold(s, '料金未確定'); return;
    }
    // 通常の1年分では周期を判定できないとき、前年の同額請求を照合する。
    const hint = options.inferredAnnual?.get(key(s));
    if (x && !x.cycleKnown && hint && hint.subscriptionSync?.lastChargedOn === last
        && !s.renewal && !end && hint.amount === amount && hint.card === s.card && iso(hint.renewal)
        && Array.isArray(x.evidence) && x.evidence.length === 0) {
      const before = lines.length;
      if (!iso(s.trialEndDate) || hint.renewal > s.trialEndDate)
        place(s, 'atRisk', amount, hint.renewal, s.card || '', '年払いの可能性');
      if (lines.length > before) flag(s, '前年と同額の請求。年払いの更新を確認');
      return;
    }
    if (x && x.cycleKnown !== true) { hold(s, '周期未確認'); return; }
    if ((s.startDate && !iso(s.startDate)) || (s.endDate && !end)
      || (s.renewal && !iso(s.renewal))) { hold(s, '日付を確認'); return; }
    const renewal = iso(s.renewal) ? s.renewal : '';
    if (!renewal && (s.cycle === 'yearly' || (x && !x.manualCycle))) {
      if (s.cycle === 'yearly') annualHint(s, amount, '');
      hold(s, '更新日未確認・月割額は支払予定に含めない'); return;
    }
    const latest = sorted.filter(b => b.date.slice(0,7) === last.slice(0,7));
    const bundled = latest.length > 1;
    if (bundled && (x?.recurringChargeCount !== latest.length || s.cycle !== 'monthly'
      || latest.reduce((sum, b) => sum + b.amount, 0) !== amount)) {
      hold(s, '複数請求の内訳を確認');
      return;
    }
    // 反復すると判断済みの組み合わせだけを明細ごとに展開し、締日またぎを保つ。
    const parts = bundled ? latest.map(b => ({
      day: Number(b.date.slice(8)), amount: b.amount, account: b.card ?? s.card ?? ''
    })) : [{ day: (!x || x.renewalEstimated) ? s.renewalDay : undefined, amount, account: s.card || '' }];
    // 新しい候補がなく保存済みの同期行がそのまま返った場合にも、古い推定を再評価。
    const overdue = !!(x?.renewalEstimated && renewal
      && Date.parse(today) - Date.parse(renewal) > 15 * 86400000);
    const risk = overdue || !!(x && (x.status !== 'observed' || !x.includeInForecast));
    // 部分的にしか取得できていない月を、残り全件の解約と解釈しない。
    if (!watch && s.cycle === 'monthly' && !x?.manualCycle && !reversals.some(r => r.date.slice(0,7) === last.slice(0,7))
        && Array.isArray(x?.evidence) && !x.evidence.length && x.renewalEstimated) {
      const start = lines.length;
      for (const missing of missingParts(sorted, latest, last)) {
        const next = recurringDate({...s, renewal:missing.date}, last.slice(0,7));
        if (!x.mailReview && options.statementComplete?.(missing.card || '', next)) {
          flag(s, '一部の請求は終了見込み・明細確認済み');
          continue;
        }
        for (let offset = -1; offset <= 3; offset++) {
          const m = addMonth(ym, -offset);
          if (m < last.slice(0,7)) continue;
          const date = recurringDate({...s, renewal: missing.date}, m);
          if ((s.startDate && date < s.startDate) || (end && date > end)
            || (iso(s.trialEndDate) && date <= s.trialEndDate)) continue;
          place(s, 'atRisk', missing.amount, date, missing.card || '', '同月の一部が未確認');
        }
      }
      if (lines.length > start) flag(s, '過去2か月の複数請求のうち一部が未確認');
    }
    const before = lines.length;
    // 年払いは参考表示用に先の11か月も調べる。支出に含めるのは対象月だけ。
    // 月末の丸めで翌々月以降の基準日がずれないよう、元の日を優先する。
    for (let offset = s.cycle === 'yearly' ? -12 : -1; offset <= 3; offset++) {
      const m = addMonth(ym, -offset);
      if (last && m <= last.slice(0,7)) continue;
      if (s.cycle === 'yearly' && m.slice(5) !== renewal.slice(5,7)) continue;
      if (watch && m !== renewal.slice(0,7)) continue;
      if (x && !x.manualCycle && renewal && m < renewal.slice(0,7)) continue;
      for (const part of parts) {
        const day = part.day;
        const anchor = day && day >= 1 && day <= 31
          ? '2000-01-' + String(day).padStart(2,'0') : renewal;
        const date = recurringDate({...s, renewal:anchor}, m);
        if ((s.startDate && date < s.startDate) || (end && date > end)
          || (iso(s.trialEndDate) && date <= s.trialEndDate)) continue;
        const candidate = x?.possibleCharge;
        if (validBill(candidate) && date === renewal && candidate.amount === part.amount
          && candidate.card === part.account && !bills.has(candidate.id)) {
          place(s, 'expected', candidate.amount, candidate.date, part.account, 'Apple明細と金額・時期が一致（推定）', candidate.id);
          continue;
        }
        place(s, risk ? 'atRisk' : 'expected', part.amount, date, part.account,
          risk ? '更新目安' : x ? '周期から推定' : '手入力の予定');
      }
    }
    if (overlapsManual && lines.length > before) {
      lines.splice(before);
      hold(s, '同名の手入力と年払いを照合・追加額は保留');
    } else if (risk && lines.slice(before).some(l => l.kind === 'atRisk')) {
      flag(s, watch ? '前年の明細から年払いを試算。更新の有無を確認' : '自動更新の有無を確認');
    }
  }
  for (const s of subs) collect(s, false);
  for (const s of annualWatch) collect(s, true);
  const total = (k: Kind) => lines.reduce((a,l) => a + (l.kind === k ? l.amount : 0), 0);
  const confirmed = total('confirmed'), expected = total('expected'), atRisk = total('atRisk');
  return { confirmed, expected, atRisk, unpriced:unpriced.size, base: confirmed + expected,
    ifContinued: confirmed + expected + atRisk, lines, annual:[...annual.values()],
    collection:options.collection ?? 'unknown', projectionAvailable:inWindow,
    review:[...review].map(([id,reasons]) => ({id, reasons:[...reasons]})) };
}

// 月の請求総額が確定したカードでは、同じ支払分の予定を追加しない。
// 購入明細の合計しかないカードでは、その明細に含まれない継続未確認分も見込む。
export function reconcileFixedCosts(raw: ReturnType<typeof fixedOutlook>,
  entries: Entry[], bills: UpcomingDebit[], cashOut: number, purchaseTotals: ReadonlySet<string>) {
  const recorded = new Map<string,number>();
  for (const e of entries) if (e.cat === 'card')
    recorded.set(e.item, (recorded.get(e.item) ?? 0) + Math.abs(e.amount));
  const budgets: Line[] = [], blocked: Line[] = [], lines: Line[] = [];
  const byCard = new Map<string,Line[]>();
  for (const line of raw.lines) {
    if (!byCard.has(line.card)) byCard.set(line.card, []);
    byCard.get(line.card)!.push(line);
  }
  const outstanding: {due:string; amount:number}[] = [];
  const issues = new Map(raw.review.map(row => [row.id, [...row.reasons]]));
  for (const [card, group] of byCard) {
    const pending = bills.filter(b => b.kind === 'card' && b.label === card);
    const amount = card ? recorded.get(card) ?? pending.reduce((a,b)=>a+b.amount,0) : cashOut;
    const hasCardTotal = !!card && (recorded.has(card) || pending.some(b => b.status === 'confirmed'));
    let confirmed = 0;
    for (const line of group) {
      // 日付指定のない通信費は予算枠。確定した同日請求に予算を追加しない。
      if (line.budgetOnly && pending.some(b => b.status === 'confirmed' && b.date === line.paymentDate)) {
        budgets.push(line);
        continue;
      }
      const observed = line.kind === 'confirmed' || !!line.sourceId;
      if (hasCardTotal && (!observed || confirmed + line.amount > amount)) {
        blocked.push(line);
        issues.set(line.subId, ['カードの記録・確定請求を優先。内訳を照合してください']);
        continue;
      }
      if (observed) confirmed += line.amount;
      lines.push(line);
    }
    if (hasCardTotal) continue;
    // 連携先の総額がなければ、固定費抜きで生成した引落予定は購入明細と残債のみ。
    // 残債だけの予定をサブスクの請求と相殺しない。
    const purchaseEstimate = !!card && pending.length > 0 &&
      pending.every(b => !b.fromFeed || b.source === 'installment');
    const hasPurchases = pending.some(b => purchaseTotals.has(card + '|' + b.date));
    // カード・現金ごとに確認分から照合し、残高基準日以降の残りを追跡できるようにする。
    let covered = purchaseEstimate ? (hasPurchases ? Math.min(confirmed, amount) : 0) : amount;
    const ordered = [...group].sort((a,b) =>
      Number(b.kind === 'confirmed') - Number(a.kind === 'confirmed')
      || a.paymentDate.localeCompare(b.paymentDate));
    for (const line of ordered) {
      const matched = Math.min(line.amount, covered);
      covered -= matched;
      if (line.amount > matched) outstanding.push({due:line.paymentDate, amount:line.amount-matched});
    }
  }
  const remainder = outstanding.reduce((n,p)=>n+p.amount,0);
  const sum = (kind: Kind) => lines.reduce((n,l)=>n+(l.kind === kind ? l.amount : 0),0);
  const confirmed = sum('confirmed'), expected = sum('expected'), atRisk = sum('atRisk');
  return {confirmed, expected, atRisk, total:confirmed+expected+atRisk,
    remainder, outstanding, lines, blocked, budgets, annual:raw.annual, unpriced:raw.unpriced,
    review:[...issues].map(([id,reasons])=>({id,reasons}))};
}
