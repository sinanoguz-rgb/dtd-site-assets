/* Dusk to Dawn template v2: shared behavior.
   Page text comes from the page's GHL Rich Text element; settings/photos from the hidden data box.
   This script fills the design from those two, then tidies up:
   hides anything left empty, sets colors, picks video vs photo for the hero, hides
   empty menu items in GHL's header, and adds a simple photo lightbox. */
(function () {
  var PLACEHOLDER = "5c20db4c-a6f7-46e4-bfeb-dd8afaf0c07b"; // template's "Put your image" file
  function blank(s) {
    s = (s || "").trim();
    return !s || s.indexOf("{{") !== -1 || s.indexOf("custom_values") !== -1;
  }
  function tidyMenus() {
    // GHL menus (desktop, mobile, footer): hide links whose text is empty (unused services/areas)
    document.querySelectorAll("a").forEach(function (a) {
      if (a.closest(".dtd") || a.style.display === "none") return;
      if (blank(a.textContent) && !a.querySelector("img, svg, i, picture, video")) {
        var li = a.closest("li") || a;
        li.style.display = "none";
      }
    });
  }
  // The mobile menu is built when it opens, so re-check whenever the page changes
  var pending = null;
  if (window.MutationObserver) new MutationObserver(function () {
    if (!pending) pending = setTimeout(function () { pending = null; tidyMenus(); }, 120);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Long text: split into two paragraphs at the sentence nearest the middle (like the original pages)
  function splitParas() {
    document.querySelectorAll(".dtd p[data-split]").forEach(function (p) {
      var t = p.textContent.trim();
      if (t.length < 380) return;
      var cut = -1, best = 1e9, re = /[.!?]\s+(?=[A-Z])/g, m;
      while ((m = re.exec(t))) {
        var d = Math.abs(m.index - t.length / 2);
        if (d < best) { best = d; cut = m.index + 1; }
      }
      if (cut < 0) return;
      var p2 = document.createElement("p");
      p2.textContent = t.slice(cut).trim();
      p.textContent = t.slice(0, cut).trim();
      p.parentNode.insertBefore(p2, p.nextSibling);
    });
  }

  // "Get Free Quote" buttons: open the page's GHL quote popup by pressing GHL's own
  // "Get Free Quote" button (in the header). No popup button? Scroll to the GHL form instead.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href="#dtd-quote"]');
    if (!a || document.getElementById("dtd-quote")) return;
    e.preventDefault();
    var ghlBtn = Array.prototype.filter.call(document.querySelectorAll("button, a"), function (b) {
      return !b.closest(".dtd") && /^\s*get (a )?free quote\s*$/i.test(b.textContent);
    })[0];
    if (ghlBtn) { ghlBtn.click(); return; }
    var target = Array.prototype.filter.call(document.querySelectorAll("form, iframe[src*='form']"),
      function (f) { return !f.closest(".dtd"); })[0];
    if (target) { target.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    // No popup and no form on this page (e.g. GHL's blog post pages): go to the contact page
    location.href = "/contact-us";
  });
  // The sub-account this page belongs to, from GHL's own page data (Home has no data box with the ID)
  function accountId() {
    var s = document.getElementById("__NUXT_DATA__");
    var m = s && s.textContent.match(/pageName[\\"]+:.{0,300}?locationId[\\"]+:[\\"]+([A-Za-z0-9]{15,30})[\\"]/);
    return m ? m[1] : "";
  }
  // Put GHL's widget into the box ourselves, as part of our own page. Then the box is exactly as tall as its
  // content, and Chrome's phone test view shows it at full width (it gives boxes from another website half of it).
  // If anything is missing, the box stays as it was.
  function showReviews(f, u, t) {
    if (f.__dtdDoc || !/<head>/i.test(t) || t.indexOf("reputation-review-widget") === -1) return;
    f.__dtdDoc = 1;
    f.addEventListener("load", function () {
      var d = null, w, head;
      try { d = f.contentDocument; } catch (e) {}
      w = d && d.getElementById("reputation-review-widget");
      if (!w) return;
      d.documentElement.style.overflow = "hidden";
      function size() {
        head = w.querySelector(".header-container"); // 60 px of nothing when the widget has no title
        if (head && !head.textContent.trim() && !head.querySelector("img, svg, button")) head.style.display = "none";
        var h = Math.ceil(w.getBoundingClientRect().height);
        if (h > 80) { f.style.minHeight = "0"; f.style.height = h + "px"; }
      }
      size();
      if (window.ResizeObserver) new ResizeObserver(size).observe(w);
      else [500, 1500, 4000].forEach(function (ms) { setTimeout(size, ms); });
    });
    f.srcdoc = t.replace(/<head>/i, '<head><base href="' + u.replace(/"/g, "&quot;") + '">');
  }
  // A client without reviews yet: the widget would say "0.00, 0 reviews". Ask it for its count and leave the
  // reviews section out until there are some (it comes back by itself). No answer: everything stays as it is.
  function hideNoReviews() {
    if (!window.fetch) return;
    // ".dtd" pages have our own review box; the Thank You page still has GHL's own element (a plain iframe)
    document.querySelectorAll(".dtd iframe.lc_reviews_widget, .c-review-widget iframe").forEach(function (f) {
      var u = f.getAttribute("src") || "";
      if (u.indexOf("/reviews/get_widget/") === -1) return;
      fetch(u).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
        if (!/"totalReviews"\s*:\s*0(?![\d.])/.test(t)) return showReviews(f, u, t);
        f.classList.add("dtd-empty");
        var sec = f.closest("section") || f.closest(".c-section");
        if (sec && !sec.querySelector(".dtd-review:not(.dtd-empty)")) sec.classList.add("dtd-empty");
      }).catch(function () {});
    });
  }
  // GHL does not fill {{custom_values.x}} inside code elements, but it does fill them in its own
  // text elements. So each site has one hidden GHL text element holding "[[key]]value" pairs
  // between [[dtd-data]] and [[dtd-end]]. We read it, hide it, and fill the page ourselves.
  function readData() {
    // Every data box on the page counts (the page's own + the header's + the footer's); first value wins
    var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n, data = null, seen = [];
    while ((n = walk.nextNode())) {
      if (n.nodeValue.indexOf("[[dtd-data]]") === -1 || n.parentElement.closest(".dtd, script, style, textarea")) continue;
      var box = n.parentElement;
      while (box && box.textContent.indexOf("[[dtd-end]]") === -1) box = box.parentElement;
      if (!box || seen.indexOf(box) !== -1) continue;
      seen.push(box);
      var text = box.textContent, m;
      var re = /\[\[([a-z0-9_]+)\]\]([\s\S]*?)(?=\[\[[a-z0-9_-]+\]\]|$)/g;
      data = data || {};
      while ((m = re.exec(text))) if (!(m[1] in data) || !data[m[1]]) data[m[1]] = blank(m[2]) ? "" : m[2].trim();
      box.style.display = "none";
      var wrap = box.closest("[class*='c-paragraph'],[class*='c-text'],[class*='c-heading']");
      if (wrap) wrap.style.display = "none";
    }
    // GHL's reviews widget address is just the sub-account's ID
    if (data && !data.location_id) data.location_id = accountId();
    if (data && !data.review_widget_url && data.location_id)
      data.review_widget_url = "https://backend.leadconnectorhq.com/appengine/reviews/get_widget/" + data.location_id;
    return data;
  }
  // Page text lives in the page's GHL Rich Text element (GHL fills it before sending the page, so
  // search engines and AI tools read real sentences). Line N of it goes into the design's slot N.
  function fillSlots() {
    document.querySelectorAll(".dtd").forEach(function (r) {
      var slots = Array.prototype.slice.call(r.querySelectorAll("[data-slot]"));
      if (!slots.length) return;
      slots.sort(function (a, b) { return a.getAttribute("data-slot") - b.getAttribute("data-slot"); });
      // The page's text box: the first Rich Text after the design that has a main heading (h1).
      // Header/footer (data-text="section"): the first Rich Text after it in its own section.
      var own = r.getAttribute("data-text") === "section", scope = own && r.closest("[id^='section-'], .c-section");
      var box = Array.prototype.filter.call((scope || document).querySelectorAll(".c-rich-text, [id^='rich-text']"), function (x) {
        return !x.closest(".dtd") && (r.compareDocumentPosition(x) & 4) && !x.parentElement.closest(".c-rich-text") &&
          (own || x.querySelector("h1"));
      })[0];
      if (!box) { console.warn("dtd: no Rich Text element with the page text found"); return; }
      var lines = Array.prototype.filter.call(box.querySelectorAll("h1,h2,h3,h4,h5,h6,p"), function (e) {
        return !e.parentElement.closest("h1,h2,h3,h4,h5,h6,p");
      });
      while (lines.length > slots.length && !lines[lines.length - 1].textContent.trim()) lines.pop(); // editor's extra empty line
      if (lines.length !== slots.length) {
        console.warn("dtd: the page text has " + lines.length + " lines, the design expects " + slots.length);
        return; // leave the text box visible so the mismatch is easy to spot
      }
      slots.forEach(function (s, i) {
        var line = lines[i];
        if (/^H[1-6]$/.test(line.tagName)) {
          // A heading: the real heading element takes the slot's place (and its look)
          Array.prototype.forEach.call(s.attributes, function (at) { line.setAttribute(at.name, at.value); });
          s.parentNode.replaceChild(line, s);
        } else {
          while (line.firstChild) s.appendChild(line.firstChild);
        }
      });
      (box.closest(".c-rich-text") || box).style.display = "none";
    });
  }
  // Photos that search engines should see come from native GHL Image elements placed after the code
  // (GHL fills their photo + alt text before sending). Image element N goes into the design's
  // data-img-slot N. Only Image elements in the same page section as the design are used.
  function fillImages() {
    document.querySelectorAll(".dtd").forEach(function (r) {
      var slots = r.querySelectorAll("[data-img-slot]");
      if (!slots.length) return;
      var scope = r.closest("[id^='section-'], .c-section") || document.body;
      var imgs = Array.prototype.filter.call(scope.querySelectorAll(".c-image, [id^='image-']"), function (x) {
        return !x.closest(".dtd") && (r.compareDocumentPosition(x) & 4) && !x.parentElement.closest(".c-image, [id^='image-']");
      });
      Array.prototype.forEach.call(slots, function (s) {
        var box = imgs[+s.getAttribute("data-img-slot")], img = box && box.querySelector("img");
        if (box) box.style.display = "none";
        if (!img || blank(img.getAttribute("src"))) { s.classList.add("dtd-empty"); return; }
        img.style.display = "";
        s.appendChild(img.closest("picture") || img);
      });
    });
  }
  // Home "Latest tips" strip: move the page's GHL Blog Posts element into the strip. The strip stays hidden
  // until the element shows at least one post (GHL loads the posts after the page, so this runs more than once).
  function fillBlog() {
    document.querySelectorAll(".dtd [data-blog-slot]").forEach(function (slot) {
      var sec = slot.closest("[data-blog-section]");
      if (!slot.children.length) {
        var el = Array.prototype.filter.call(document.querySelectorAll(".c-blog"), function (b) { return !b.closest(".dtd"); })[0];
        if (!el) return;
        slot.appendChild(el);
        // GHL can load the posts late: check again whenever the element changes
        if (window.MutationObserver) new MutationObserver(function () {
          var p = slot.querySelectorAll("a[href*='/post/'], a[href*='/b/'], .blog-item, [class*='blog-card']");
          var sec2 = slot.closest("[data-blog-section]");
          if (sec2) sec2.hidden = !p.length || !!slot.querySelector(".empty-blogs");
        }).observe(slot, { childList: true, subtree: true });
      }
      // GHL draws the element a second time in its old place (dtd.css hides that copy). If the posts are only in the
      // second copy, show that one in the strip instead.
      var any = "a[href*='/post/'], a[href*='/b/'], .blog-item, [class*='blog-card']";
      var copy = Array.prototype.filter.call(document.querySelectorAll(".c-blog"), function (b) { return !b.closest(".dtd"); })[0];
      if (copy && copy.querySelector(any) && !slot.querySelector(any)) { slot.textContent = ""; slot.appendChild(copy); }
      var posts = slot.querySelectorAll("a[href*='/post/'], a[href*='/b/'], .blog-item, [class*='blog-card']");
      if (sec) sec.hidden = !posts.length || !!slot.querySelector(".empty-blogs");
    });
  }
  // Home banner: move the page's GHL quote form card (the column holding the form) into the banner's
  // right side, like the client's old site. GHL may render the form late, so this runs more than once.
  // The section it came from (the old quote box: heading, phone, email, map) is hidden.
  function heroForm() {
    document.querySelectorAll(".dtd [data-form-slot]").forEach(function (slot) {
      if (slot.children.length) return;
      var form = Array.prototype.filter.call(document.querySelectorAll(".c-form"), function (f) {
        // visible forms only: pages can hold old hidden sections with another form in them
        return !f.closest(".dtd") && !f.closest("[class*='popup'], [id*='popup']") && f.getClientRects().length > 0;
      })[0];
      if (!form) return;
      var card = form.closest(".c-column") || form;
      if (card.querySelector(".dtd")) card = form; // never move the column that holds the design itself
      var sec = card.closest(".c-section, [id^='section-']");
      slot.appendChild(card);
      slot.parentNode.classList.add("dtd-has-form");
      if (sec && !sec.querySelector(".dtd")) sec.style.display = "none";
    });
  }
  // Pages with our bottom quote banner but no form in the top banner (gallery): hide the old GHL quote
  // section; the banner's button and the header button open the quote popup instead.
  function hideQuote() {
    if (!document.querySelector(".dtd .dtd-cta") || document.querySelector(".dtd [data-form-slot]")) return;
    Array.prototype.forEach.call(document.querySelectorAll(".c-form"), function (f) {
      if (f.closest(".dtd") || f.closest("[class*='popup'], [id*='popup']") || !f.getClientRects().length) return;
      var sec = f.closest(".c-section, [id^='section-']");
      if (sec && !sec.querySelector(".dtd")) sec.style.display = "none";
    });
  }
  // Links: GHL's Rich Text adds rel="nofollow" and target="_blank" to every link; undo that for our own
  // pages. Drop links whose address or text came out empty, and tidy "a · b · c" lists.
  function tidyLinks() {
    document.querySelectorAll(".dtd a").forEach(function (a) {
      if (a.closest(".c-blog")) return; // GHL's Blog Posts element (moved into the Latest Tips strip): its post titles are links with no href
      var href = (a.getAttribute("href") || "").trim();
      if (href.charAt(0) === "/" || href.indexOf(location.hostname) !== -1) { a.removeAttribute("rel"); a.removeAttribute("target"); }
      if (href.indexOf("tel:") === 0) return; // tidied below, with every phone link on the page
      if (href.charAt(0) === "#") return;
      // "/" alone = a link whose page slug was empty; keep it only in the breadcrumb, where it means Home
      // ("Home" links and the logo link really mean "/")
      var home = a.closest(".dtd-crumbs") || /^\s*home\s*$/i.test(a.textContent) || a.querySelector("img");
      if (!href || blank(href) || (blank(a.textContent) && !a.querySelector("img")) || (href === "/" && !home)) a.parentNode && a.parentNode.removeChild(a);
    });
    // Phone links anywhere on the page (ours and GHL's): digits only, so every phone dials them
    document.querySelectorAll('a[href^="tel:"]').forEach(function (a) {
      var digits = a.getAttribute("href").slice(4).replace(/[^0-9]/g, "");
      if (digits.length === 10) digits = "1" + digits;
      if (digits.length >= 11) a.setAttribute("href", "tel:+" + digits);
    });
    document.querySelectorAll(".dtd [data-menu]").forEach(function (p) {
      var links = Array.prototype.slice.call(p.querySelectorAll("a"));
      p.innerHTML = "";
      links.forEach(function (a) { p.appendChild(a); });
      if (!links.length) p.classList.add("dtd-empty");
    });
    socialIcons();
    document.querySelectorAll(".dtd [data-links]").forEach(function (p) {
      var links = Array.prototype.slice.call(p.querySelectorAll("a"));
      p.innerHTML = "";
      links.forEach(function (a, n) { if (n) p.appendChild(document.createTextNode(" · ")); p.appendChild(a); });
      if (!links.length) p.classList.add("dtd-empty");
    });
  }
  // Footer social links (Google, Facebook, Instagram): round brand-colour icon buttons with a hover lift
  // and a small name label. The name stays in the link as hidden text, for screen readers and search engines.
  var SOCIAL = {
    google: '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
    facebook: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.8c0-.9.3-1.6 1.6-1.6h1.7V4.4c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.3H7.4V14h2.7v8z"/></svg>',
    instagram: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#fff" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1.2" fill="#fff" stroke="none"/></svg>'
  };
  function socialIcons() {
    document.querySelectorAll(".dtd .dtd-fsocial a").forEach(function (a) {
      if (a.classList.contains("dtd-soc")) return;
      var name = a.textContent.trim(), key = name.toLowerCase();
      if (!SOCIAL[key]) return;
      a.classList.add("dtd-soc", "dtd-soc-" + key);
      a.setAttribute("data-label", name);
      a.setAttribute("aria-label", name);
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener");
      a.innerHTML = SOCIAL[key] + '<span class="dtd-sr">' + name + "</span>";
    });
  }
  function fill(data) {
    var re = /\{\{\s*custom_values\.(\w+)\s*\}\}/g;
    function sub(s, url) {
      return s.replace(re, function (_, k, at, all) {
        var v = data[k] || "";
        // inside a link's ?query part (e.g. the map search), "&" in "Home & Fire" must be encoded
        return url && all.lastIndexOf("?", at) !== -1 ? encodeURIComponent(v) : v;
      });
    }
    document.querySelectorAll(".dtd [data-cv]").forEach(function (el) {
      el.textContent = data[el.getAttribute("data-cv")] || "";
    });
    document.querySelectorAll(".dtd").forEach(function (r) {
      var walk = document.createTreeWalker(r, NodeFilter.SHOW_TEXT), n;
      while ((n = walk.nextNode())) if (n.nodeValue.indexOf("custom_values") !== -1) n.nodeValue = sub(n.nodeValue);
      [r].concat(Array.prototype.slice.call(r.querySelectorAll("*"))).forEach(function (el) {
        Array.prototype.slice.call(el.attributes).forEach(function (a) {
          if (a.value.indexOf("custom_values") !== -1) el.setAttribute(a.name, sub(a.value, a.name === "src" || a.name === "href"));
        });
      });
    });
  }

  var done = false, tries = 0;
  function run() {
    var root = document.querySelectorAll(".dtd");
    if (!root.length || done) return;
    tries++;
    var data = readData();
    if (!data && tries < 3) return; // the data element may not be on the page yet; try again later
    done = true;
    if (data) fill(data);
    // GHL may fill the reviews box address itself (empty when the value is empty): use the sub-account's own widget
    if (data && data.review_widget_url) document.querySelectorAll(".dtd iframe.lc_reviews_widget").forEach(function (f) {
      if (blank(f.getAttribute("src"))) f.setAttribute("src", data.review_widget_url);
    });
    fillSlots();
    fillImages();
    // Google Maps addresses: a name like "3C Home & Hearth" has an "&" that cuts the search short; encode it
    document.querySelectorAll(".dtd iframe[src*='google.com/maps?q='], .dtd a[href*='google.com/maps?q=']").forEach(function (el) {
      var at = el.tagName === "A" ? "href" : "src", u = el.getAttribute(at), i = u.indexOf("?q=") + 3;
      var end = u.indexOf("&output=embed"), q = u.slice(i, end > -1 ? end : u.length);
      try { q = decodeURIComponent(q.replace(/\+/g, " ")); } catch (e) {}
      el.setAttribute(at, u.slice(0, i) + encodeURIComponent(q.replace(/\s+/g, " ").trim()) + (end > -1 ? u.slice(end) : ""));
    });
    heroForm();
    fillBlog();
    hideQuote();
    tidyLinks();
    hideNoReviews();
    // FAQ logo panel: hide it when the client has no logo
    document.querySelectorAll(".dtd .dtd-faq-logo").forEach(function (img) {
      if (blank(img.getAttribute("src"))) img.parentNode.classList.add("dtd-empty");
    });
    // Pieces that only make sense when a value is set (e.g. "30 years in business"): data-if holds the value
    document.querySelectorAll(".dtd [data-if]").forEach(function (el) {
      if (blank(el.getAttribute("data-if"))) el.classList.add("dtd-empty");
    });
    // Empty text with a fallback (e.g. no service description -> use the sub headline)
    document.querySelectorAll(".dtd [data-fallback]").forEach(function (el) {
      var f = el.getAttribute("data-fallback");
      if (blank(el.textContent) && !blank(f)) el.textContent = f.trim();
    });
    splitParas();

    // 1. Colors from custom values
    root.forEach(function (r) {
      var m = r.getAttribute("data-main"), a = r.getAttribute("data-accent");
      if (!blank(m)) r.style.setProperty("--main", m.trim());
      if (!blank(a)) {
        r.style.setProperty("--accent", a.trim());
        document.documentElement.style.setProperty("--dtd-accent", a.trim()); // GHL menu hover (outside .dtd)
      }
    });

    // Photo with a fallback (e.g. no service photo -> the site's hero image)
    document.querySelectorAll(".dtd img[data-fallback-src]").forEach(function (img) {
      var f = img.getAttribute("data-fallback-src");
      if (blank(img.getAttribute("src")) && !blank(f)) { img.setAttribute("src", f.trim()); img.classList.add("dtd-fallback"); }
    });
    var logo = (document.querySelector(".dtd") || { getAttribute: function () { return ""; } }).getAttribute("data-logo");
    swapLogos(logo);

    // 2. Images with no URL: remove them (and their link/figure wrapper)
    document.querySelectorAll(".dtd img").forEach(function (img) {
      if (blank(img.getAttribute("src"))) {
        var box = img.closest("[data-box]") || img;
        box.classList.add("dtd-empty");
      }
    });

    // 3. Text pieces marked data-need: hide when empty
    document.querySelectorAll(".dtd [data-need]").forEach(function (el) {
      if (blank(el.textContent) && !el.querySelector("img:not(.dtd-empty)")) el.classList.add("dtd-empty");
    });

    // 4. Links/frames whose URL is empty
    document.querySelectorAll(".dtd [data-href-need]").forEach(function (el) {
      if (blank(el.getAttribute("href") || el.getAttribute("src"))) el.classList.add("dtd-empty");
    });

    // 5. Blocks that end up with nothing visible inside
    var blocks = Array.prototype.slice.call(document.querySelectorAll(".dtd [data-block]")).reverse();
    blocks.forEach(function (b) {
      var visible = b.querySelectorAll("[data-need]:not(.dtd-empty), img:not(.dtd-empty), iframe:not(.dtd-empty), video");
      if (!visible.length) b.classList.add("dtd-empty");
    });

    // 6. Photo grids with one photo left: single column
    document.querySelectorAll(".dtd .dtd-photos").forEach(function (g) {
      var n = g.querySelectorAll("img:not(.dtd-empty)").length;
      if (n === 1) g.classList.add("dtd-one");
      if (n === 0) {
        var split = g.closest(".dtd-split");
        if (split) split.classList.add("dtd-solo");
      }
    });

    // Home About Us: one long text reads better as two paragraphs (split at the sentence nearest the middle)
    document.querySelectorAll(".dtd .dtd-about-text").forEach(function (p) {
      var t = p.textContent.trim(), parts = t.match(/[^.!?]+[.!?]+(\s+|$)/g);
      if (!parts || parts.length < 4 || p.children.length) return;
      var half = t.length / 2, run = 0, cut = 0, best = Infinity;
      parts.forEach(function (x, i) { run += x.length; if (i < parts.length - 1 && Math.abs(run - half) < best) { best = Math.abs(run - half); cut = i + 1; } });
      var p2 = p.cloneNode(false);
      p.textContent = parts.slice(0, cut).join("").trim();
      p2.textContent = parts.slice(cut).join("").trim();
      p.parentNode.insertBefore(p2, p.nextSibling);
    });

    // 7. Hero: video if there is one, else photo
    document.querySelectorAll(".dtd [data-hero-video]").forEach(function (box) {
      var url = box.getAttribute("data-hero-video");
      if (blank(url)) return;
      var v = document.createElement("video");
      v.className = "dtd-hero-media";
      v.muted = true; v.autoplay = true; v.loop = true; v.playsInline = true;
      v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
      v.src = url.trim();
      var img = box.querySelector("img.dtd-hero-media");
      if (img) img.classList.add("dtd-empty");
      box.insertBefore(v, box.firstChild);
    });

    // 8. GHL header/footer menus
    tidyMenus();
    globals();
    unpad();
    fit();
    autoBright();
    if (!document.querySelector(".dtd-header")) mobileHeader(data || {}, logo);
    watchLate(data || {}, logo);

    // Home page service cards: the description is a 2-sentence page intro; a card shows only sentence 1
    document.querySelectorAll(".dtd .dtd-tile-body p").forEach(function (p) {
      var m = p.textContent.trim().match(/^(.+?[.!?])\s+\S/);
      if (m) p.textContent = m[1];
    });
    // Older flip-card code kept a second name box; fill it so nothing shows empty (hidden by the new card style)
    document.querySelectorAll(".dtd .dtd-tile").forEach(function (t) {
      var n = t.querySelector(".dtd-tile-name"), h = t.querySelector(".dtd-front h3, .dtd-front [data-slot]");
      if (n && h) n.textContent = h.textContent;
    });

    // 9. Lightbox (click to enlarge) for gallery photos and project / service / about photos
    var lb = document.createElement("div");
    lb.className = "dtd-lightbox";
    lb.innerHTML = "<img alt=''>";
    document.body.appendChild(lb);
    lb.addEventListener("click", function () { lb.classList.remove("on"); });
    document.querySelectorAll(".dtd .dtd-gallery img, .dtd .dtd-photos img").forEach(function (img) {
      img.addEventListener("click", function () { lb.querySelector("img").src = img.src; lb.classList.add("on"); });
    });
  }
  // GHL header/footer logo: the template has a "Put your image" placeholder there.
  // Swap it for the Logo custom value (or keep it hidden if there is no logo yet).
  function swapLogos(logo) {
    document.querySelectorAll("img").forEach(function (img) {
      if (img.closest(".dtd") || (img.getAttribute("src") || "").indexOf(PLACEHOLDER) === -1) return;
      if (!blank(logo)) {
        img.setAttribute("src", logo.trim()); img.removeAttribute("srcset"); img.style.objectFit = "contain";
        // GHL's optimized images also list phone/tablet copies of the placeholder in <source> tags; drop them
        var pic = img.closest("picture");
        if (pic) Array.prototype.forEach.call(pic.querySelectorAll("source"), function (s) { s.parentNode.removeChild(s); });
      }
      img.classList.add("dtd-logo-ok");
    });
  }
  // GHL draws some parts (footer, phone header) late, even after our timed re-runs: watch for them
  function watchLate(data, logo) {
    if (window.__dtdWatch || !window.MutationObserver) return;
    var t = null;
    window.__dtdWatch = new MutationObserver(function () {
      clearTimeout(t);
      t = setTimeout(function () { swapLogos(logo); mobileHeader(data, logo); }, 150);
    });
    window.__dtdWatch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  }
  // GHL's phone header: its menu logo is empty in the template, and it has no phone number.
  // Fill the logo from the Logo value and add a tap-to-call button, so both stay visible while scrolling
  // (GHL already keeps that header fixed at the top).
  function mobileHeader(data, logo) {
    document.querySelectorAll(".c-nav-menu img").forEach(function (img) {
      if (img.closest(".dtd") || !blank(img.getAttribute("src")) || blank(logo)) return;
      img.setAttribute("src", logo.trim());
      img.removeAttribute("srcset");
      img.style.display = "";
      img.classList.add("dtd-mlogo", "dtd-logo-ok");
    });
    var phone = data.company_twilio_phone, tel = data.company_phone_functional || phone;
    if (blank(phone)) return;
    document.querySelectorAll("[id^='section-'].mobile-only, .c-section.mobile-only").forEach(function (sec) {
      if (sec.closest(".dtd") || sec.querySelector(".dtd-mphone") || !sec.querySelector(".c-nav-menu")) return;
      var a = document.createElement("a");
      a.className = "dtd-mphone";
      a.href = "tel:" + tel.replace(/[^+\d]/g, "");
      a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/></svg><span></span>';
      a.querySelector("span").textContent = phone;
      if (!blank(data.colors__secondary)) a.style.background = data.colors__secondary.trim();
      (sec.querySelector(".inner") || sec).appendChild(a);
    });
  }
  // Coded header/footer (global sections): take over from GHL's own navigation and footer sections
  function globals() {
    var head = document.querySelector(".dtd-header"), foot = document.querySelector(".dtd-footer");
    function section(el) { return el && el.closest("[id^='section-'], .c-section"); }
    if (head) {
      var hs = section(head);
      if (hs) {
        // GHL hides "desktop" sections on phones by class: our header is for every screen size
        // GHL marks the section AND its row/column "desktop only", and puts those classes back when it
        // redraws: undo it on every level from our header up to the section, and keep watching
        var HIDE = ["desktop-only", "mobile-only", "mobile-hide", "tablet-hide", "desktop-hide", "hide-mobile", "hidden-mobile"];
        var levels = [], el = head.parentElement;
        while (el) { levels.push(el); if (el === hs) break; el = el.parentElement; }
        var keep = function () {
          levels.forEach(function (x) {
            if (HIDE.some(function (c) { return x.classList.contains(c); })) x.classList.remove.apply(x.classList, HIDE);
          });
          if (hs.style.getPropertyValue("display") !== "block" || hs.style.getPropertyPriority("display") !== "important")
            hs.style.setProperty("display", "block", "important");
        };
        keep();
        hs.classList.add("dtd-hsec");
        var mo = new MutationObserver(keep);
        levels.forEach(function (x) { mo.observe(x, { attributes: true, attributeFilter: ["class", "style"] }); });
        hs.style.zIndex = "60";
        // GHL's own "Get Free Quote" button stays (it opens the quote popup) but out of sight
        Array.prototype.forEach.call(hs.querySelectorAll(".c-button, button, a"), function (b) {
          if (!b.closest(".dtd") && /get (a )?free quote/i.test(b.textContent)) (b.closest(".c-button") || b).classList.add("dtd-offscreen");
        });
        // GHL's other columns in this section lie on top of our header (invisible) and catch the clicks
        // on the phone and quote buttons: let clicks pass through them (GHL's hidden quote button still works)
        Array.prototype.forEach.call(hs.querySelectorAll(".c-column"), function (c) {
          if (!c.querySelector(".dtd")) c.style.pointerEvents = "none";
        });
        // Old GHL menu / logo / phone button left in this section: hidden (our header has them)
        Array.prototype.forEach.call(hs.querySelectorAll(".c-nav-menu, .c-image, .c-button"), function (el) {
          if (!el.closest(".dtd") && !el.classList.contains("dtd-offscreen") && !el.querySelector(".dtd-offscreen")) el.style.display = "none";
        });
      }
      // GHL's other navigation section(s) (e.g. the phone one) are no longer needed
      document.querySelectorAll("[id^='section-'], .c-section").forEach(function (s) {
        if (s !== hs && !s.querySelector(".dtd") && s.querySelector(".c-nav-menu")) s.style.display = "none";
      });
      // Full menu if it fits on this screen; else drop the header quote button; else the phone-style menu
      var row = head.querySelector(".dtd-hrow");
      var sizeHead = function () {
        if (!row) return;
        head.classList.remove("dtd-mob", "dtd-nocta");
        var tooWide = function () {
          var navs = head.querySelectorAll(".dtd-nav>.dtd-nl, .dtd-nav>.dtd-dd>.dtd-ddb"), tall = false;
          navs.forEach(function (n) { if (n.getBoundingClientRect().height > 48) tall = true; });
          return row.scrollWidth > row.clientWidth + 1 || tall;
        };
        if (window.innerWidth <= 760) { head.classList.add("dtd-mob"); return; }
        if (tooWide()) head.classList.add("dtd-nocta");
        if (tooWide()) head.classList.add("dtd-mob");
      };
      sizeHead();
      if (!head.__dtdSize) {
        head.__dtdSize = 1;
        window.addEventListener("resize", sizeHead);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(sizeHead);
        head.querySelectorAll("img").forEach(function (im) { im.addEventListener("load", sizeHead); });
      }
      var burger = head.querySelector(".dtd-burger");
      if (burger && !burger.__dtd) {
        burger.__dtd = 1;
        burger.addEventListener("click", function () {
          var open = head.classList.toggle("dtd-open");
          burger.setAttribute("aria-expanded", open ? "true" : "false");
        });
        head.querySelectorAll(".dtd-ddb").forEach(function (b) {
          b.addEventListener("click", function () {
            var dd = b.parentNode, open = !dd.classList.contains("dtd-dd-open");
            head.querySelectorAll(".dtd-dd-open").forEach(function (x) { x.classList.remove("dtd-dd-open"); });
            if (open) dd.classList.add("dtd-dd-open");
            b.setAttribute("aria-expanded", open ? "true" : "false");
          });
        });
        document.addEventListener("click", function (e) {
          if (!e.target.closest(".dtd-dd")) head.querySelectorAll(".dtd-dd-open").forEach(function (x) { x.classList.remove("dtd-dd-open"); });
          if (e.target.closest(".dtd-header a")) head.classList.remove("dtd-open");
        });
      }
    }
    if (foot) {
      var fs = section(foot), next = fs && fs.nextElementSibling;
      // The old GHL footer rows in the same section (logo, buttons, hours): hidden, ours replaces them
      if (fs) fs.querySelectorAll(".c-row").forEach(function (row) {
        if (!row.querySelector(".dtd")) row.style.display = "none";
      });
      // GHL's small footer (everything after our footer) is no longer needed
      while (next) { if (!next.querySelector(".dtd")) next.style.display = "none"; next = next.nextElementSibling; }
      foot.querySelectorAll("[data-year]").forEach(function (y) { y.textContent = new Date().getFullYear(); });
    }
  }

  // Background photos: measure how dark each one is and brighten dark ones, so every page's banner
  // looks about as light as a well-lit photo (client photos are often dim). Needs the picture host to
  // allow it (GHL's media library does); otherwise the photo just stays as it is.
  function autoBright() {
    document.querySelectorAll(".dtd img.dtd-hero-media, .dtd img.dtd-bg").forEach(function (img) {
      var url = img.currentSrc || img.getAttribute("src");
      if (!url || blank(url) || img.__dtdLit === url) return;
      img.__dtdLit = url;
      var probe = new Image();
      probe.crossOrigin = "anonymous";
      probe.onload = function () {
        try {
          var c = document.createElement("canvas"), x = c.getContext("2d"), sum = 0;
          c.width = c.height = 24;
          x.drawImage(probe, 0, 0, 24, 24);
          var d = x.getImageData(0, 0, 24, 24).data;
          for (var i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          var light = sum / (d.length / 4);            // 0 (black) .. 255 (white)
          var boost = Math.max(1, Math.min(1.8, 125 / Math.max(light, 1))); // 125 = the Service 1 banner Simon liked
          if (boost > 1.05) img.style.filter = "brightness(" + boost.toFixed(2) + ")";
          img.setAttribute("data-light", Math.round(light));
        } catch (e) {}
      };
      probe.src = url;
    });
  }

  // GHL's row/column padding around our designs shows as white strips between sections: remove it
  function unpad() {
    document.querySelectorAll(".dtd").forEach(function (r) {
      var el = r.parentElement;
      while (el && !(el.id || "").match(/^section-/)) {
        if (el.classList.contains("c-row") || el.classList.contains("c-column")) { el.style.paddingTop = "0"; el.style.paddingBottom = "0"; }
        el = el.parentElement;
      }
    });
  }

  // Schema in the page head: drop fields the client left blank (e.g. no Instagram, hidden street address),
  // so Google's checker sees no empty values. Bing and AI crawlers that skip scripts read the original, which is still valid.
  function cleanSchema() {
    function clean(v) {
      if (Array.isArray(v)) { v = v.map(clean).filter(function (x) { return x !== undefined; }); return v.length ? v : undefined; }
      if (v && typeof v === "object") {
        var out = {}, n = 0;
        Object.keys(v).forEach(function (k) { var c = clean(v[k]); if (c !== undefined) { out[k] = c; n++; } });
        return n ? out : undefined;
      }
      return (typeof v === "string" && blank(v)) ? undefined : v;
    }
    document.querySelectorAll('script[type="application/ld+json"]').forEach(function (sc) {
      if (sc.getAttribute("data-dtd-clean")) return;
      try { sc.textContent = JSON.stringify(clean(JSON.parse(sc.textContent)) || {}); sc.setAttribute("data-dtd-clean", "1"); } catch (e) {}
    });
    // GHL's page script adds a second copy of the schema after loading: keep one
    var seenLd = {};
    document.querySelectorAll('script[type="application/ld+json"]').forEach(function (sc) {
      if (seenLd[sc.textContent]) sc.parentNode.removeChild(sc); else seenLd[sc.textContent] = 1;
    });
  }
  cleanSchema();

  // Exact full width (CSS 100vw also counts the scrollbar)
  function fit() {
    var w = document.documentElement.clientWidth;
    document.querySelectorAll(".dtd").forEach(function (r) {
      r.style.left = "0"; r.style.marginLeft = "0";
      r.style.width = w + "px"; r.style.maxWidth = w + "px";
      r.style.marginLeft = -r.getBoundingClientRect().left + "px";
    });
  }
  var fitT;
  window.addEventListener("resize", function () { fit(); clearTimeout(fitT); fitT = setTimeout(fit, 250); });
  window.addEventListener("load", fit);
  setTimeout(fit, 0); setTimeout(fit, 1500);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
  setTimeout(function () { run(); heroForm(); fillBlog(); hideQuote(); tidyMenus(); cleanSchema(); }, 1500); // GHL sometimes renders late
  setTimeout(function () { run(); heroForm(); fillBlog(); hideQuote(); tidyMenus(); cleanSchema(); }, 4000);
  setTimeout(function () { heroForm(); fillBlog(); hideQuote(); }, 8000);
})();
