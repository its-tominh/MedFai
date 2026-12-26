// Nhớ kết quả đọc trong vài giây ngay trong tiến trình: nhiều người hỏi cùng một thứ thì cơ sở dữ liệu chỉ phải trả lời một lần.
export function createShortCache({ ttlMs, maxEntries = 200, now = Date.now }) {
  const entries = new Map();

  return {
    // `keep(value)` = false: trả kết quả nhưng không nhớ (ví dụ quiz còn là bản nháp).
    get(key, load, keep = () => true) {
      const known = entries.get(key);
      if (known && now() < known.until) return known.promise;
      const entry = { until: now() + ttlMs };
      const forget = () => { if (entries.get(key) === entry) entries.delete(key); };
      entry.promise = Promise.resolve().then(load).then((value) => {
        if (!keep(value)) forget();
        return value;
      }, (err) => {
        forget();
        throw err;
      });
      entries.delete(key);
      entries.set(key, entry);
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value);
      return entry.promise;
    },
    delete(key) { entries.delete(key); },
    clear() { entries.clear(); },
  };
}
