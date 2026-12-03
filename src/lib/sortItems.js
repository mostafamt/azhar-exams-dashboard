// Docs without `order` (e.g. created in the console) sort after ordered ones, then by name.
// Kept free of Firebase imports so node tests and scripts can use it.
export function sortItems(items) {
  return [...items].sort(
    (a, b) =>
      (a.order ?? Infinity) - (b.order ?? Infinity) ||
      (a.name ?? '').localeCompare(b.name ?? '', 'ar'),
  )
}
