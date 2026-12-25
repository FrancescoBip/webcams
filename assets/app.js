/* Webcam Alpi occidentali: griglia + mappa, nessun framework. */
(function () {
  "use strict";

  const CAMS = (window.WEBCAMS || []).slice();
  const REGIONS = [
    { key: "all", label: "Tutte" },
    { key: "fav", label: "★ Preferite" },
    { key: "vda", label: "Valle d'Aosta" },
    { key: "piemonte", label: "Piemonte" },
    { key: "brianconnais", label: "Briançonnais" },
    { key: "valcenis", label: "Val Cenis e Bessans" },
    { key: "hidden", label: "Nascoste" }, // compare solo se ce n'è almeno una
  ];
  const ORDER = { vda: 0, piemonte: 1, brianconnais: 2, valcenis: 3 };
  // Zone del Piemonte: valore iniziale da tools/zones.py, modificabile dal visore
  const ZONES = [
    { key: "susa", label: "Val di Susa" },
    { key: "lanzo", label: "Valli di Lanzo" },
    { key: "po", label: "Valle Po" },
    { key: "sangone", label: "Val Sangone" },
    { key: "chisone", label: "Val Chisone" },
    { key: "pellice", label: "Val Pellice" },
    { key: "orco", label: "Valle Orco" },
    { key: "pianura", label: "Pianura" },
    { key: "cuneese", label: "Cuneese" },
    { key: "altro", label: "Altre zone" },
  ];
  const ZONE_ORDER = Object.fromEntries(ZONES.map((z, i) => [z.key, i]));
  const zoneLabel = (k) => (ZONES.find((z) => z.key === k) || {}).label || k;

  // Fasce di quota, dall'alto verso il basso: la griglia si legge come un profilo altimetrico
  const BANDS = [
    { key: "b2500", min: 2500, num: "2.500+", sub: "oltre 2.500 m" },
    { key: "b2000", min: 2000, num: "2.000", sub: "da 2.000 a 2.500 m" },
    { key: "b1500", min: 1500, num: "1.500", sub: "da 1.500 a 2.000 m" },
    { key: "b1000", min: 1000, num: "1.000", sub: "da 1.000 a 1.500 m" },
    { key: "b0", min: 0, num: "<1.000", sub: "fondovalle e pianura" },
  ];
  const BAND_ORDER = Object.fromEntries(BANDS.map((b, i) => [b.key, i]));
  const altOf = (c) => c.alt || c.altEst || null;
  const bandOf = (c) => { const a = altOf(c); return a == null ? "nd" : BANDS.find((b) => a >= b.min).key; };

  const state = { view: "griglia", region: "all", zone: "all", q: "", hideUnavailable: false, group: "quota" };

  /* ── Preferenze salvate nel browser ──────────────────── */
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* modalità privata */ } };
  const favs = new Set(load("webcams.preferite", []));
  const zoneOverrides = load("webcams.zone", {}); // { id: zona } solo dove diversa dal valore iniziale
  const isFav = (c) => favs.has(c.id);
  const hiddenIds = new Set(load("webcams.nascoste", []));
  const isHidden = (c) => hiddenIds.has(c.id);
  // { id: { lat, lon, dir, fov } }: posizione, direzione (gradi da nord) e ampiezza (gradi) scelte dall'utente
  const posOverrides = load("webcams.posizioni", {});
  const posOf = (c) => posOverrides[c.id] || c._orig;
  for (const c of window.WEBCAMS || []) {
    c._orig = { lat: c.lat, lon: c.lon, dir: c.dir ?? null, fov: c.fov ?? null };
    Object.assign(c, posOf(c));
  }
  state.group = load("webcams.raggruppa", "quota") === "valle" ? "valle" : "quota";
  const DIRS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
  const compass = (d) => DIRS[Math.round(d / 45) % 8];
  const zoneOf = (c) => (c.region === "piemonte" ? zoneOverrides[c.id] || c.zone || "altro" : null);
  const failed = new Set(); // id con immagine non caricata nel browser

  const $ = (s, el = document) => el.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat()) if (k != null) n.append(k);
    return n;
  };

  const cmpValle = (a, b) =>
    ORDER[a.region] - ORDER[b.region] ||
    (a.region === "piemonte" ? ZONE_ORDER[zoneOf(a)] - ZONE_ORDER[zoneOf(b)] : 0) ||
    a.place.localeCompare(b.place, "it") ||
    a.name.localeCompare(b.name, "it", { numeric: true });
  const cmpQuota = (a, b) =>
    (BAND_ORDER[bandOf(a)] ?? 99) - (BAND_ORDER[bandOf(b)] ?? 99) ||
    (altOf(b) || 0) - (altOf(a) || 0) ||
    a.name.localeCompare(b.name, "it", { numeric: true });
  const cmp = (a, b) => (state.group === "quota" ? cmpQuota : cmpValle)(a, b);
  CAMS.sort(cmp);
  const byId = new Map(CAMS.map((c) => [c.id, c]));

  const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  for (const c of CAMS) c._text = norm([c.name, c.place, c.area, c.source].join(" "));
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "la fonte"; } };
  const regionLabel = (k) => (REGIONS.find((r) => r.key === k) || {}).label || k;

  const unavailable = (c) => !(c.image || c.stream) || failed.has(c.id);
  const text = (c) => c.region === "piemonte" ? c._text + " " + norm(zoneLabel(zoneOf(c))) : c._text;
  const matches = (c, words) => (!state.hideUnavailable || !unavailable(c)) && words.every((w) => text(c).includes(w));
  const inRegion = (c, region) => region === "hidden" ? isHidden(c) : !isHidden(c) &&
    (region === "all" || (region === "fav" ? isFav(c) : c.region === region));

  function visible() {
    const words = norm(state.q).split(/\s+/).filter(Boolean);
    return CAMS.filter((c) =>
      inRegion(c, state.region) &&
      (state.region !== "piemonte" || state.zone === "all" || zoneOf(c) === state.zone) &&
      matches(c, words)).sort(cmp);
  }

  /* ── Pezzi condivisi ─────────────────────────────────── */
  function metaParts(c) {
    const parts = [];
    if (c.place && norm(c.place) !== norm(c.name) && !norm(c.name).startsWith(norm(c.place))) parts.push(el("span", {}, c.place));
    if (c.alt) parts.push(el("span", { class: "alt" }, `${c.alt.toLocaleString("it-IT")} m`));
    else if (c.altEst) parts.push(el("span", { class: "alt alt--est", title: "Quota stimata dalla posizione sulla mappa" }, `≈ ${c.altEst.toLocaleString("it-IT")} m`));
    if (c.stream) parts.push(el("span", { class: "live" }, "Video live"));
    if (c.dir != null) parts.push(el("span", { class: "dir", title: `Puntata a ${Math.round(c.dir)}°, ampiezza ${c.fov}°` },
      el("span", { class: "dir__arrow", style: `transform:rotate(${c.dir}deg)`, "aria-hidden": "true" }, "↑"),
      `${compass(c.dir)} ${c.fov}°`));
    if (c.status === "stale" && c.ageDays) parts.push(el("span", { class: "stale" }, `Ferma da ${Math.round(c.ageDays)} giorni`));
    return parts;
  }

  function placeholder(c, reason) {
    const msg = {
      link: "Questa webcam si guarda solo sul sito della fonte.",
      offline: "La fonte non rispondeva durante la verifica dell'elenco.",
      error: "Immagine non caricata: la fonte è offline o blocca l'anteprima.",
    }[reason];
    return el("div", { class: "ph" },
      el("p", { class: "ph__msg" }, msg),
      el("a", { href: c.sourceUrl, target: "_blank", rel: "noopener", onclick: (e) => e.stopPropagation() }, `Apri su ${host(c.sourceUrl)}`));
  }

  /* ── Video HLS (webcam.alp.net) ──────────────────────── */
  const players = new Map(); // <video> -> istanza Hls (null se HLS nativo)
  function streamVideo(c, { controls = false } = {}) {
    const v = el("video", { playsinline: true, autoplay: true, controls, "data-id": c.id, "aria-label": `Video live ${c.name}, ${c.place}` });
    v.muted = true;
    v.addEventListener("error", () => streamFailed(v, c));
    return v;
  }
  function streamFailed(v, c) {
    stopStream(v);
    failed.add(c.id);
    if (v.isConnected) v.replaceWith(placeholder(c, "error"));
  }
  function playStream(v, c) {
    if (players.has(v)) return;
    if (window.Hls && Hls.isSupported()) {
      const h = new Hls({ maxBufferLength: 8, liveSyncDurationCount: 2 });
      h.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) streamFailed(v, c); });
      h.loadSource(c.stream);
      h.attachMedia(v);
      players.set(v, h);
    } else if (v.canPlayType("application/vnd.apple.mpegurl")) {
      v.src = c.stream; // iPhone senza MediaSource: HLS nativo
      players.set(v, null);
    } else {
      streamFailed(v, c);
      return;
    }
    v.play().catch(() => {});
  }
  function stopStream(v) {
    if (!players.has(v)) return;
    const h = players.get(v);
    players.delete(v);
    if (h) h.destroy();
    else { v.removeAttribute("src"); v.load(); }
  }
  // nella griglia e nella mappa i video girano solo quando sono visibili
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) playStream(e.target, byId.get(Number(e.target.dataset.id)));
      else stopStream(e.target);
    }
  }, { rootMargin: "120px" });
  function stopStreamsIn(root) {
    if (!root) return;
    for (const v of root.querySelectorAll("video")) { io.unobserve(v); stopStream(v); }
  }

  /** Riquadro 4:3 (immagine o video) con ripiego automatico sul segnaposto. */
  function shot(c, { eager = false, src = c.image } = {}) {
    const box = el("div", { class: "shot" });
    if (c.stream && !failed.has(c.id)) {
      const v = streamVideo(c);
      io.observe(v);
      box.append(v);
      return box;
    }
    if (!c.image) { box.append(placeholder(c, c.status === "link" ? "link" : "offline")); return box; }
    if (failed.has(c.id) && src === c.image) { box.append(placeholder(c, "error")); return box; }
    const img = el("img", {
      src, alt: `Webcam ${c.name}, ${c.place}`,
      loading: eager ? "eager" : "lazy", decoding: "async", referrerpolicy: "no-referrer",
    });
    img.addEventListener("error", () => {
      failed.add(c.id);
      img.replaceWith(placeholder(c, "error"));
      if (state.hideUnavailable) scheduleRender();
    }, { once: true });
    box.append(img);
    return box;
  }

  /* ── Preferite ───────────────────────────────────────── */
  function favButton(c, cls = "") {
    const b = el("button", { type: "button", class: `fav ${cls}`, "data-fav": c.id });
    paintFav(b, c);
    b.addEventListener("click", (e) => { e.stopPropagation(); toggleFav(c.id); });
    return b;
  }
  function paintFav(b, c) {
    const on = isFav(c);
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", on ? `Togli ${c.name} dalle preferite` : `Aggiungi ${c.name} alle preferite`);
    b.title = on ? "Togli dalle preferite" : "Aggiungi alle preferite";
    b.textContent = b.classList.contains("fav--wide") ? (on ? "★ Preferita" : "☆ Aggiungi alle preferite") : (on ? "★" : "☆");
  }
  function toggleFav(id) {
    if (favs.has(id)) favs.delete(id); else favs.add(id);
    save("webcams.preferite", [...favs]);
    const c = byId.get(id);
    for (const b of document.querySelectorAll(`[data-fav="${id}"]`)) paintFav(b, c);
    if (markers.has(id)) markers.get(id).setIcon(pinIcon(c));
    if (state.region === "fav") render(); else renderRegions();
  }

  /* ── Webcam nascoste ─────────────────────────────────── */
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function hideButton(c, cls = "") {
    const b = el("button", { type: "button", class: `hide ${cls}`, "data-hide": c.id });
    const on = isHidden(c);
    const wide = cls.includes("hide--wide");
    b.title = on ? "Mostra di nuovo" : "Nascondi questa webcam";
    b.setAttribute("aria-label", on ? `Mostra di nuovo ${c.name}` : `Nascondi ${c.name}`);
    b.innerHTML = (on ? EYE : EYE_OFF) + (wide ? `<span>${on ? "Mostra di nuovo" : "Nascondi"}</span>` : "");
    b.addEventListener("click", (e) => { e.stopPropagation(); toggleHidden(c.id); });
    return b;
  }
  function toggleHidden(id) {
    const c = byId.get(id);
    const hiding = !hiddenIds.has(id);
    let next = null;
    if (viewer.open && current === id && state.region !== "hidden" && hiding) {
      const i = lastList.findIndex((x) => x.id === id);
      next = lastList.length > 1 ? lastList[(i + 1) % lastList.length].id : null;
    }
    if (hiding) hiddenIds.add(id); else hiddenIds.delete(id);
    save("webcams.nascoste", [...hiddenIds]);
    if (map) map.closePopup();
    if (state.region === "hidden" && !hiddenIds.size) state.region = "all";
    render();
    if (viewer.open && current === id) {
      if (next != null) openViewer(next);
      else if (hiding && state.region !== "hidden") viewer.close();
      else openViewer(id);
    }
    toast(hiding ? `«${c.name}» nascosta.` : `«${c.name}» di nuovo visibile.`, () => toggleHidden(id));
  }
  let toastTimer;
  function toast(msg, undo) {
    const t = $("#toast");
    t.replaceChildren(el("span", {}, msg),
      el("button", { type: "button", onclick: () => { t.hidden = true; undo(); } }, "Annulla"));
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  }

  /* ── Zone: modifica dell'associazione ────────────────── */
  function setZone(id, zone) {
    const c = byId.get(id);
    if (zone === c.zone) delete zoneOverrides[id]; else zoneOverrides[id] = zone;
    save("webcams.zone", zoneOverrides);
    render();
    renderZoneTools();
  }
  function zoneSelect(c) {
    const sel = el("select", { id: "viewerZone" },
      ZONES.map((z) => el("option", { value: z.key, selected: zoneOf(c) === z.key },
        z.label + (z.key === c.zone && zoneOverrides[c.id] ? " (iniziale)" : ""))));
    sel.addEventListener("change", () => { setZone(c.id, sel.value); openViewer(c.id); });
    return el("label", { class: "zonepick" }, el("span", {}, "Zona"), sel);
  }
  function renderZoneTools() {
    const nz = Object.keys(zoneOverrides).length, np = Object.keys(posOverrides).length;
    $("#zoneTools").hidden = nz + np === 0;
    const parts = [];
    if (nz) parts.push(`la zona di ${nz} webcam`);
    if (np) parts.push(`la posizione o la direzione di ${np} webcam`);
    $("#zoneToolsText").textContent = `Hai cambiato ${parts.join(" e ")} (salvato in questo browser).`;
  }
  $("#zoneExport").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ zone: zoneOverrides, posizioni: posOverrides }, null, 1)], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "modifiche-webcam.json" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#zoneReset").addEventListener("click", () => {
    if (!confirm("Ripristinare zona, posizione e direzione iniziali di tutte le webcam?")) return;
    for (const k of Object.keys(zoneOverrides)) delete zoneOverrides[k];
    save("webcams.zone", zoneOverrides);
    for (const k of Object.keys(posOverrides)) { const c = byId.get(Number(k)); if (c) { Object.assign(c, c._orig); markers.get(c.id)?.setLatLng([c.lat, c.lon]); } delete posOverrides[k]; }
    save("webcams.posizioni", posOverrides);
    render();
    renderZoneTools();
  });

  /* ── Griglia ─────────────────────────────────────────── */
  const grid = $("#grid");
  let lastList = [];

  function renderGrid(list) {
    const frag = document.createDocumentFragment();
    const groups = new Map();
    const byQuota = state.group === "quota";
    for (const c of list) {
      const k = byQuota ? bandOf(c) : c.region === "piemonte" ? `piemonte:${zoneOf(c)}` : c.region;
      (groups.get(k) || groups.set(k, []).get(k)).push(c);
    }
    for (const [key, cams] of groups) {
      const [region, zone] = key.split(":");
      const ul = el("ul", { class: "tiles" });
      for (const c of cams) {
        ul.append(el("li", { class: "tile" },
          el("button", { type: "button", class: "tile__open", "data-id": c.id, "aria-label": `Ingrandisci ${c.name}` },
            shot(c)),
          isHidden(c) ? null : favButton(c, "fav--tile"),
          hideButton(c, "hide--tile"),
          el("div", { class: "tile__cap" },
            el("div", { class: "tile__name", title: c.name }, c.name),
            el("div", { class: "tile__meta" }, metaParts(c)))));
      }
      const n = cams.length;
      if (byQuota) {
        const b = BANDS.find((x) => x.key === key) || { key: "nd", num: "?", sub: "quota sconosciuta" };
        frag.append(el("section", { class: `band band--${b.key}`, "aria-label": `${b.sub}, ${n} webcam` },
          el("div", { class: "band__rail" },
            el("h2", { class: "band__head" },
              el("span", { class: "band__num" }, b.num, b.key === "nd" ? null : el("small", {}, " m")),
              el("span", { class: "band__sub" }, b.sub),
              el("span", { class: "band__count" }, `${n} webcam`))),
          ul));
        continue;
      }
      const title = zone ? zoneLabel(zone) : regionLabel(region);
      frag.append(el("section", { class: "region", "aria-label": zone ? `Piemonte, ${title}` : title },
        el("div", { class: "region__head" },
          el("h2", { class: "region__name" }, zone ? el("span", { class: "region__parent" }, "Piemonte, ") : null, title),
          el("span", { class: "region__count" }, `${n} webcam`)),
        ul));
    }
    stopStreamsIn(grid);
    grid.replaceChildren(frag);
    $("#empty").hidden = list.length > 0;
    const noRegion = !state.q && state.region !== "all";
    const zoneOn = state.region === "piemonte" && state.zone !== "all";
    $("#emptyTitle").textContent = state.region === "hidden" ? "Nessuna webcam nascosta corrisponde alla ricerca."
      : state.region === "fav" && !favs.size
      ? "Non hai ancora webcam preferite."
      : noRegion
        ? `Nessuna webcam ${state.region === "fav" ? "preferita" : `di ${zoneOn ? zoneLabel(state.zone) : regionLabel(state.region)}`} da mostrare.`
        : `Nessuna webcam corrisponde a «${state.q}».`;
    $("#emptyHint").textContent = state.region === "fav"
      ? "Tocca la stella su una webcam per aggiungerla alle preferite."
      : noRegion
        ? zoneOn ? "Assegna una webcam a questa zona dal visore, con il menu «Zona»." : "Aggiungi le webcam di questa zona al file CSV e rigenera i dati."
        : "Prova con il nome del comune, della valle o del comprensorio.";
    $("#clearSearch").hidden = noRegion;
  }

  grid.addEventListener("click", (e) => {
    if (e.target.closest(".fav, .hide")) return;
    const b = e.target.closest(".tile__open");
    if (b && !e.target.closest("a")) openViewer(Number(b.dataset.id));
  });

  /* ── Filtri ──────────────────────────────────────────── */
  const regionsEl = $("#regions");
  const zonesEl = $("#zones");
  zonesEl.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-zone]");
    if (!b) return;
    state.zone = b.dataset.zone;
    render();
  });
  function renderRegions() {
    const words = norm(state.q).split(/\s+/).filter(Boolean);
    const counts = {};
    const zc = {};
    for (const c of CAMS) {
      if (!matches(c, words)) continue;
      if (isHidden(c)) { counts.hidden = (counts.hidden || 0) + 1; continue; }
      counts[c.region] = (counts[c.region] || 0) + 1;
      counts.all = (counts.all || 0) + 1;
      if (isFav(c)) counts.fav = (counts.fav || 0) + 1;
      if (c.region === "piemonte") { zc[zoneOf(c)] = (zc[zoneOf(c)] || 0) + 1; zc.all = (zc.all || 0) + 1; }
    }
    zonesEl.hidden = state.region !== "piemonte";
    zonesEl.replaceChildren(...[{ key: "all", label: "Tutte le zone" }, ...ZONES].map((z) =>
      el("button", { type: "button", role: "radio", "aria-checked": String(state.zone === z.key), "data-zone": z.key },
        z.label, el("span", { class: "n" }, String(zc[z.key] || 0)))));
    regionsEl.replaceChildren(...REGIONS.filter((r) => r.key !== "hidden" || hiddenIds.size || state.region === "hidden").map((r) =>
      el("button", {
        type: "button", role: "radio", "aria-checked": String(state.region === r.key), "data-region": r.key,
        title: r.key === "valcenis" && !counts.valcenis ? "Nessuna webcam di Val Cenis nell'elenco" : null,
        class: r.key === "hidden" ? "is-hidden-chip" : null,
      }, r.label, el("span", { class: "n" }, String(counts[r.key] || 0)))));
  }
  regionsEl.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-region]");
    if (!b) return;
    state.region = b.dataset.region;
    state.zone = "all";
    render();
  });
  regionsEl.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const keys = [...regionsEl.querySelectorAll("button[data-region]")].map((b) => b.dataset.region);
    const i = keys.indexOf(state.region);
    state.region = keys[(i + (e.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length];
    state.zone = "all";
    render();
    regionsEl.querySelector(`[data-region="${state.region}"]`).focus();
  });

  let qTimer;
  $("#q").addEventListener("input", (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { state.q = e.target.value.trim(); render(); }, 120);
  });
  $("#clearSearch").addEventListener("click", () => { $("#q").value = ""; state.q = ""; render(); $("#q").focus(); });
  const groupEl = $("#group");
  function paintGroup() {
    for (const b of groupEl.querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.group === state.group));
  }
  groupEl.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-group]");
    if (!b || b.dataset.group === state.group) return;
    state.group = b.dataset.group;
    save("webcams.raggruppa", state.group);
    paintGroup();
    render();
    window.scrollTo({ top: 0 });
  });
  paintGroup();
  $("#hideUnavailable").addEventListener("change", (e) => { state.hideUnavailable = e.target.checked; render(); });

  /* ── Render generale ─────────────────────────────────── */
  let pending = false;
  function scheduleRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(); });
  }

  function render() {
    const list = visible();
    lastList = list;
    renderRegions();
    const n = list.length;
    $("#count").textContent = `${n} ${n === 1 ? "webcam mostrata" : "webcam mostrate"} su ${CAMS.length}`;
    if (state.view === "griglia") renderGrid(list);
    else { gridDirty = true; updateMap(list); }
  }
  let gridDirty = false;

  /* ── Viste (hash) ────────────────────────────────────── */
  function setView(view) {
    state.view = view === "mappa" ? "mappa" : "griglia";
    document.body.classList.toggle("is-map", state.view === "mappa");
    $("#view-griglia").hidden = state.view !== "griglia";
    $("#view-mappa").hidden = state.view !== "mappa";
    for (const a of document.querySelectorAll(".views a")) {
      if (a.dataset.view === state.view) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    if (state.view === "mappa") {
      ensureMap();
      updateMap(lastList);
      map.invalidateSize();
    } else if (gridDirty) {
      gridDirty = false;
      renderGrid(lastList);
    }
  }
  window.addEventListener("hashchange", () => setView(location.hash.slice(1)));

  /* ── Mappa ───────────────────────────────────────────── */
  let map, cluster, markers = new Map(), fittedKey = "";
  function ensureMap() {
    if (map) return;
    map = L.map("map", { zoomControl: true, minZoom: 6 }).setView([45.3, 7.4], 8);
    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    const topo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
      maxZoom: 17,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    });
    L.control.layers({ "OpenStreetMap": osm, "Topografica": topo }, null, { position: "topright" }).addTo(map);
    cluster = L.markerClusterGroup({
      maxClusterRadius: 42,
      showCoverageOnHover: false,
      spiderfyDistanceMultiplier: 1.6,
      iconCreateFunction: (cl) => {
        const n = cl.getChildCount();
        const s = n < 10 ? 30 : n < 50 ? 36 : 44;
        return L.divIcon({ html: `<span class="cluster">${n}</span>`, className: "", iconSize: [s, s] });
      },
    });
    map.addLayer(cluster);
    map.on("popupclose", (e) => stopStreamsIn(e.popup.getElement()));

    for (const c of CAMS) {
      const m = L.marker([c.lat, c.lon], {
        title: c.name,
        icon: pinIcon(c),
        keyboard: true,
      });
      m.bindPopup(() => popup(c), { maxWidth: 280, minWidth: 280, autoPanPadding: [20, 20] });
      markers.set(c.id, m);
    }
  }

  function pinIcon(c) {
    const cls = ["pin", c.image || c.stream ? "" : "pin--off", isFav(c) ? "pin--fav" : ""].join(" ").trim();
    return L.divIcon({ html: `<span class="${cls}"></span>`, className: "", iconSize: [16, 16] });
  }

  function popup(c) {
    return el("div", { class: "pop" },
      shot(c),
      el("div", { class: "pop__body" },
        el("p", { class: "pop__name" }, c.name),
        el("p", { class: "pop__meta" }, metaParts(c).length ? metaParts(c) : el("span", {}, c.place)),
        el("div", { class: "pop__actions" },
          c.image || c.stream ? el("button", { type: "button", class: "btn", onclick: () => openViewer(c.id) }, "Ingrandisci") : null,
          favButton(c, "fav--btn"),
          hideButton(c, "hide--btn"),
          el("button", { type: "button", class: "btn", title: "Sposta la webcam e indica dove guarda", onclick: () => startEdit(c.id) }, "Posizione"),
          el("a", { class: "btn btn--solid", href: c.sourceUrl, target: "_blank", rel: "noopener" }, `Apri su ${host(c.sourceUrl)}`))));
  }

  function updateMap(list) {
    if (!map) return;
    cluster.clearLayers();
    cluster.addLayers(list.filter((c) => !edit || edit.id !== c.id).map((c) => markers.get(c.id)));
    drawCones();
    const key = `${state.region}|${state.zone}|${state.q}|${state.hideUnavailable}`;
    if (key !== fittedKey && list.length) {
      fittedKey = key;
      map.fitBounds(L.latLngBounds(list.map((c) => [c.lat, c.lon])).pad(0.08), { maxZoom: 13 });
    }
  }

  /* ── Coni di ripresa ─────────────────────────────────── */
  const CONE_PX = 70; // raggio del cono in pixel, uguale a ogni zoom
  let cones;
  const metersPerPx = (lat) => 40075016.686 * Math.cos(lat * Math.PI / 180) / 2 ** (map.getZoom() + 8);
  function offset(lat, lon, bearing, m) {
    const b = bearing * Math.PI / 180;
    return [lat + m * Math.cos(b) / 111320, lon + m * Math.sin(b) / (111320 * Math.cos(lat * Math.PI / 180))];
  }
  function sector(lat, lon, dir, fov) {
    const r = CONE_PX * metersPerPx(lat);
    const pts = fov >= 360 ? [] : [[lat, lon]];
    const n = Math.max(6, Math.round(fov / 6));
    for (let i = 0; i <= n; i++) pts.push(offset(lat, lon, dir - fov / 2 + (fov * i) / n, r));
    return pts;
  }
  function drawCones() {
    if (!map) return;
    if (!cones) { cones = L.layerGroup().addTo(map); map.on("zoomend", drawCones); }
    cones.clearLayers();
    if (map.getZoom() < 11) return;
    for (const c of lastList) {
      if (c.dir == null || (edit && edit.id === c.id)) continue;
      cones.addLayer(L.polygon(sector(c.lat, c.lon, c.dir, c.fov || 60), { className: "cone", interactive: false }));
    }
  }

  /* ── Modifica di posizione, direzione e ampiezza ──────── */
  let edit = null; // { id, lat, lon, dir, fov, pin, handle, cone }
  const panel = $("#editPanel");
  function startEdit(id) {
    if (edit) stopEdit(false);
    const c = byId.get(id);
    if (state.view !== "mappa" || !lastList.includes(c)) { showOnMap(id, true); return; }
    map.closePopup();
    cluster.removeLayer(markers.get(id));
    edit = { id, lat: c.lat, lon: c.lon, dir: c.dir, fov: c.fov || 60 };
    edit.pin = L.marker([c.lat, c.lon], { draggable: true, autoPan: true, zIndexOffset: 1000,
      icon: L.divIcon({ html: '<span class="pin pin--edit"></span>', className: "", iconSize: [22, 22] }) }).addTo(map);
    edit.handle = L.marker([0, 0], { draggable: true, autoPan: true, zIndexOffset: 1001, title: "Trascina per orientare",
      icon: L.divIcon({ html: '<span class="aim"></span>', className: "", iconSize: [22, 22] }) }).addTo(map);
    edit.cone = L.polygon([[0, 0]], { className: "cone cone--edit", interactive: false }).addTo(map);
    edit.pin.on("drag", () => { const p = edit.pin.getLatLng(); edit.lat = p.lat; edit.lon = p.lng; drawEdit(); });
    edit.handle.on("drag", () => {
      const a = map.latLngToLayerPoint(edit.pin.getLatLng()), b = map.latLngToLayerPoint(edit.handle.getLatLng());
      edit.dir = (Math.round(Math.atan2(b.x - a.x, a.y - b.y) * 180 / Math.PI) + 360) % 360;
      drawEdit(false);
    });
    edit.handle.on("dragend", () => drawEdit());
    map.on("zoomend", drawEdit);
    if (map.getZoom() < 14) map.setView([c.lat, c.lon], 14);
    $("#editName").textContent = c.name;
    $("#editFov").value = edit.fov;
    panel.hidden = false;
    drawEdit();
    drawCones();
  }
  function drawEdit(moveHandle = true) {
    if (!edit) return;
    const r = CONE_PX * 1.25 * metersPerPx(edit.lat);
    const dir = edit.dir ?? 0;
    if (moveHandle) edit.handle.setLatLng(offset(edit.lat, edit.lon, dir, r));
    // cono un po' più lungo di quelli normali, fino al pallino
    edit.cone.setLatLngs(edit.dir == null ? [] : sector(edit.lat, edit.lon, edit.dir, edit.fov).map(([la, lo]) =>
      [edit.lat + (la - edit.lat) * 1.25, edit.lon + (lo - edit.lon) * 1.25]));
    $("#editFovVal").textContent = `${edit.fov}°`;
    $("#editDir").textContent = edit.dir == null ? "non indicata: trascina il pallino rosso" : `${edit.dir}° (${compass(edit.dir)})`;
    $("#editClearDir").hidden = edit.dir == null;
  }
  function stopEdit(commit) {
    if (!edit) return;
    const c = byId.get(edit.id);
    const before = posOverrides[c.id];
    if (commit) {
      const v = { lat: +edit.lat.toFixed(5), lon: +edit.lon.toFixed(5), dir: edit.dir, fov: edit.dir == null ? null : edit.fov };
      const o = c._orig;
      if (v.lat === o.lat && v.lon === o.lon && v.dir === o.dir && v.fov === o.fov) delete posOverrides[c.id];
      else posOverrides[c.id] = v;
      save("webcams.posizioni", posOverrides);
      Object.assign(c, posOf(c));
      markers.get(c.id).setLatLng([c.lat, c.lon]);
    }
    for (const k of ["pin", "handle", "cone"]) map.removeLayer(edit[k]);
    map.off("zoomend", drawEdit);
    edit = null;
    panel.hidden = true;
    render();
    renderZoneTools();
    if (commit) toast(`Posizione di «${c.name}» salvata.`, () => {
      if (before) posOverrides[c.id] = before; else delete posOverrides[c.id];
      save("webcams.posizioni", posOverrides);
      Object.assign(c, posOf(c));
      markers.get(c.id).setLatLng([c.lat, c.lon]);
      render();
      renderZoneTools();
    });
  }
  $("#editFov").addEventListener("input", (e) => {
    edit.fov = Number(e.target.value);
    if (edit.dir == null) edit.dir = 0;
    drawEdit();
  });
  $("#editClearDir").addEventListener("click", () => { edit.dir = null; drawEdit(); });
  $("#editSave").addEventListener("click", () => stopEdit(true));
  $("#editCancel").addEventListener("click", () => stopEdit(false));
  $("#editReset").addEventListener("click", () => {
    const o = byId.get(edit.id)._orig;
    Object.assign(edit, { lat: o.lat, lon: o.lon, dir: o.dir, fov: o.fov || 60 });
    edit.pin.setLatLng([o.lat, o.lon]);
    $("#editFov").value = edit.fov;
    drawEdit();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && edit) stopEdit(false); });

  function showOnMap(id, thenEdit = false) {
    viewer.close();
    const c = byId.get(id);
    if (!lastList.includes(c)) { state.region = "all"; state.zone = "all"; state.q = ""; $("#q").value = ""; state.hideUnavailable = false; $("#hideUnavailable").checked = false; render(); }
    fittedKey = `${state.region}|${state.zone}|${state.q}|${state.hideUnavailable}`;
    location.hash = "mappa";
    setView("mappa");
    const m = markers.get(id);
    if (thenEdit) startEdit(id);
    else cluster.zoomToShowLayer(m, () => m.openPopup());
  }

  /* ── Visore ──────────────────────────────────────────── */
  const viewer = $("#viewer");
  let current = null;
  function openViewer(id) {
    const c = byId.get(id);
    if (!c) return;
    current = id;
    stopStreamsIn($("#viewerMedia"));
    $("#viewerMedia").replaceChildren(fullImage(c));
    $("#viewerTitle").textContent = c.name;
    $("#viewerMeta").replaceChildren(...[el("span", {}, c.place), ...metaParts(c).filter((p) => p.textContent !== c.place)]);
    $("#viewerFav").replaceChildren(isHidden(c) ? "" : favButton(c, "btn fav--wide"), hideButton(c, "btn hide--wide"));
    $("#viewerZoneBox").replaceChildren(c.region === "piemonte" ? zoneSelect(c) : "");
    const src = $("#viewerSource");
    src.href = c.sourceUrl;
    src.textContent = `Apri su ${host(c.sourceUrl)}`;
    $("#viewerRefresh").hidden = !c.image || Boolean(c.stream);
    if (!viewer.open) viewer.showModal();
  }
  function fullImage(c, bust) {
    if (c.stream && !failed.has(c.id)) {
      const v = streamVideo(c, { controls: true });
      queueMicrotask(() => playStream(v, c));
      return v;
    }
    if (!c.image) return placeholder(c, c.status === "link" ? "link" : "offline");
    let src = c.image;
    if (bust) src += (src.includes("?") ? "&" : "?") + "_=" + Date.now();
    const img = el("img", { src, alt: `Webcam ${c.name}, ${c.place}`, referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => {
      if (bust) { $("#viewerMedia").replaceChildren(fullImage(c)); return; } // alcune fonti rifiutano parametri extra
      failed.add(c.id);
      img.replaceWith(placeholder(c, "error"));
    }, { once: true });
    return img;
  }
  function step(d) {
    const list = lastList.length ? lastList : CAMS;
    const i = list.findIndex((c) => c.id === current);
    if (i < 0) return;
    openViewer(list[(i + d + list.length) % list.length].id);
  }
  $("#viewerClose").addEventListener("click", () => viewer.close());
  viewer.addEventListener("close", () => stopStreamsIn($("#viewerMedia")));
  $("#viewerPrev").addEventListener("click", () => step(-1));
  $("#viewerNext").addEventListener("click", () => step(1));
  $("#viewerRefresh").addEventListener("click", () => $("#viewerMedia").replaceChildren(fullImage(byId.get(current), true)));
  $("#viewerMap").addEventListener("click", () => showOnMap(current));
  $("#viewerEdit").addEventListener("click", () => showOnMap(current, true));
  viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });
  viewer.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  });

  /* ── Tema giorno/notte (assets/tema.js) ──────────────── */
  const temaBtn = $("#tema");
  const NEXT = { auto: "giorno", giorno: "notte", notte: "auto" };
  function paintTema() {
    const { mode, night } = window.Tema;
    temaBtn.replaceChildren(
      el("span", { class: "tema__icon", "aria-hidden": "true" }, night ? "☾" : "☀"),
      el("span", { class: "tema__text" }, night ? "Notte" : "Giorno"),
      ...(mode === "auto" ? [el("small", {}, "auto")] : []));
    temaBtn.title = mode === "auto"
      ? "Tema automatico: scuro dopo il tramonto. Tocca per scegliere a mano."
      : NEXT[mode] === "auto" ? "Tocca per tornare al tema automatico." : `Tocca per passare al tema ${NEXT[mode] === "notte" ? "scuro" : "chiaro"}.`;
    temaBtn.setAttribute("aria-label", `Tema ${night ? "scuro" : "chiaro"}${mode === "auto" ? ", automatico" : ""}. Cambia tema`);
  }
  temaBtn.addEventListener("click", () => window.Tema.set(NEXT[window.Tema.mode]));
  document.addEventListener("tema", paintTema);
  paintTema();

  /* ── Altezza barra per le intestazioni fisse ─────────── */
  const bar = $(".bar");
  const setBar = () => document.documentElement.style.setProperty("--bar-h", bar.offsetHeight + "px");
  new ResizeObserver(setBar).observe(bar);
  setBar();

  render();
  renderZoneTools();
  setView(location.hash.slice(1));
})();
