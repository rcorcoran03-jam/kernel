/* Kernel Suite: client reviews carousel
   ------------------------------------------------------------------
   TO ADD A REVIEW: copy one block in REVIEWS below, paste it at the
   end of the list, and fill it in. Nothing else needs to change; the
   tabs, arrows, dots and swiping all build themselves.

   Fields
     id        short slug, letters and dashes (used for the tab ids)
     name      reviewer's first name, as they want it shown
     business  the business name
     place     optional, e.g. "Minneapolis" (shown under the logo)
     work      optional, a few words on what Kernel did together
     quote     one string per paragraph, text exactly as given
     logo      optional image (svg/png in assets/clients/). When there is
               no logo file, set wordmark instead and it is typeset.
     wordmark  { text, style } typeset fallback; style is "serif"
               (Bitter, heavy) or "caps" (spaced small caps), and
               optional color and arch:true for an arch icon
     views     up to two screens, first is the large one:
               { src, alt, kind: "site" | "office" | "phone", label }
               Leave views empty and a quiet placeholder is shown.
     link      optional { href, text }
   ------------------------------------------------------------------ */
var REVIEWS = [
  {
    id: "french-detours",
    name: "Traci",
    business: "French Detours",
    place: "Small-group journeys through France",
    work: "Brand, plan, site + CRM, companion app",
    quote: [
      "Before working with Kate, I had plenty of passion and ideas for French Detours, but no clear direction or plan to bring them together. Kate took the time to understand my business, my dreams, and what matters to me. Through thoughtful questions and careful listening, she helped turn the ideas in my head into a clearly defined brand and a comprehensive, practical plan.",
      "What surprised me was the care and detail—from tailored marketing messages and sample emails to tools that will make running my business easier. Her creative approach made me feel that she understood not just my vision, but who I am.",
      "What once felt scattered and overwhelming now feels clear, cohesive, and achievable."
    ],
    logo: null, // no French Detours logo file in the repo yet
    wordmark: { text: "French Detours", style: "caps", arch: true, color: "#2E3A44" },
    views: [
      { src: "assets/work/french-detours-new-site.jpg", kind: "site", label: "New site", alt: "The new French Detours site: France inspires a different way of moving through the world" },
      { src: "assets/work/french-detours-app.jpg", kind: "phone", label: "Companion app", alt: "Companion app home screen counting down to a journey to Nice, with a getting-ready checklist" }
    ],
    link: { href: "/Lab#work", text: "See the work" }
  },
  {
    id: "lunisa-arts",
    name: "Rocky",
    business: "Lunisa Arts",
    place: "Minneapolis",
    work: "Two brands, pricing, commissions, back office",
    quote: [
      "Working with Kate feels like having someone right beside you who can help you see a way forward when you’re too close to everything to see it yourself. She asks thoughtful questions, listens closely, and helps you untangle what’s keeping you stuck—in your work and in your life.",
      "What I value most is that she takes the time to understand what matters to you. You don’t have to arrive with everything figured out. She helps you make sense of the ideas, questions, and unfinished pieces, find a clear point of focus, and turn it into practical next steps.",
      "With Kate, the future starts to feel less overwhelming. You have a clearer sense of where you want to go, a plan for getting there, and someone invested in helping you move forward."
    ],
    logo: null, // Lunisa's mark is typographic; no logo file in the repo yet
    wordmark: { text: "Lunisa Arts", style: "serif", color: "#178F8A" },
    views: [
      { src: "assets/work/feral-home.jpg", kind: "site", label: "Feral Art Studio", alt: "Feral Art Studio home page: Untamed curiosity. Intentional craft. Rocky's winged cat inside a gold crescent moon" },
      { src: "assets/work/lunisa-camp-home.jpg", kind: "site", label: "Lunisa Arts camp", alt: "Lunisa Arts camp home page in its new colors: a gold paper moon over torn-paper hills in coral, lilac and blue" }
    ],
    link: { href: "https://lunisaarts.com", text: "Visit lunisaarts.com", external: true }
  }
];

