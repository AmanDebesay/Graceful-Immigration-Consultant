// One way to find a client everywhere: name, email, our file number (GIC-2026-0012, or just 2026-0012 / 0012),
// or phone typed any way (+251 94 143 2560, 0941432560 … matched on the last 9 digits), or phone and last name
// together ("Kebrom 4375956118").
const clean = (s) => String(s || '').replace(/[%_,()*]/g, ' ').replace(/\s+/g, ' ').trim();

/** Adds the search to a Supabase query on contacts. Returns the query unchanged for an empty term. */
export function searchContacts(query, raw) {
  const t = clean(raw); if (!t) return query;
  const digits = t.replace(/\D/g, ''), words = t.split(' ').filter((w) => /\p{L}/u.test(w) && !/^gic-?\d*$/i.test(w));
  if (/^(gic-?)?\d{4}-\d{1,6}$/i.test(t) || /^gic/i.test(t)) return query.ilike('file_no', `%${t.replace(/^gic-?/i, '')}%`);
  if (digits.length >= 6 && words.length) {   // phone + name
    let q = query.like('phone_key', `%${digits.slice(-9)}%`);
    words.forEach((w) => (q = q.ilike('full_name', `%${w}%`)));
    return q;
  }
  if (digits.length >= 6 && digits.length === t.replace(/[\s+\-.]/g, '').length) return query.or(`phone_key.like.%${digits.slice(-9)}%,file_no.ilike.%${digits}%`);
  const like = `%${t}%`;
  return query.or(`full_name.ilike.${like},email.ilike.${like},phone.ilike.${like},file_no.ilike.${like}`);
}
