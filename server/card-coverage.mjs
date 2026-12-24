// Call inside the existing statement collector, before publishing the same snapshot.
// Each run describes one isolated account, including its pagination and label checks.
export function withCardCoverage(snapshot, runs = []) {
  const cardCoverage = runs.map(r => {
    const {account, from, through, checkedAt} = r;
    const complete = r.ok === true && r.allPages === true && r.classificationComplete === true
      && r.uniqueAccount === true && Number.isSafeInteger(r.expectedRowCount)
      && checkedAt === snapshot.checkedAt && Array.isArray(r.rowIds)
      && r.expectedRowCount === r.rowIds.length && new Set(r.rowIds).size === r.rowIds.length
      && r.rowIds.every(id => {
        const row = snapshot.transactions?.[id];
        return row && row.id === id && id.startsWith('mf-card:') && row.account === account
          && from <= row.date && row.date <= through;
      });
    return {account, from, through, checkedAt, status:complete ? 'complete' : r.ok ? 'partial' : 'failed'};
  });
  return {...snapshot,cardCoverage};
}
