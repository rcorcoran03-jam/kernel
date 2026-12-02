// Kernel visit beacon. One request, no cookies read or written here, nothing
// stored in the browser by this file: the server sets a first-party id and
// this only reports where the visit landed.
//
// Add to a page with:  <script src="/assets/track.js" defer></script>
(function () {
  try {
    var q = new URLSearchParams(location.search);
    var payload = JSON.stringify({
      path: location.pathname,
      ref: document.referrer || '',
      utm: {
        source: q.get('utm_source') || '', medium: q.get('utm_medium') || '',
        campaign: q.get('utm_campaign') || '', content: q.get('utm_content') || '',
        term: q.get('utm_term') || ''
      }
    });
    if (navigator.sendBeacon) navigator.sendBeacon('/api/track', payload);
    else fetch('/api/track', { method: 'POST', body: payload, keepalive: true });
  } catch (e) { /* a beacon is never worth an error in the page */ }
})();
