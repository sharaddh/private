export function customerLookup(query: string) {
  const term = query.trim();
  return /^[+0-9 ()-]+$/.test(term)
    ? term.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '') || term
    : term;
}
