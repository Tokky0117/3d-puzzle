// Store only the first clear and the latest ratings for this trial.
export function createFirstClearFeedback(io) {
 const saved = io.read();
 const records = saved?.version === 2 ? saved.records : {};
 let current;
 function update(fields) {
  if (!current) return false;
  const next = {...records[current], ...structuredClone(fields)};
  if (!io.write({version: 2, records: {...records, [current]: next}})) return false;
  records[current] = next;
  return true;
 }
 return {
  start(id) { current = id; },
  pause() {},
  resume() {},
  record(type, payload) {
   if (type !== 'clear' || records[current]?.firstClear) return;
   return update({firstClear: {moves: payload.moves, path: payload.path, optimal: payload.optimal}});
  },
  firstClear(id) { return records[id]?.firstClear ?? null; },
  rating(id) { return records[id]?.rating ?? null; },
  submit(rating) { return update({rating}); },
  revise(rating) { return update({rating}); },
  snapshot() {
   return structuredClone({version: 2, protocol: {shortestVisible: true, solutionVisible: false}, records});
  },
 };
}
