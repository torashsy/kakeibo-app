import { usePageNavigation, pageLabel, homeSections } from "./page-navigation";
import { useHorizontalSwipe } from "./use-horizontal-swipe";
import { normalizePoints } from "./deadlines";
import "./layout.css";
import "./components/signal-charts.css";
import React, { useState, useEffect, useMemo } from "react";
import { MUTED, DEFAULT_THEME, themeVars, migrateTheme } from './theme.js';
import { forecastPeriods } from "./forecast";
import { recordedCards, fyStartOf, planMonths, ymLabel, uid, cycleEndDate, balancesAsOf, balTotalAsOf, INTERNAL_TRANSFER_ITEM, addMonth, evalAmount, decodeImportPayload, currentCycleYm, periodLabel, periodRange, migrateEntry, migrateConfig, migrateCard, migratePlan, DEFAULT_CONFIG, acctRole, shouldReplaceBalance, DEFAULT_CARDS, SEED_ENTRIES, SEED_DEBT, SEED_MEMOS, SEED_SUBS, SEED_PLAN, computeSummary, rollForwardSubs, toggleMonthClosed } from './utils';
import { styles } from './styles.js';
import { Summary } from './components/summary.jsx';
const Detail=React.lazy(()=>import("./components/detail.jsx").then(m=>({default:m.Detail})));
import { CardList } from './components/cards.jsx';
import { Recurring } from './components/recurring.jsx';
import { PlanView } from './components/plan.jsx';
import { Settings, ThemeEditor } from './components/settings.jsx';
import { PickCategory, SalaryForm, SalaryEditForm, CardForm, AccountForm } from './components/forms.jsx';
const ImportSheet = React.lazy(()=>import("./components/import.jsx").then(m=>({default:m.ImportSheet})));
const MonthlyClose = React.lazy(()=>import("./components/monthly.jsx").then(m=>({default:m.MonthlyClose})));
import { Icon } from './icons.jsx';
import { localOwner, pendingCount, getSyncState, onSyncChange, onFinanceAuthChange, isFinanceSessionCurrent, readFinanceFeed } from './storage.js';
import { mergeFinanceObservations } from './finance';
import { FinanceFeedPanel } from './components/finance-feed.jsx';
import { normalizeContracts, unlinkMissingSubscriptions } from './contracts';
import { reconcileSubscriptions, subscriptionToday } from './subscription-sync.js';
import {reconcileInstallments} from './installment-sync.js';
import { reconcilePoints } from './point-sync.js';

