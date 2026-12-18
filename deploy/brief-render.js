/* Kernel Opportunity Brief renderer (v2): one compact, branded layout used by the
   Lab sample, a live brief on the Lab page, and the private brief page.
   KernelBrief.render(root, brief, { input, sample, selectable, onSelect, cta, date }) */
(function () {
  var EV = { site: ["ev-site", "Website"], told: ["ev-told", "You told us"], peer: ["ev-peer", "Peer"], hyp: ["ev-hyp", "Hypothesis"] };
  var KIND = { have: "have", add: "add", build: "build", write: "write" };
  var PATH = { diy: ["Do it yourself", "is-diy", "The free step below is the whole answer. Nothing to build."], start: ["Start yourself", "is-start", "Start with the free step today; build it in once it sticks."], build: ["Worth building", "is-build", "Needs connected records or rules a prompt can't hold. The free step is a first look."] };
  function pathTag(o) { var p = PATH[o.path]; if (!p) return null; var t = el("span", "kb-path " + p[1], p[0]); t.title = p[2]; return t; }
  var SHORT = { "Products & Offerings": "Offerings", "Programs & Workflows": "Workflows", "Admin & Operations": "Admin" };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function dots(n, kind, label) {
    var w = el("span", "kb-dots kb-" + kind); w.setAttribute("role", "img"); w.setAttribute("aria-label", label + " " + n + " of 3");
    for (var i = 1; i <= 3; i++) w.appendChild(el("i", i <= n ? "on" : null)); return w;
  }
  function rates(o, withLabels) {
    var r = el("span", "kb-rates");
    var a = el("span", "kb-rate"); a.appendChild(dots(o.value[0], "v", "Value")); if (withLabels) a.appendChild(el("span", "kb-ml", "Value")); a.title = o.value[1];
    var b = el("span", "kb-rate"); b.appendChild(dots(o.complexity[0], "c", "Complexity")); if (withLabels) b.appendChild(el("span", "kb-ml", "Complexity")); b.title = o.complexity[1];
    r.appendChild(a); r.appendChild(b); return r;
  }
  function chips(list, max) {
    var w = el("span", "kb-chips");
    (list || []).slice(0, max || 4).forEach(function (t) { var c = el("span", "kb-chip", t[0]); if (t[1]) c.appendChild(el("em", null, KIND[t[1]] || t[1])); w.appendChild(c); });
    return w;
  }
  function evs(o) { var w = el("span", "kb-evs"), seen = {}; o.prompted.forEach(function (p) { if (seen[p[0]]) return; seen[p[0]] = 1; w.appendChild(el("span", "ev " + EV[p[0]][0], EV[p[0]][1])); }); return w; }
  function field(label, content) { var d = el("div", "kb-f"); d.appendChild(el("b", null, label)); if (typeof content === "string") d.appendChild(el("span", null, content)); else d.appendChild(content); return d; }
  function list(items) { var u = el("ul"); items.forEach(function (x) { u.appendChild(el("li", null, x)); }); return u; }

  // A build Kernel has already made, shown as it looks in practice. Clicking
  // the picture opens it full size with what the build includes.
  function shotSrc(pf, opts) { return (opts && opts.assetBase || "") + pf.shot; }
  function lightbox(pf, opts) {
    var dlg = el("dialog", "kb-lb");
    var fig = el("figure");
    var img = el("img"); img.src = shotSrc(pf, opts); img.alt = pf.name + ", shown with sample data"; fig.appendChild(img);
    var cap = el("figcaption");
    cap.appendChild(el("span", "kb-m", "Kernel has built this"));
    cap.appendChild(el("h5", null, pf.name));
    cap.appendChild(el("p", null, pf.does));
    if (pf.points && pf.points.length) cap.appendChild(list(pf.points));
    cap.appendChild(el("small", null, "Shown with sample data from a build Kernel made for another small business. Yours is shaped around how you work."));
    fig.appendChild(cap); dlg.appendChild(fig);
    var x = el("button", "kb-lb-x", "Close"); x.type = "button"; x.addEventListener("click", function () { dlg.close(); }); dlg.appendChild(x);
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () { dlg.remove(); });
    document.body.appendChild(dlg);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  }
  function proofFig(pf, opts, big) {
    var f = el("figure", "kb-proof" + (big ? " is-big" : ""));
    var b = el("button", "kb-proof-img"); b.type = "button"; b.setAttribute("aria-label", "Expand the " + pf.name + " screenshot");
    var img = el("img"); img.loading = "lazy"; img.src = shotSrc(pf, opts); img.alt = pf.name + ", shown with sample data"; b.appendChild(img);
    function openLb(e) { e.preventDefault(); e.stopPropagation(); lightbox(pf, opts); }
    b.addEventListener("click", openLb);
    f.appendChild(b);
    var cap = el("figcaption");
    var lab = el("span", "kb-proof-name"); lab.appendChild(el("span", "kb-m", "Built before")); lab.appendChild(document.createTextNode(" " + pf.name));
    cap.appendChild(lab);
    // quiet text control beside the caption; the image itself also opens it
    var x = el("button", "kb-proof-expand kb-m"); x.type = "button"; x.setAttribute("aria-label", "Expand the " + pf.name + " screenshot");
    x.innerHTML = '<svg viewBox="0 0 12 12" width="9" height="9" aria-hidden="true"><path d="M1 4.5V1h3.5M11 7.5V11H7.5M7.5 1H11v3.5M4.5 11H1V7.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>Expand';
    x.addEventListener("click", openLb);
    cap.appendChild(x);
    f.appendChild(cap);
    return f;
  }

  function detail(o, opts) {
    var d = el("div", "kb-detail");
    var pr = el("ul", "kb-pr"); o.prompted.forEach(function (p) { var li = el("li"); li.appendChild(el("span", "ev " + EV[p[0]][0], EV[p[0]][1])); li.appendChild(document.createTextNode(p[1])); pr.appendChild(li); });
    d.appendChild(field("What prompted it", pr));
    if (o.try_now && o.try_now.steps) d.appendChild(field("Try it this week", o.try_now.steps));
    if (PATH[o.path]) d.appendChild(field("Who does it", PATH[o.path][0] + ". " + PATH[o.path][2]));
    if (o.build) d.appendChild(field(o.path === "build" ? "What Kernel could build" : "If it proves worth it, Kernel could build", o.build));
    if (o.proof) {
      var pw = el("div", "kb-proof-row"); pw.appendChild(proofFig(o.proof, opts));
      if (o.proof.points && o.proof.points.length) pw.appendChild(field("Already built, ready to shape", list(o.proof.points)));
      d.appendChild(pw);
    }
    d.appendChild(field("First experiment", o.experiment));
    d.appendChild(field("Value " + o.value[0] + "/3 · Complexity " + o.complexity[0] + "/3", o.value[1] + " " + o.complexity[1]));
    if (o.obstacles.length) d.appendChild(field("Obstacles", list(o.obstacles)));
    if (o.validate.length) d.appendChild(field("Still to validate", o.validate.join(" · ")));
    if (o.sources.length) { var s = el("span"); o.sources.forEach(function (u, i) { var a = el("a", null, u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)); a.href = u; a.target = "_blank"; a.rel = "noopener"; if (i) s.appendChild(document.createTextNode(" · ")); s.appendChild(a); }); d.appendChild(field("Sources", s)); }
    return d;
  }

  function render(root, b, opts) {
    opts = opts || {};
    root.innerHTML = ""; root.classList.add("kb");
    var opps = (b.opportunities || []).slice(0, 10), top = opps.filter(function (o) { return o.top; }).slice(0, 3);
    var insp = b.inspiration || {}, profiles = insp.profiles || [], themes = insp.themes || [];
    var inp = opts.input || {};

    // header
    var hd = el("header", "kb-hd");
    var ht = el("div", "kb-hd-top");
    if (opts.wordmark !== false) { var img = el("img"); img.src = opts.wordmark || "assets/kernel-lab-wordmark-brass.svg"; img.alt = "Kernel Lab"; ht.appendChild(img); }
    ht.appendChild(el("span", "kb-m", opts.sample ? "Sample brief · fictional business" : "Opportunity brief · first draft to validate"));
    hd.appendChild(ht);
    var hm = el("div", "kb-hd-main"), hl = el("div");
    var h = el("h3", "kb-title", b.business); h.id = (opts.idPrefix || "kb") + "-title"; hl.appendChild(h);
    if (b.summary) hl.appendChild(el("p", "kb-sum", b.summary));
    if (b.notes && !opts.sample) hl.appendChild(el("p", "kb-notes", b.notes));
    hm.appendChild(hl);
    var rows = [];
    if (inp.website) rows.push(["Website", inp.website]);
    if (inp.room) rows.push(["More room for", inp.room === "Other" ? inp.room_other || "Something else" : inp.room]);
    if (inp.stuck) rows.push(["Keeps slipping", inp.stuck]);
    if (profiles.length) rows.push(["Compared with", profiles.map(function (p) { return p.name; }).join(", ")]);
    if (rows.length) { var dl = el("dl"); rows.forEach(function (r) { var dv = el("div"); dv.appendChild(el("dt", "kb-m", r[0])); dv.appendChild(el("dd", null, r[1])); dl.appendChild(dv); }); hm.appendChild(dl); }
    hd.appendChild(hm); root.appendChild(hd);

    var st = el("div", "kb-strip kb-m");
    var proven = opps.filter(function (o) { return o.proof; }).length;
    var diy = opps.filter(function (o) { return o.path === "diy"; }).length, worth = opps.filter(function (o) { return o.path === "build"; }).length;
    [[opps.length, opps.length === 1 ? "opportunity" : "opportunities"], [top.length, "to start"]].concat(diy ? [[diy, "you can do yourself"]] : []).concat(worth ? [[worth, "worth building"]] : []).concat(proven ? [[proven, "already built"]] : []).concat([[profiles.length, profiles.length === 1 ? "business compared" : "businesses compared"]]).forEach(function (x) { var s = el("span"); s.appendChild(el("b", null, String(x[0]))); s.appendChild(document.createTextNode(" " + x[1])); st.appendChild(s); });
    if (opts.date) st.appendChild(el("span", null, opts.date));
    root.appendChild(st);

    var host = root;
    function section(title, note) { var s = el("section", "kb-s"); var sh = el("div", "kb-sh"); sh.appendChild(el("h4", null, title)); if (note) sh.appendChild(el("span", "kb-m", note)); s.appendChild(sh); host.appendChild(s); return s; }

    // a good place to start
    if (top.length) {
      var s1 = section("A good place to start", "Value ● · Complexity ●");
      var g = el("div", "kb-start");
      top.forEach(function (o) {
        // head and body are separate rows so a long title in one card
        // doesn't push its screenshot below the others (rows align via subgrid)
        var c = el("article", "kb-card");
        var hd = el("div", "kb-card-hd"), bd = el("div", "kb-card-bd");
        var cl = el("div", "kb-cat-row"); cl.appendChild(el("span", "kb-m kb-cat", o.category)); var pt = pathTag(o); if (pt) cl.appendChild(pt); hd.appendChild(cl);
        hd.appendChild(el("h5", null, o.title));
        hd.appendChild(el("p", null, o.why));
        if (o.proof) bd.appendChild(proofFig(o.proof, opts));
        bd.appendChild(rates(o, true));
        if (o.tools.length) bd.appendChild(chips(o.tools, 3));
        var tn = o.try_now && o.try_now.steps;
        var ex = el("p", "kb-exp"); ex.appendChild(el("b", null, tn ? "Try it this week " : "First experiment ")); ex.appendChild(document.createTextNode(tn || o.experiment)); bd.appendChild(ex);
        c.appendChild(hd); c.appendChild(bd);
        g.appendChild(c);
      });
      s1.appendChild(g);
    }

    // try these this week: the generous part. Steps and prompts the founder
    // can use on their own, before anything is built.
    var tries = opps.filter(function (o) { return o.try_now && (o.try_now.prompt || o.try_now.steps); });
    if (tries.length) {
      var st = section("Try these this week, on your own", "No sign-up needed");
      st.classList.add("kb-try-s");
      st.appendChild(el("p", "kb-try-intro", "You don't need us for these. Paste a prompt into the AI assistant you already use (ChatGPT, Claude, Gemini or Copilot), fill in the brackets, and treat what comes back as a first draft. Keep a person on anything that goes out, and leave names, health details and payment information out of general AI tools."));
      var tl = el("div", "kb-try");
      tries.forEach(function (o) {
        var it = el("article", "kb-try-i");
        var th = el("div", "kb-try-hd"); th.appendChild(el("h5", null, o.title)); var pt3 = pathTag(o); if (pt3) th.appendChild(pt3); it.appendChild(th);
        if (o.try_now.steps) it.appendChild(el("p", null, o.try_now.steps));
        if (o.try_now.prompt) {
          var pb = el("div", "kb-prompt");
          var lab = el("div", "kb-prompt-h"); lab.appendChild(el("span", "kb-m", "Prompt to paste"));
          var cp = el("button", "kb-copy kb-m", "Copy"); cp.type = "button"; cp.setAttribute("aria-label", "Copy the prompt for " + o.title);
          cp.addEventListener("click", function () {
            var done = function () { cp.textContent = "Copied"; setTimeout(function () { cp.textContent = "Copy"; }, 1600); };
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(o.try_now.prompt).then(done, function () {});
          });
          lab.appendChild(cp); pb.appendChild(lab);
          pb.appendChild(el("pre", null, o.try_now.prompt));
          if (o.top) it.appendChild(pb);
          else {
            // keep the section short: only the starting ideas show their prompt open
            var fold = el("details", "kb-prompt-fold"); fold.appendChild(el("summary", "kb-m", "Show the prompt"));
            fold.appendChild(pb); it.appendChild(fold);
          }
        }
        tl.appendChild(it);
      });
      st.appendChild(tl);
    }

    // optional fold: everything after the starting three sits behind "see more"
    if (opts.more) {
      var more = el("details", "kb-more");
      var ms = el("summary", "kb-more-sum");
      ms.appendChild(el("span", null, opts.more[0]));
      ms.appendChild(el("span", "kb-m", opts.more[1] || ""));
      more.appendChild(ms); root.appendChild(more); host = more;
    }

    // all opportunities, condensed
    var s2 = section("All opportunities", "Open a row for the thinking");
    var head = el("div", "kb-row kb-row-h kb-m"); ["Opportunity", "Value", "Complexity", "Example tools", "Needs first"].forEach(function (t) { head.appendChild(el("span", null, t)); }); s2.appendChild(head);
    opps.forEach(function (o) {
      var row = el("details", "kb-item" + (o.top ? " is-top" : ""));
      var sm = el("summary", "kb-row");
      var t = el("span", "kb-t");
      if (opts.selectable) {
        var cb = el("input"); cb.type = "checkbox"; cb.className = "kb-sel"; cb.setAttribute("aria-label", "Interested in: " + o.title);
        cb.addEventListener("click", function (e) { e.stopPropagation(); if (opts.onSelect) opts.onSelect(o, cb.checked); });
        t.appendChild(cb);
      }
      var tt = el("span", "kb-tt"); tt.appendChild(el("span", "kb-tn", o.title));
      var meta = el("span", "kb-m kb-meta", (o.top ? "Start here · " : "") + (SHORT[o.category] || o.category)); tt.appendChild(meta); var pt2 = pathTag(o); if (pt2) tt.appendChild(pt2); tt.appendChild(evs(o));
      t.appendChild(tt); sm.appendChild(t);
      var v = el("span", "kb-cv kb-cv-v"); v.appendChild(dots(o.value[0], "v", "Value")); sm.appendChild(v);
      var cx = el("span", "kb-cv kb-cv-c"); cx.appendChild(dots(o.complexity[0], "c", "Complexity")); sm.appendChild(cx);
      sm.appendChild(chips(o.tools, 3));
      sm.appendChild(el("span", "kb-needs", o.needs.join("; ") || "Nothing special"));
      row.appendChild(sm); row.appendChild(detail(o, opts));
      s2.appendChild(row);
    });

    // inspiration
    if (profiles.length || themes.length) {
      var s3 = section("Inspiration from businesses you admire", "Publicly visible · inferred items marked");
      if (themes.length) {
        var th = el("ul", "kb-themes");
        themes.forEach(function (x) { var li = el("li"); li.appendChild(el("b", null, x.theme)); li.appendChild(document.createTextNode(" " + x.detail)); if (x.peers && x.peers.length) li.appendChild(el("span", "kb-m kb-who", x.peers.join(" · "))); th.appendChild(li); });
        s3.appendChild(th);
      }
      var pg = el("div", "kb-profiles");
      profiles.forEach(function (p) {
        var c = el("article", "kb-pf");
        var n = el("div", "kb-pf-n");
        if (p.url) { var a = el("a", null, p.name); a.href = p.url; a.target = "_blank"; a.rel = "noopener"; n.appendChild(a); } else n.appendChild(el("span", null, p.name));
        n.appendChild(el("span", "kb-m", p.origin === "found_by_search" ? "Found by search" : "You named"));
        c.appendChild(n);
        if (p.moat) { var m = el("p", "kb-moat"); m.appendChild(el("b", "kb-m", "Moat ")); m.appendChild(document.createTextNode(p.moat)); c.appendChild(m); }
        var dl2 = el("dl", "kb-pf-dl");
        [["Offers", p.offers], ["Programs", p.programs], ["Strategy", p.strategy], ["Sales tools", p.sales_tools], ["Tech stack", p.tech_stack]].forEach(function (r) {
          if (!r[1] || !r[1].length) return;
          var dv = el("div"); dv.appendChild(el("dt", "kb-m", r[0]));
          var dd = el("dd"); r[1].forEach(function (x) { var cc = el("span", "kb-chip" + (x[1] === "inferred" ? " is-inf" : ""), x[0]); if (x[1] === "inferred") cc.title = "Inferred from what's visible"; dd.appendChild(cc); });
          dv.appendChild(dd); dl2.appendChild(dv);
        });
        c.appendChild(dl2);
        if (p.borrow) c.appendChild(field("Borrow", p.borrow));
        if (p.stand_apart) c.appendChild(field("Stand apart", p.stand_apart));
        pg.appendChild(c);
      });
      s3.appendChild(pg);
    }

    // foundations + pitfalls
    var fnd = b.foundations || [], pit = b.pitfalls || [];
    if (fnd.length || pit.length) {
      var s4 = section("Before you build");
      var two = el("div", "kb-two");
      if (fnd.length) { var f = el("div", "kb-fnd"); f.appendChild(el("span", "kb-m kb-sub", "Put in place first")); var ul = el("ul"); fnd.forEach(function (x) { var li = el("li", null, x.item); if (x.for) li.appendChild(el("span", "kb-for", " · " + x.for)); ul.appendChild(li); }); f.appendChild(ul); two.appendChild(f); }
      if (pit.length) { var p2 = el("div", "kb-pit"); p2.appendChild(el("span", "kb-m kb-sub", "Watch for, if you go it alone")); p2.appendChild(list(pit)); two.appendChild(p2); }
      s4.appendChild(two);
    }

    var ft = el("footer", "kb-ft");
    ft.appendChild(el("p", null, opts.sample ? "A sample to show the shape of a brief. Run your own scan to get one for your business." : "A starting point, not a verdict. On the free follow‑up call we check each point against what you know and pick one to try."));
    if (opts.cta) { var ca = el("a", "kb-btn", opts.cta[0]); ca.href = opts.cta[1]; ft.appendChild(ca); }
    root.appendChild(ft);
    var fine = el("p", "kb-fine");
    fine.innerHTML = '<span class="ev ev-site">Website</span>seen on the public site <span class="ev ev-told">You told us</span>from your answers <span class="ev ev-peer">Peer</span>seen at a comparable business <span class="ev ev-hyp">Hypothesis</span>a guess to validate. Tool tags: <b>have</b> already in use, <b>add</b> a new tool, <b>build</b> made with Kernel, <b>write</b> an asset you create. Tools are examples to confirm, not endorsements. Dotted chips are inferred. Paths: do it yourself means the free step is the whole answer; start yourself means try it now and build it in once it sticks; worth building means it needs records or rules a prompt can&rsquo;t hold. No figures here estimate your results.';
    root.appendChild(fine);
  }

  /** Plain-text copy of a brief, for download. */
  function toText(b) {
    var out = ["KERNEL OPPORTUNITY BRIEF: " + b.business, b.summary || "", ""];
    b.opportunities.forEach(function (o, i) {
      out.push((i + 1) + ". " + o.title + (o.top ? "  [good place to start]" : ""), "   " + o.category + "  |  Value " + o.value[0] + "/3  Complexity " + o.complexity[0] + "/3");
      o.prompted.forEach(function (p) { out.push("   " + EV[p[0]][1] + ": " + p[1]); });
      out.push("   Build: " + o.build, "   First experiment: " + o.experiment);
      if (o.proof) out.push("   Built before: " + o.proof.name + ". " + o.proof.does);
      if (o.tools.length) out.push("   Tools: " + o.tools.map(function (t) { return t[0] + " (" + t[1] + ")"; }).join(", "));
      if (o.needs.length) out.push("   Needs first: " + o.needs.join("; "));
      if (o.obstacles.length) out.push("   Obstacles: " + o.obstacles.join("; "));
      out.push("");
    });
    (b.foundations || []).forEach(function (f, i) { if (!i) out.push("PUT IN PLACE FIRST"); out.push("- " + f.item + (f.for ? " (" + f.for + ")" : "")); });
    (b.pitfalls || []).forEach(function (p, i) { if (!i) out.push("", "WATCH FOR"); out.push("- " + p); });
    out.push("", "kernel-collective.com");
    return out.join("\n");
  }

  window.KernelBrief = { render: render, toText: toText };
})();