(function () {
  var root = document.querySelector("[data-reviews]");
  if (!root || !REVIEWS.length) return;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var ARCH = '<svg class="rv-arch" viewBox="0 0 20 26" aria-hidden="true"><path d="M1 26V10a9 9 0 0 1 18 0v16z" fill="currentColor"/></svg>';

  function brand(r) {
    if (r.logo) return '<img class="rv-logo" src="' + esc(r.logo) + '" alt="' + esc(r.business) + '">';
    var w = r.wordmark || { text: r.business, style: "serif" };
    return '<p class="rv-wordmark rv-wm-' + esc(w.style || "serif") + '"' + (w.color ? ' style="color:' + esc(w.color) + '"' : "") + '>' +
      (w.arch ? ARCH : "") + '<span>' + esc(w.text) + '</span></p>';
  }

  function view(v, i) {
    var cls = "rv-view rv-" + esc(v.kind || "site") + (i ? " rv-second" : " rv-first");
    var img = '<img src="' + esc(v.src) + '" alt="' + esc(v.alt) + '" loading="lazy">';
    if (v.kind === "phone") return '<figure class="' + cls + '"><div class="rv-handset">' + img + '</div></figure>';
    return '<figure class="' + cls + '"><div class="rv-chrome" aria-hidden="true"><i></i><i></i><i></i></div>' + img + '</figure>';
  }

  function panel(r) {
    var views = (r.views || []).slice(0, 2);
    var stage = views.length
      ? '<div class="rv-stage' + (views.length > 1 ? " has-two" : "") + '">' + views.map(view).join("") + '</div>'
      : '<div class="rv-stage rv-empty"><span>Screens coming soon</span></div>';
    var labels = views.map(function (v) { return esc(v.label); }).filter(Boolean).join(" &middot; ");
    return '<aside class="rv-panel">' + brand(r) +
      (r.place ? '<p class="rv-place">' + esc(r.place) + '</p>' : "") + stage +
      (labels ? '<p class="rv-cap">' + labels + '</p>' : "") +
      (r.work ? '<p class="rv-work"><span>The work</span> ' + esc(r.work) + '</p>' : "") +
      (r.link ? '<a class="rv-link" href="' + esc(r.link.href) + '"' + (r.link.external ? ' target="_blank" rel="noopener"' : "") + '>' + esc(r.link.text) + ' <span aria-hidden="true">&rarr;</span>' + (r.link.external ? '<span class="sr-only"> (opens in a new tab)</span>' : "") + '</a>' : "") +
      '</aside>';
  }

  var n = REVIEWS.length;
  var tabs = '<div class="rv-tabs" role="tablist" aria-label="Client reviews">' + REVIEWS.map(function (r, i) {
    return '<button type="button" role="tab" id="rvt-' + esc(r.id) + '" aria-controls="rv-' + esc(r.id) + '" aria-selected="' + (i ? "false" : "true") + '"' + (i ? ' tabindex="-1"' : "") + '>' +
      '<span class="rv-tn">' + String(i + 1).padStart(2, "0") + '</span><span class="rv-tname">' + esc(r.name) + '</span><span class="rv-tbiz">' + esc(r.business) + '</span></button>';
  }).join("") + '</div>';

  var slides = REVIEWS.map(function (r, i) {
    return '<article class="rv-slide" id="rv-' + esc(r.id) + '" role="tabpanel" aria-labelledby="rvt-' + esc(r.id) + '" aria-roledescription="slide" aria-label="' + (i + 1) + ' of ' + n + '">' +
      '<div class="rv-quote"><blockquote>' + r.quote.map(function (p) { return "<p>" + esc(p) + "</p>"; }).join("") + '</blockquote>' +
      '<p class="rv-who"><span><b>' + esc(r.name) + '</b>, ' + esc(r.business) + '</span></p></div>' + panel(r) + '</article>';
  }).join("");

  var nav = n > 1 ? '<div class="rv-nav"><button type="button" class="rv-arrow" data-dir="-1" aria-label="Previous review"><span aria-hidden="true">&larr;</span></button>' +
    '<span class="rv-count" aria-hidden="true"><b>1</b> / ' + n + '</span>' +
    '<button type="button" class="rv-arrow" data-dir="1" aria-label="Next review"><span aria-hidden="true">&rarr;</span></button></div>' : "";

  root.innerHTML = '<div class="rv-bar">' + tabs + nav + '</div><div class="rv-track" tabindex="-1">' + slides + '</div>';
  if (n < 2) root.classList.add("is-single");

  var track = root.querySelector(".rv-track");
  var tabEls = [].slice.call(root.querySelectorAll('[role="tab"]'));
  var slideEls = [].slice.call(root.querySelectorAll(".rv-slide"));
  var count = root.querySelector(".rv-count b");
  var arrows = [].slice.call(root.querySelectorAll(".rv-arrow"));
  var current = 0;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function mark(i) {
    current = i;
    tabEls.forEach(function (t, k) {
      t.setAttribute("aria-selected", k === i ? "true" : "false");
      t.tabIndex = k === i ? 0 : -1;
    });
    slideEls.forEach(function (s, k) { s.classList.toggle("is-on", k === i); if (k === i) s.removeAttribute("inert"); else s.setAttribute("inert", ""); });
    if (count) count.textContent = i + 1;
    if (arrows.length) { arrows[0].disabled = i === 0; arrows[1].disabled = i === n - 1; }
  }
  function go(i) {
    i = Math.max(0, Math.min(n - 1, i));
    mark(i);
    track.scrollTo({ left: slideEls[i].offsetLeft - track.offsetLeft, behavior: reduce ? "auto" : "smooth" });
  }

  tabEls.forEach(function (t, i) {
    t.addEventListener("click", function () { go(i); });
    t.addEventListener("keydown", function (e) {
      var k = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (e.key === "Home") k = -current; else if (e.key === "End") k = n - 1 - current;
      if (!k) return;
      e.preventDefault();
      var j = Math.max(0, Math.min(n - 1, current + k));
      go(j); tabEls[j].focus();
    });
  });
  arrows.forEach(function (a) { a.addEventListener("click", function () { go(current + Number(a.dataset.dir)); }); });

  // Swipe / trackpad: the track scroll-snaps; follow whichever slide settles in view.
  var t;
  track.addEventListener("scroll", function () {
    clearTimeout(t);
    t = setTimeout(function () {
      var i = Math.round(track.scrollLeft / track.clientWidth);
      if (i !== current && slideEls[i]) mark(i);
    }, 90);
  }, { passive: true });
  window.addEventListener("resize", function () { track.scrollLeft = slideEls[current].offsetLeft - track.offsetLeft; });

  mark(0);
})();
