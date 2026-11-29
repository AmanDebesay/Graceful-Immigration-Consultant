// Consultation prices on every page come from the dashboard (Products & Services), so a price change there
// shows everywhere on the website. The page text holds the last known price as a fallback.
(function () {
  var els = document.querySelectorAll('[data-fee]');
  if (!els.length) return;
  function apply(p) {
    for (var i = 0; i < els.length; i++) {
      var v = Number(p[els[i].getAttribute('data-fee')]);
      if (v > 0) els[i].textContent = '$' + (v % 1 ? v.toFixed(2) : v);
    }
  }
  try {
    var c = JSON.parse(sessionStorage.getItem('gi_fees') || 'null');
    if (c && Date.now() - c.t < 5 * 60000) { apply(c.p); return; }
  } catch (e) { /* private window */ }
  fetch('https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/booking', {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'sb_publishable_ZcaXkELPK820lTD41ffw2Q_iMTta3uT' },
    body: JSON.stringify({ action: 'services' })
  }).then(function (r) { return r.json(); }).then(function (j) {
    var p = {};
    (j.services || []).forEach(function (s) { if (s.price > 0) p[s.minutes] = Number(s.price); });
    apply(p);
    try { sessionStorage.setItem('gi_fees', JSON.stringify({ t: Date.now(), p: p })); } catch (e) { /* ignore */ }
  }).catch(function () { /* keep the printed price */ });
})();
