/* Tema giorno/notte. In automatico segue il sole sulle Alpi occidentali:
   quando il sole è più di 4° sotto l'orizzonte le webcam sono buie e il sito passa al tema scuro.
   Caricato nel <head> per non far lampeggiare il tema chiaro di notte. */
(function () {
  "use strict";
  const LAT = 45.2, LON = 7.2, SOGLIA = -4;
  const KEY = "webcams.tema"; // "auto" | "giorno" | "notte"

  // Altezza del sole in gradi (approssimazione da almanacco, errore < 1°)
  function sunElevation(date) {
    const r = Math.PI / 180;
    const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 864e5;
    const g = (357.529 + 0.98560028 * d) * r;
    const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r;
    const e = (23.439 - 0.00000036 * d) * r;
    const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
    const dec = Math.asin(Math.sin(e) * Math.sin(l));
    const h = ((18.697374558 + 24.06570982441908 * d) % 24) * 15 * r + LON * r - ra;
    return Math.asin(Math.sin(LAT * r) * Math.sin(dec) + Math.cos(LAT * r) * Math.cos(dec) * Math.cos(h)) / r;
  }

  let mode = "auto";
  try { mode = localStorage.getItem(KEY) || "auto"; } catch { /* modalità privata */ }

  const isNight = () => mode === "notte" || (mode === "auto" && sunElevation(new Date()) < SOGLIA);
  function apply() {
    const night = isNight();
    document.documentElement.dataset.tema = night ? "notte" : "giorno";
    document.dispatchEvent(new CustomEvent("tema", { detail: { mode, night } }));
  }
  apply();
  setInterval(() => { if (mode === "auto") apply(); }, 5 * 60 * 1000);

  window.Tema = {
    get mode() { return mode; },
    get night() { return isNight(); },
    set(m) {
      mode = m;
      try { localStorage.setItem(KEY, m); } catch { /* modalità privata */ }
      apply();
    },
  };
})();