export default function App() {
  const [entries, setEntries] = useState([]);
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [cards, setCards] = useState([]);
  const [savedDebt, setDebt] = useState({});
  const [memos, setMemos] = useState([]);
  const [savedSubs, setSubs] = useState([]);
  const [contracts, setContracts] = useState([]);
  const [savedPoints, setPoints] = useState([]);
  const [plans, setPlans] = useState(SEED_PLAN);
  const [closedMonths, setClosedMonths] = useState([]);
  const [theme, setTheme] = useState(DEFAULT_THEME);
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.dark ? "#0D0E10" : "#FAFAFB");
    document.documentElement.style.backgroundColor = theme.dark ? "#0D0E10" : "#FAFAFB";
  }, [theme.dark]);
  const [loaded, setLoaded] = useState(false);
  const {page, visit, back} = usePageNavigation();
  const tab = page.tab;
  const setTab = tab => visit(tab);
  const drill = tab => visit(tab,"month",true);
  const [recurringView, setRecurringView] = useState("subs");
  // 起動時は当月を表示(その月の入力・使いすぎ判定にすぐ入れるように)。矢印で前後の月へ移動できる。
  const [ym, setYm] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
  const [sheet, setSheet] = useState(null);
  const monthSwipe = useHorizontalSwipe(direction => setYm(month => addMonth(month, direction)), !sheet);
  const contentMonthSwipe = useHorizontalSwipe(direction => setYm(month => addMonth(month, direction)), !sheet && ["today", "records", "plan"].includes(tab));
  const [importMode, setImportMode] = useState("");
  const [editing, setEditing] = useState(null);
  const [financeFeed, setFinanceFeed] = useState(null);
  const [financeState, setFinanceState] = useState({ mode: "loading", error: "" });
  const [financeSuppressed, setFinanceSuppressed] = useState([]);
  const [financeRefresh, setFinanceRefresh] = useState(0);
  const [loadedLedgerUserId, setLoadedLedgerUserId] = useState(localOwner);
  const [ledgerRevision, setLedgerRevision] = useState(0);
  const [offline,setOffline] = useState(!navigator.onLine);
  const [queued,setQueued] = useState(pendingCount);
  const [storageError,setStorageError] = useState("");
  useEffect(()=>{
    const update=()=>{setOffline(!navigator.onLine); setQueued(pendingCount()); setLoadedLedgerUserId(localOwner());};
    const off=onSyncChange(update);
    window.addEventListener("online",update);
    window.addEventListener("offline",update);
    const failed=()=>setStorageError("端末の保存に失敗しました");
    window.addEventListener("kakeibo:save-error",failed);
    return ()=>{off();window.removeEventListener("online",update);window.removeEventListener("offline",update);window.removeEventListener("kakeibo:save-error",failed);};
  },[]);

  useEffect(() => {
    (async () => {
      try {
        const [e, c, cd, d, th, mm, sb, pl, cm, fs, ct, pt] = await Promise.all([
          window.storage.get("entries", true).catch(() => null),
          window.storage.get("config", true).catch(() => null),
          window.storage.get("cards", true).catch(() => null),
          window.storage.get("debt", true).catch(() => null),
          window.storage.get("theme", true).catch(() => null),
          window.storage.get("memos", true).catch(() => null),
          window.storage.get("subs", true).catch(() => null),
          window.storage.get("plans", true).catch(() => null),
          window.storage.get("closedMonths", true).catch(() => null),
          window.storage.get("financeSuppressed", true).catch(() => null),
          window.storage.get("contracts", true).catch(() => null),
          window.storage.get("points", true).catch(() => null),
        ]);
        const rawEntries = e && e.value ? JSON.parse(e.value) : null;
        if (rawEntries) {
          const migrated = rawEntries.map(migrateEntry).filter(Boolean);
          setEntries(migrated);
          // 変換が発生していたら保存し直して永続化(臨時収入の口座移動など)
          const changed = migrated.length !== rawEntries.length || migrated.some((m, i) => !rawEntries[i] || m.cat !== rawEntries[i].cat || m.item !== rawEntries[i].item);
          if (changed) { try { window.storage.set("entries", JSON.stringify(migrated), true); } catch {} }
        } else {
          setEntries(SEED_ENTRIES.map((x) => ({ ...x, id: uid() })));
        }
        const loadedConfig = migrateConfig(c && c.value ? { ...DEFAULT_CONFIG, ...JSON.parse(c.value) } : DEFAULT_CONFIG);
        setConfig(loadedConfig);
        // 締め日(サイクル)設定があれば、起動時は「今の周期」を表示する
        if (!ledgerRevision) setYm(currentCycleYm(loadedConfig.cycleCutoffDay));
        const rawCards = cd && cd.value ? JSON.parse(cd.value) : null;
        setCards(Array.isArray(rawCards) && rawCards.length ? rawCards.map(migrateCard) : DEFAULT_CARDS);
        const rawDebt = d && d.value ? JSON.parse(d.value) : null;
        setDebt(rawDebt && typeof rawDebt === "object" ? rawDebt : SEED_DEBT);
        setTheme(migrateTheme(th?.value ? JSON.parse(th.value) : null));
        const rawMemos = mm && mm.value ? JSON.parse(mm.value) : null;
        setMemos(Array.isArray(rawMemos) ? rawMemos : SEED_MEMOS);
        const rawSubs = sb && sb.value ? JSON.parse(sb.value) : null;
        const loadedSubs = Array.isArray(rawSubs) ? rawSubs : SEED_SUBS;
        const rolledSubs = rollForwardSubs(loadedSubs);
        setSubs(rolledSubs);
        // 契約データだけが壊れていても、家計の記録を初期データへ戻さない。
        let rawContracts = [];
        try { rawContracts = ct && ct.value ? JSON.parse(ct.value) : []; } catch {}
        setContracts(unlinkMissingSubscriptions(normalizeContracts(rawContracts), rolledSubs));
        try { setPoints(normalizePoints(pt?.value ? JSON.parse(pt.value) : [])); } catch { setPoints([]); }
        // 更新日を過ぎたサブスクを自動で繰り越した場合はそのまま保存(次回起動時も同じ結果に)
        if (rolledSubs !== loadedSubs) { try { window.storage.set("subs", JSON.stringify(rolledSubs), true); } catch {} }
        const rawPlans = pl && pl.value ? JSON.parse(pl.value) : null;
        // 旧形式(カード別・口座フロー別)の計画は、簡素化モデル(収入/変動費/投資)へ移行する。
        // 固定費の算出に定期費(subs)を使うため、移行にはこの時点の subs を渡す。
        const loadedPlan = rawPlans && rawPlans.lines ? migratePlan(rawPlans, rolledSubs) : SEED_PLAN;
        setPlans(loadedPlan);
        if (rawPlans && rawPlans.lines && loadedPlan !== rawPlans) { try { window.storage.set("plans", JSON.stringify(loadedPlan), true); } catch {} }
        const rawClosed = cm && cm.value ? JSON.parse(cm.value) : null;
        setClosedMonths(Array.isArray(rawClosed) ? rawClosed : []);
        const rawSuppressed = fs && fs.value ? JSON.parse(fs.value) : [];
        setFinanceSuppressed(Array.isArray(rawSuppressed) ? rawSuppressed : []);
        setLoadedLedgerUserId(localOwner());
      } catch {
        setEntries(SEED_ENTRIES.map((x) => ({ ...x, id: uid() }))); setCards(DEFAULT_CARDS); setDebt(SEED_DEBT);
      } finally { setLoaded(true); }
    })();
  }, [ledgerRevision]);

  // iOSショートカットからの取込。共有シート→ショートカットでCSVの中身を
  // "#import=<encodeURIComponent(csv)>" に載せて開くと、取込画面が解析済みで立ち上がる。
  // ハッシュはサーバへ送られないので中身が外に出ない。読んだ後は履歴を汚さないよう即座に消す。
  const [importText, setImportText] = useState("");
  useEffect(() => {
    const readHash = () => {
      const h = window.location.hash || "";
      let text = "";
      // #import64= はCSVをそのままのバイト列(Base64)で受け取る。銀行CSVはShift_JISが多く、
      // ショートカット側で文字列にすると化けるため、文字コードの判定はこちら側で行う。
      const m64 = h.match(/[#&]import64=([^&]*)/);
      const m = h.match(/[#&]import=([^&]*)/);
      if (m64) {
        const raw = (() => { try { return decodeURIComponent(m64[1]); } catch { return m64[1]; } })();
        text = decodeImportPayload(raw);
      } else if (m) {
        try { text = decodeURIComponent(m[1].replace(/\+/g, " ")); } catch { return; }
      } else return;
      history.replaceState(null, "", window.location.pathname + window.location.search);
      if (text.trim()) { setImportText(text); setSheet("import"); }
    };
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);

  // バックグラウンド同期で別端末の更新を取り込んだら、古いReact状態を残さず再読込する。
  // 古い画面のまま編集してクラウドを巻き戻す事故を防ぐ。
  useEffect(() => {
    const applyRemoteUpdate = () => setLedgerRevision(v=>v+1);
    window.addEventListener("kakeibo:remote-update", applyRemoteUpdate);
    return () => window.removeEventListener("kakeibo:remote-update", applyRemoteUpdate);
  }, []);

  const save = (k, v) => { try { window.storage.set(k, JSON.stringify(v), true); } catch (e) { console.error(e); } };
  // Fetch bank data alongside the ledger. financeCanApply below checks both owners before use.
  useEffect(() => {
    let cancelled = false, reading = false, lastRead = 0, generation = 0;
    let previous = null;
    const refresh = async (force = false) => {
      if (!force && (reading || Date.now() - lastRead < 10000 || document.visibilityState === "hidden")) return;
      const request = ++generation;
      reading = true; lastRead = Date.now();
      try {
        const next = await readFinanceFeed(previous, cached=>{
          if(cancelled || request!==generation) return;
          previous=cached;
          setFinanceState({...cached, feed:undefined, error:""});
          setFinanceFeed(cached.feed);
        });
        if (cancelled || request !== generation) return;
        setFinanceState({ mode: next.mode, userId: next.userId, authEpoch: next.authEpoch, cached:!!next.cached, error: "" });
        previous = next;
        setFinanceFeed(next.feed);
      } catch (error) {
        if (!cancelled && request === generation) setFinanceState((old) => ({ ...old, cached:!!previous?.feed, error: String(error?.message || error) }));
      } finally { if (request === generation) reading = false; }
    };
    refresh();
    const passiveRefresh = () => refresh();
    const timer = window.setInterval(passiveRefresh, 30000);
    const off = onSyncChange(passiveRefresh);
    const offAuth = onFinanceAuthChange((userId, firstIdentity) => {
      // The in-flight initial read checks the session again before returning its data.
      if (firstIdentity && userId && reading && !previous) return;
      previous = null;
      setFinanceFeed(null); setFinanceState({ mode: "loading", error: "" });
      // Auth callbacks must return before another getSession call acquires the auth lock.
      generation += 1;
      setTimeout(() => { if (!cancelled) refresh(true); }, 0);
    });
    const reconnect=()=>refresh(true);
    window.addEventListener("online",reconnect);
    window.addEventListener("focus", passiveRefresh);
    document.addEventListener("visibilitychange", passiveRefresh);
    return () => { cancelled = true; generation += 1; clearInterval(timer); off(); offAuth(); window.removeEventListener("online",reconnect); window.removeEventListener("focus", passiveRefresh); document.removeEventListener("visibilitychange", passiveRefresh); };
  }, [financeRefresh]);
  const financeCanApply = financeState.mode === "on" && (!financeState.error || financeState.cached) && loadedLedgerUserId === financeState.userId && isFinanceSessionCurrent(financeState.userId, financeState.authEpoch);
  const subscriptionDate = subscriptionToday();
  const subscriptionFeed = financeCanApply ? financeFeed : null;
  const subs = useMemo(() => reconcileSubscriptions(savedSubs, subscriptionFeed, subscriptionDate),
    [savedSubs, subscriptionFeed, subscriptionDate]);
  const installmentMerge = useMemo(() => reconcileInstallments(savedDebt, financeCanApply ? financeFeed : null, cards, config.cycleCutoffDay || 0, closedMonths), [savedDebt, financeCanApply, financeFeed, cards, config.cycleCutoffDay, closedMonths]);
  const debt = installmentMerge.debt;
  const points = useMemo(() => reconcilePoints(savedPoints, financeCanApply ? financeFeed : null), [savedPoints, financeCanApply, financeFeed]);
  const financeMerge = useMemo(() => mergeFinanceObservations(entries, financeCanApply ? financeFeed : null, config, cards, { closedMonths, suppressed: financeSuppressed }), [entries, financeFeed, financeCanApply, config, cards, closedMonths, financeSuppressed]);
  useEffect(() => {
    if (!loaded || !financeFeed || !financeCanApply || financeState.cached || sheet || !financeMerge.changed) return;
    setEntries((previous) => {
      if (!isFinanceSessionCurrent(financeState.userId, financeState.authEpoch)) return previous;
      const merged = mergeFinanceObservations(previous, financeFeed, config, cards, { closedMonths, suppressed: financeSuppressed });
      if (merged.changed) save("entries", merged.entries);
      return merged.changed ? merged.entries : previous;
    });
  }, [loaded, financeFeed, financeCanApply, financeState.userId, financeState.authEpoch, financeState.cached, financeMerge, config, cards, closedMonths, financeSuppressed, sheet]);
  const suppressFinanceEntries = (list) => {
    const keys = list.map((e) => e.autoLogicalKey).filter(Boolean);
    if (!keys.length) return;
    setFinanceSuppressed((old) => { const next = [...new Set([...old, ...keys])]; save("financeSuppressed", next); return next; });
  };
  const commitConfig = (n) => { setConfig(n); save("config", n); };
  // カード名は entries/debt/plans/subs/memos が文字列で参照しているため、
  // 名前を変えたときは同じidのカードを比較して旧名→新名へ一括で追従させる(参照が迷子にならないように)
  const commitCards = (n, updateContractNames = true) => {
    const renames = n
      .map((c) => { const old = cards.find((x) => x.id === c.id); return old && old.name !== c.name ? { oldName: old.name, newName: c.name } : null; })
      .filter(Boolean);
    if (renames.length > 0) {
      const renameOf = (name) => { const r = renames.find((r) => r.oldName === name); return r ? r.newName : name; };
      setEntries((prev) => { const u = prev.map((e) => (e.cat === "card" && renames.some((r) => r.oldName === e.item) ? { ...e, item: renameOf(e.item) } : e)); save("entries", u); return u; });
      setDebt((prev) => { const nd = { ...prev }; for (const r of renames) { if (nd[r.oldName]) { nd[r.newName] = { ...(nd[r.newName] || {}), ...nd[r.oldName] }; delete nd[r.oldName]; } } save("debt", nd); return nd; });
      setPlans((prev) => { const nl = { ...(prev.lines || {}) }; for (const r of renames) { const ok = "card|" + r.oldName, nk = "card|" + r.newName; if (nl[ok]) { nl[nk] = nl[ok]; delete nl[ok]; } } const np = { ...prev, lines: nl }; save("plans", np); return np; });
      setSubs((prev) => { const u = prev.map((s) => (renames.some((r) => r.oldName === s.card) ? { ...s, card: renameOf(s.card) } : s)); save("subs", u); return u; });
      setMemos((prev) => { const u = prev.map((m) => (renames.some((r) => r.oldName === m.linkedCard) ? { ...m, linkedCard: renameOf(m.linkedCard) } : m)); save("memos", u); return u; });
      if (updateContractNames) {
        const renamed = contracts.map((contract) => renames.some((r) => r.oldName === contract.paymentMethod) ? { ...contract, paymentMethod: renameOf(contract.paymentMethod) } : contract);
        setContracts(renamed); save("contracts", renamed);
      }
    }
    setCards(n); save("cards", n);
  };
  // 後から見つかった口座間の振替を「口座振替」に直す(収支から外れる)
  const convertTransfers = (pairs) => setEntries((prev) => {
    const ids = new Set((pairs || []).flatMap((p) => [p.outId, p.inId]));
    const n = prev.map((e) => (ids.has(e.id) ? { ...e, item: INTERNAL_TRANSFER_ITEM } : e));
    save("entries", n); return n;
  });

  // 取引の記録だけをすべて消す(設定・カード・取込ルール・計画・定期費は残す)。
  // 取り込み直したいときのために用意。消す前にバックアップを促す。
  const clearAllEntries = () => {
    suppressFinanceEntries(entries);
    setEntries(() => { save("entries", []); return []; });
    setClosedMonths(() => { save("closedMonths", []); return []; });
  };

  const commitDebt = (n) => { setDebt(n); save("debt", n); };
  const commitMemos = (n) => { setMemos(n); save("memos", n); };
  const commitSubs = (n) => {
    const rolled = rollForwardSubs(n); setSubs(rolled); save("subs", rolled);
    const next = unlinkMissingSubscriptions(contracts, rolled);
    if (next !== contracts) { setContracts(next); save("contracts", next); }
  };
  const commitContracts = (n) => { const next = normalizeContracts(n); setContracts(next); save("contracts", next); };
  const commitPoints = (n) => { const next=normalizePoints(n); setPoints(next); save("points",next); };
  const commitContractBundle = (next) => {
    // 最終的な組を一度ずつ保存する。Reactのupdaterに保存の副作用を置かない。
    const nextSubs = next.subs === subs ? subs : rollForwardSubs(next.subs);
    const nextContracts = unlinkMissingSubscriptions(normalizeContracts(next.contracts), nextSubs);
    if (nextSubs !== subs) { setSubs(nextSubs); save("subs", nextSubs); }
    setContracts(nextContracts); save("contracts", nextContracts);
  };
  const commitPlans = (n) => { setPlans(n); save("plans", n); };
  const toggleClosedMonth = (targetYm) => { const n = toggleMonthClosed(closedMonths, targetYm); setClosedMonths(n); save("closedMonths", n); };

  // バックアップJSONからの復元。読み込み時と同じ移行・正規化を通して安全に取り込む
  const importData = (d) => {
    if (Array.isArray(d.entries)) { const m = d.entries.map(migrateEntry).filter(Boolean); setEntries(m); save("entries", m); }
    if (d.config && typeof d.config === "object") commitConfig(migrateConfig({ ...DEFAULT_CONFIG, ...d.config }));
    if (Array.isArray(d.cards)) commitCards(d.cards.map(migrateCard), false);
    if (d.debt && typeof d.debt === "object") commitDebt(d.debt);
    if (Array.isArray(d.memos)) commitMemos(d.memos);
    if (Array.isArray(d.points)) commitPoints(d.points);
    if (Array.isArray(d.subs) && Array.isArray(d.contracts)) commitContractBundle({ subs: d.subs, contracts: d.contracts });
    else if (Array.isArray(d.subs)) commitSubs(d.subs);
    else if (Array.isArray(d.contracts)) commitContracts(unlinkMissingSubscriptions(normalizeContracts(d.contracts), subs));
    if (d.plans && d.plans.lines) commitPlans(migratePlan(d.plans, Array.isArray(d.subs) ? d.subs : subs));
    if (Array.isArray(d.closedMonths)) { setClosedMonths(d.closedMonths); save("closedMonths", d.closedMonths); }
    if (Array.isArray(d.financeSuppressed)) { const values = d.financeSuppressed.filter((value) => typeof value === "string"); setFinanceSuppressed(values); save("financeSuppressed", values); }
    if (d.theme && typeof d.theme === "object") commitTheme({ ...DEFAULT_THEME, ...d.theme });
  };
  const commitTheme = (n) => { setTheme(n); save("theme", n); };

  const addEntry = (e) => { const w = { ...e, id: uid() }; setEntries((prev) => { const n = [...prev, w]; save("entries", n); return n; }); return w; };
  // 取込でまとめて追加する時用。1件ずつではなく一括で保存する。
  // 残高だけは「その月・その口座で1件」が正しいので、追加ではなく既存を差し替える
  // (同じ期間のCSVを取り込み直しても残高が二重にならないように)。
  const addEntries = (list, removeIds) => setEntries((prev0) => {
    // 後から口座間振替と判明した過去の片側は、置き換え用の記録を追加する前に外す
    const prev = removeIds && removeIds.length ? prev0.filter((x) => !removeIds.includes(x.id)) : prev0;
    const bals = list.filter((e) => e.cat === "account" && acctRole(e.item) === "bal");
    // 締め日まで届いた残高を、届いていない残高で塗り潰さない
    // (銀行アプリは暦月単位なので、取り込む順番が「翌月→当月」だと起きる)
    const skipped = new Set();
    const kept = bals.length === 0 ? prev : prev.filter((x) => {
      if (!(x.cat === "account" && acctRole(x.item) === "bal")) return true;
      const b = bals.find((b) => x.ym === b.ym && x.account === b.account);
      if (!b) return true;
      if (shouldReplaceBalance(x, b, config.cycleCutoffDay)) return false;
      skipped.add(b); return true;
    });
    const n = [...kept, ...list.filter((e) => !skipped.has(e)).map((e) => ({ ...e, id: uid() }))];
    save("entries", n); return n;
  });
  const commitImportRules = (rules) => commitConfig({ ...config, importRules: rules });
  const updateEntry = (e) => setEntries((prev) => { const n = prev.map((x) => (x.id === e.id ? e : x)); save("entries", n); return n; });
  const removeEntry = (id) => { suppressFinanceEntries(entries.filter((e) => e.id === id)); setEntries((prev) => { const n = prev.filter((x) => x.id !== id); save("entries", n); return n; }); };
  const removeEntriesByIds = (ids) => { const set = new Set(ids || []); removeEntriesMatching((x) => set.has(x.id)); };
  const removeEntriesMatching = (pred) => { suppressFinanceEntries(entries.filter(pred)); setEntries((prev) => { const n = prev.filter((x) => !pred(x)); save("entries", n); return n; }); };

  // カード/口座/給与項目の削除は、紐づく記録も一緒に消さないと
  // 「詳細」からは消えたのに「サマリ」の集計にだけ残り続ける、というズレが起きるため
  // 件数を確認のうえカスケード削除する
  const removeCard = (card) => {
    const count = entries.filter((e) => e.cat === "card" && e.item === card.name).length;
    if (count > 0 && !window.confirm(`「${card.name}」の記録が${count}件あります。カードを削除すると、それらの記録も一緒に削除されます。よろしいですか？`)) return;
    commitCards(cards.filter((c) => c.id !== card.id));
    if (count > 0) removeEntriesMatching((e) => e.cat === "card" && e.item === card.name);
    if (debt[card.name]) { const nd = { ...debt }; delete nd[card.name]; commitDebt(nd); }
    // サブスクの支払いカード・メモの紐づけも、カード削除に合わせて外す(参照先が無いまま残らないように)
    if (subs.some((s) => s.card === card.name)) commitSubs(subs.map((s) => (s.card === card.name ? { ...s, card: "" } : s)));
    if (contracts.some((contract) => contract.paymentMethod === card.name)) commitContracts(contracts.map((contract) => contract.paymentMethod === card.name ? { ...contract, paymentMethod: "" } : contract));
    if (memos.some((m) => m.linkedCard === card.name)) commitMemos(memos.map((m) => (m.linkedCard === card.name ? { ...m, linkedCard: "" } : m)));
    if (plans && plans.lines && plans.lines["card|" + card.name]) { const nl = { ...plans.lines }; delete nl["card|" + card.name]; commitPlans({ ...plans, lines: nl }); }
  };
  const removeConfigItem = (key, name) => {
    if (key === "memoCategories") { commitConfig({ ...config, memoCategories: (config.memoCategories || []).filter((x) => x !== name) }); return; }
    const pred = key === "accounts" ? (e) => e.cat === "account" && e.account === name : (e) => e.cat === "salary" && e.item === name;
    const count = entries.filter(pred).length;
    const label = key === "accounts" ? "口座" : "給与系の項目";
    if (count > 0 && !window.confirm(`「${name}」の記録が${count}件あります。${label}を削除すると、それらの記録も一緒に削除されます。よろしいですか？`)) return;
    commitConfig({ ...config, [key]: (config[key] || []).filter((x) => x !== name) });
    if (count > 0) removeEntriesMatching(pred);
  };
  const replaceSalary = (targetYm, rows) => {
    setEntries((prev) => {
      const kept = prev.filter((x) => !(x.ym === targetYm && x.cat === "salary"));
      const added = rows.filter((r) => evalAmount(r.amount) != null)
        .map((r) => { const v = Math.round(evalAmount(r.amount) || 0); return { id: uid(), ym: targetYm, cat: "salary", item: r.item, account: "", amount: r.item === "控除" ? -Math.abs(v) : v }; });
      const n = [...kept, ...added]; save("entries", n); return n;
    });
  };

  // 「今月をまとめて入力」の一括保存。給与・カード合計・月末残高を1回で反映する。
  // カードは「変えたときだけ」既存明細を1件の合計へ置き換える(触らなければ明細を保つ)。
  // 残高は口座ごとに1件へ上書き。空欄は既存を残す(消したい時は0を入れる)。
  const saveMonthlyClose = (targetYm, data) => {
    setEntries((prev) => {
      let list = prev;
      // 給与: その月の給与をまとめて置換
      list = list.filter((x) => !(x.ym === targetYm && x.cat === "salary"));
      for (const r of (data.salary || [])) {
        const v = evalAmount(r.amount); if (v == null) continue;
        const rounded = Math.round(v);
        list.push({ id: uid(), ym: targetYm, cat: "salary", item: r.item, account: "", amount: r.item === "控除" ? -Math.abs(rounded) : rounded });
      }
      // カード: 入力値が既存合計と同じなら明細を保持、違えば1件の合計へ置換
      for (const c of (data.cards || [])) {
        const v = evalAmount(c.amount); if (v == null) continue; // 空欄は現状維持
        const rounded = Math.abs(Math.round(v));
        if (rounded === (c.baseSum || 0)) continue; // 変更なし → 明細をそのまま残す
        list = list.filter((x) => !(x.ym === targetYm && x.cat === "card" && x.item === c.name));
        if (rounded > 0) list.push({ id: uid(), ym: targetYm, cat: "card", item: c.name, account: "", amount: rounded });
      }
      // 残高: 口座ごとに1件へ上書き
      for (const b of (data.balances || [])) {
        const v = evalAmount(b.amount); if (v == null) continue; // 空欄は現状維持
        list = list.filter((x) => !(x.ym === targetYm && x.cat === "account" && x.account === b.account && acctRole(x.item) === "bal"));
        list.push({ id: uid(), ym: targetYm, cat: "account", item: "残高", account: b.account, amount: Math.round(v) });
      }
      // 現金・投資・送金: カードと同じく、変えたときだけ1件の合計へ置き換える(既存明細を不用意に消さない)。
      // 投資振替は符号で方向を表すため、「投資へ入れた」=負・「投資から戻した」=正 で保存する。
      for (const f of (data.flows || [])) {
        const v = evalAmount(f.amount); if (v == null) continue; // 空欄は現状維持
        const rounded = Math.abs(Math.round(v));
        if (rounded === (f.baseSum || 0)) continue; // 変更なし
        const isInvest = f.key === "投資振替" || f.key === "投資戻し";
        const item = isInvest ? "投資振替" : f.key;
        // 投資は方向ごとに符号で持つので、同じ向きの記録だけを入れ替える。口座も一致するものだけ。
        list = list.filter((x) => !(x.ym === targetYm && x.cat === "account" && x.item === item && x.account === f.account
          && (!isInvest || (f.dir < 0 ? x.amount < 0 : x.amount > 0))));
        if (rounded > 0) list.push({ id: uid(), ym: targetYm, cat: "account", item, account: f.account, amount: f.dir < 0 ? -rounded : rounded });
      }
      save("entries", list);
      return list;
    });
  };

  const currentMonth = currentCycleYm(config.cycleCutoffDay);
  const months = useMemo(() => {
    const available = new Set(entries.map(entry => entry.ym));
    for (let offset = 0; offset < 12; offset++) available.add(addMonth(currentMonth, -offset));
    available.add(ym);
    return [...available].sort();
  }, [entries, ym, currentMonth]);
  const rangeLabel = periodRange(ym, config.cycleCutoffDay);
  const monthEntries = useMemo(() => entries.filter((e) => e.ym === ym), [entries, ym]);

  // Keep dated ledger entries intact. Use reconciled closing balances only in reports.
  const reportEntries = useMemo(() => {
    const closes = financeCanApply && financeFeed?.bankSnapshot?.closingBalances;
    if (!Array.isArray(closes)) return entries;
    let rows = entries;
    for (const close of closes) {
      if (!/^\d{4}-\d{2}$/.test(close?.ym || "") || !config.accounts.includes(close.account) ||
          !Number.isSafeInteger(close.amount) || close.asOf !== cycleEndDate(close.ym, config.cycleCutoffDay || 0)) continue;
      const same = e => e.ym === close.ym && e.cat === "account" && acctRole(e.item) === "bal" && e.account === close.account;
      if (rows.some(e => same(e) && (!e.asOf || e.asOf >= close.asOf))) continue;
      rows = rows.filter(e => !same(e)).concat({ ...close, id: "closing:" + close.ym + ":" + close.account, cat: "account", item: "残高" });
    }
    return rows;
  }, [entries, financeCanApply, financeFeed, config]);
  const reportMonth = useMemo(() => reportEntries.filter(e => e.ym === ym), [reportEntries, ym]);
  const summary = useMemo(() => computeSummary(reportMonth), [reportMonth]);
  const prevBalTotal = useMemo(() => balTotalAsOf(reportEntries, addMonth(ym, -1)), [reportEntries, ym]);

  const annualForecast = tab === "plan" || (tab === "today" && page.section === "funds");
  const monthForecastVisible = tab === "today" && page.section === "month";
  const forecasts = useMemo(() => {
    if (!loaded || (!annualForecast && !monthForecastVisible)) return {};
    return forecastPeriods({ months: annualForecast ? planMonths(fyStartOf(ym)) : [ym],
      plans, subs, entries:reportEntries, cards, debt, cutoff:config.cycleCutoffDay || 0,
      closedMonths, feed:subscriptionFeed, today:subscriptionDate });
  }, [loaded, annualForecast, monthForecastVisible, ym, reportEntries, subscriptionFeed, subscriptionDate,
      plans, subs, cards, debt, closedMonths, config.cycleCutoffDay]);

  if (!loaded) return <div style={{ ...styles.app, ...themeVars(DEFAULT_THEME), display: "flex", alignItems: "center", justifyContent: "center" }}><span style={{ color: MUTED }}>読み込み中…</span></div>;

  const monthCover = tab === "today" && homeSections.includes(page.section);
  return (
    <div className="ledger-app" style={{ ...themeVars(theme) }}>
      <header className="ledger-header" data-month-cover={monthCover}>
        <div className="ledger-heading">{page.parent && !monthCover && <button className="parent-link" onClick={back} aria-label={pageLabel(page.parent)+"に戻る"}>‹ {pageLabel(page.parent)}</button>}<h1>{pageLabel(page)}</h1></div>
        {(tab === "today" || tab === "records" || tab === "plan") && (
          <div className="month-toolbar swipe-region" {...monthSwipe}>
            <div className="ledger-month">
              <div className="month-selection">
                <strong aria-hidden="true">{periodLabel(ym, config.cycleCutoffDay)}</strong>
                <select value={ym} onChange={e => setYm(e.target.value)} aria-label="表示する月"
                  aria-describedby={rangeLabel ? "ledger-period" : undefined}>{months.map(m => <option key={m} value={m}>{periodLabel(m, config.cycleCutoffDay)}</option>)}</select>
              </div>
              {rangeLabel && <span id="ledger-period" aria-hidden="true">{rangeLabel}</span>}
              <div className="month-controls">
                <button aria-label="前の月" onClick={() => setYm(addMonth(ym, -1))}>‹</button>
                <button className="month-reset" disabled={ym === currentMonth} aria-label="今月に戻る" onClick={() => setYm(currentMonth)}>今月</button>
                <button aria-label="次の月" onClick={() => setYm(addMonth(ym, 1))}>›</button>
              </div>
            </div>
          </div>
        )}
        {(tab === "today" || tab === "records") && <button className="entry-action" onClick={() => setSheet("pick")}>＋ 記録</button>}
      </header>

      {(storageError || offline || queued>0 || financeState.cached) && <div role="status" style={{padding:"3px 20px",fontSize:12,color:MUTED}}>
        {storageError || [offline ? "オフライン" : financeState.cached ? "保存済みデータ" : "",queued ? "同期待ち "+queued+"項目" : ""].filter(Boolean).join(" · ")}
      </div>}
      <main key={tab} className="ledger-main" data-view={tab} {...contentMonthSwipe}>
        {tab === "finance" && <><FinanceFeedPanel expanded ledger={financeCanApply ? { entries, cards, memos, debt, cutoff: config.cycleCutoffDay || 0 } : null} accounts={config.accounts} feed={financeFeed} results={financeMerge.results} state={{ ...financeState, needsSync: financeState.mode === "on" && !financeCanApply }} onRefresh={() => setFinanceRefresh((n) => n + 1)} /></>}
        {tab === "today" && <Summary feed={subscriptionFeed} walletSync={subscriptionFeed?.walletSync} walletReceipts={subscriptionFeed?.walletReceipts} today={subscriptionDate} onOpenRecurring={() => { setRecurringView("subs"); drill("recurring"); }} points={points} onSavePoints={commitPoints} pointCollection={financeCanApply ? financeFeed?.pointCollection : null} pointExpiryChecks={financeCanApply ? financeFeed?.pointExpiryChecks : null} section={page.section} onSection={section=>visit("today",section,!homeSections.includes(section))} forecasts={forecasts} paySlips={financeCanApply ? financeFeed?.paySlips : null} annualTaxReports={financeCanApply ? financeFeed?.annualTaxReports : null} snapshot={financeCanApply ? financeFeed?.bankSnapshot : null} scheduledDebits={financeCanApply ? financeFeed?.bankSnapshot?.upcomingCardDebits : null} summary={summary} balancesNow={balancesAsOf(reportEntries, ym)} prevBalTotal={prevBalTotal} plans={plans} subs={subs} config={config} cards={cards} debt={debt} memos={memos} monthEntries={reportMonth} entries={reportEntries} closedMonths={closedMonths} ym={ym} onOpenPlan={() => drill("plan")} onOpenCards={() => drill("cards")} />}
        {tab === "records" && <React.Suspense fallback={<div role="status">記録を読み込み中</div>}><Detail monthEntries={monthEntries} entries={entries} ym={ym} config={config} cards={recordedCards(cards, entries)} memos={memos} onSaveMemos={commitMemos} onEdit={(e) => { setEditing(e); setSheet(e.cat === "salary" ? "salaryEdit" : e.cat); }} /></React.Suspense>}
        {tab === "plan" && <PlanView subscriptionFeed={subscriptionFeed} today={subscriptionDate} forecasts={forecasts} plans={plans} onSave={commitPlans} subs={subs} cards={cards} debt={debt} entries={reportEntries} config={config} ym={ym} closedMonths={closedMonths} onToggleClosedMonth={toggleClosedMonth} onClearEntries={clearAllEntries} onOpenRecurring={(view) => { setRecurringView(view); drill("recurring"); }} />}
        {tab === "recurring" && <Recurring simulation={plans?.mobileScenario} onSimulate={mobileScenario=>commitPlans({...plans,mobileScenario})} subs={subs} onSaveSubs={commitSubs} contracts={contracts} onSaveContracts={commitContracts} onCommitContracts={commitContractBundle} cards={cards} debt={debt} ym={ym} onSaveDebt={commitDebt} installmentReviews={installmentMerge.reviews} installmentCollection={financeCanApply ? financeFeed?.installmentCollection : null} cutoff={config.cycleCutoffDay} initialView={recurringView} />}
        {tab === "settings" && <div className="sync-link"><CloudBadge /><button onClick={()=>drill("finance")}>同期状態を見る ›</button></div>}
        {tab === "settings" && <Settings points={points} config={config} onSave={commitConfig} onConvertTransfers={convertTransfers} onRemoveEntries={removeEntriesByIds} onToggleClosedMonth={toggleClosedMonth} onClearEntries={clearAllEntries} entries={entries} cards={cards} debt={debt} memos={memos} subs={subs} contracts={contracts} plans={plans} closedMonths={closedMonths} financeSuppressed={financeSuppressed} theme={theme} onImport={importData} onOpenDesign={() => drill("design")} onOpenCards={() => drill("cards")} onRemoveItem={removeConfigItem} />}
        {tab === "design" && <ThemeEditor theme={theme} onSave={commitTheme} />}
        {tab === "cards" && <><CardList accounts={config.accounts} cards={cards} transactions={financeCanApply?financeFeed?.bankSnapshot?.transactions:null} contractAudit={financeCanApply?financeFeed?.cardInventory:null} onSaveCards={commitCards} onRemoveCard={removeCard} /></>}
      </main>

      <nav className="ledger-nav" aria-label="メインメニュー">
        <TabBtn active={tab === "today" || (tab === "cards" && page.parent?.tab === "today")} onClick={() => setTab("today")} label="ホーム" icon="summary" />
        <TabBtn active={tab === "records"} onClick={() => setTab("records")} label="記録" icon="detail" />
        <TabBtn active={tab === "plan"} onClick={() => setTab("plan")} label="計画" icon="plan" />
        <TabBtn active={tab === "recurring"} onClick={() => setTab("recurring")} label="定期費" icon="recurring" />
        <TabBtn active={tab === "settings" || tab === "finance" || tab === "design" || (tab === "cards" && page.parent?.tab === "settings")} onClick={() => setTab("settings")} label="設定" icon="settings" />
      </nav>

      {sheet === "pick" && <PickCategory onClose={() => setSheet(null)} onPick={(cat) => { setEditing(null); if (cat === "import") setImportMode(""); setSheet(cat); }} />}
      {sheet === "salary" && <SalaryForm key={ym} ym={ym} config={config} entries={entries} onClose={() => { setSheet(null); setEditing(null); }} onSave={(rows) => { replaceSalary(ym, rows); setSheet(null); }} />}
      {sheet === "salaryEdit" && <SalaryEditForm key={editing ? editing.id : "s"} editing={editing} onClose={() => { setSheet(null); setEditing(null); }} onUpdate={updateEntry} onDelete={removeEntry} />}
      {sheet === "card" && <CardForm key={editing ? editing.id : "new-card"} ym={ym} config={config} cards={cards} entries={entries} editing={editing} onClose={() => { setSheet(null); setEditing(null); }} onAdd={addEntry} onUpdate={updateEntry} onDelete={removeEntry} />}
      {sheet === "account" && <AccountForm key={editing ? editing.id : "new-account"} ym={ym} config={config} entries={entries} editing={editing} onClose={() => { setSheet(null); setEditing(null); }} onAdd={addEntry} onUpdate={updateEntry} onDelete={removeEntry} />}
      <React.Suspense fallback={null}>
      {sheet === "import" && <ImportSheet cards={cards} config={config} ym={ym} entries={entries} initialText={importText} initialMode={importMode} onAddEntries={addEntries} onSaveImportRules={commitImportRules} onSaveConfig={commitConfig} onClose={() => { setSheet(null); setImportText(""); setImportMode(""); }} />}
      {sheet === "close" && <MonthlyClose key={ym} ym={ym} config={config} cards={recordedCards(cards, monthEntries)} entries={entries} onSave={saveMonthlyClose} onClose={() => setSheet(null)} />}
      </React.Suspense>
    </div>
  );
}

// ヘッダーの同期状態表示。ログイン中のみ「☁ 同期中」、それ以外は「ローカル保存」
function CloudBadge() {
  const [state, setState] = useState({ mode: "off", status: "idle" });
  useEffect(() => {
    const refresh = () => getSyncState().then(setState).catch(() => {});
    refresh();
    return onSyncChange(refresh);
  }, []);
  const label = state.mode !== "on" ? "ローカル保存" : state.status === "syncing" ? "☁ 同期中…" : state.status === "error" ? "⚠ 同期エラー" : "☁ 同期済み";
  return <span style={{ ...styles.cloud, color: state.status === "error" ? "var(--expense)" : undefined }}>{label}</span>;
}

function TabBtn({ active, onClick, label, icon }) {
  return <button onClick={onClick} className="ledger-tab" aria-current={active ? "page" : undefined}><Icon name={icon} size={22} strokeWidth={active ? 2.1 : 1.8} /><span>{label}</span></button>;
}

