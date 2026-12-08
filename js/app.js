/* PIXEL · Game master — application (vanilla JS, hors ligne, sans dépendance) */
(() => {
  "use strict";
  const S = window.SCENARIO;
  const LS_KEY = "pixel-gm:" + S.id;
  const LS_BOITIER = "pixel-gm:boitier:" + S.id;
  const VERSION_APP = "v2.9.3";

  const COULEURS = [
    { id: "rouge", nom: "Rouge", hex: "#E30613", texte: "#fff" },
    { id: "bleue", nom: "Bleue", hex: "#003879", texte: "#fff" },
    { id: "verte", nom: "Verte", hex: "#6AB87E", texte: "#231F20" },
    { id: "corail", nom: "Corail", hex: "#F0926F", texte: "#231F20" },
    { id: "ciel", nom: "Ciel", hex: "#5E8EBE", texte: "#fff" },
    { id: "bordeaux", nom: "Bordeaux", hex: "#980A2B", texte: "#fff" }
  ];
  const COUTS = [10, 25, 60];               // coup de pouce 1, 2, solution
  const PTS = { enigme: 100, erreur: 10, coupable: 150, methode: 50 };
  const PENALITE_FINALE_MS = 30000;

  /* ------------------------------------------------------------------ */
  /* Stockage                                                            */
  /* ------------------------------------------------------------------ */
  function reglagesParDefaut() {
    return {
      nbEquipes: 4,
      equipes: COULEURS.map(c => ({ couleur: c.id, nom: "Équipe " + c.nom })),
      dureeEnquete: S.dureeEnquete,
      dureeFinale: S.dureeFinale,
      actives: S.enigmes.filter(e => e.reference).map(e => e.id),
      codes: {},
      seuilManuel: 3,
      rotationMin: 10,
      penaliteSec: 60,
      niveau: "decouverte",
      format: "complet",
      lienFin: "",
      cachette: "",
      pin: "2026"
    };
  }
  function lire(cle) { try { const v = localStorage.getItem(cle); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function ecrire(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); } catch (e) { /* stockage indisponible : on continue en mémoire */ } }

  const sauve = lire(LS_KEY) || {};
  const store = {
    reglages: Object.assign(reglagesParDefaut(), sauve.reglages || {}),
    partie: sauve.partie || null
  };
  function save() { if (!window.__razEnCours) ecrire(LS_KEY, store); }

  const R = () => store.reglages;
  const P = () => store.partie;

  /* ------------------------------------------------------------------ */
  /* Utilitaires                                                         */
  /* ------------------------------------------------------------------ */
  const pl = (n, mot, plur) => n + " " + (n > 1 ? (plur || mot + "s") : mot);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = sel => document.querySelector(sel);
  const now = () => Date.now();
  function fmt(ms) {
    const neg = ms < 0; ms = Math.abs(ms);
    const t = Math.ceil(ms / 1000), m = Math.floor(t / 60), s = t % 60;
    return (neg ? "−" : "") + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  const couleur = id => COULEURS.find(c => c.id === id) || COULEURS[0];
  const enigme = id => S.enigmes.find(e => e.id === id);
  const expert = () => R().niveau === "expert";
  const express = () => R().format === "express";
  const seuilFiche = () => express() ? 1 : R().seuilManuel;
  // Express : chaque équipe choisit une énigme ; tout est fini quand chaque équipe a résolu la sienne
  const tousExpressFinis = () => { const p = P(); return !!p && p.equipes.every(eq => eq.enigme && eq.resolues.some(r => r.id === eq.enigme)); };
  /* Niveaux : global (Découverte / Expert) ou par équipe et adaptatif (Découverte / Intermédiaire / Expert).
     Intermédiaire = supports Expert + fiche méthode posée sur la table : même code que l'Expert. */
  const adaptatif = () => R().niveau === "adaptatif";
  const inter = () => R().niveau === "inter";
  const niveauGlobal = () => expert() ? "expert" : inter() ? "inter" : "decouverte";
  const NIVEAUX = ["decouverte", "inter", "expert"];
  const NOM_NIV = { decouverte: "Découverte", inter: "Intermédiaire", expert: "Expert" };
  const SUPPORT_NIV = { decouverte: "supports Découverte", inter: "supports Expert + fiche méthode", expert: "supports Expert, sans fiche méthode" };
  const niveauParEquipe = () => adaptatif() || express();
  const niveauDefautEq = () => adaptatif() ? (R().niveauDepart || "inter") : niveauGlobal();
  const niveauEq = eq => niveauParEquipe() ? (eq && eq.niveau) || niveauDefautEq() : niveauGlobal();
  const NOM_NIV_JOUEUR = { decouverte: "Débutant", inter: "Intermédiaire", expert: "Expert" };
  const versionDe = (e, eq) => (niveauEq(eq) !== "decouverte" && e.expert) ? e.expert : e;   // contenu de l'énigme au niveau de l'équipe
  const expertBoitier = () => expert() || ((adaptatif() || inter()) && !!R().boitierExpert);
  const codeBase = e => versionDe(e).code || e.code;
  const codesDe = e => [...new Set([codeDe(e), e.code, e.expert && e.expert.code].filter(Boolean))];   // tous les niveaux sont acceptés
  const codeDe = e => (R().codes[e.id] || codeBase(e));
  // Stations de la rotation : figées au lancement de la partie. Énigmes en plus : ajoutées à la volée, hors rotation.
  const stationsBase = () => { const p = P(), ids = p && p.stations ? p.stations : R().actives; return S.enigmes.filter(e => ids.includes(e.id)); };
  const actives = () => { const p = P(), ids = new Set(p && p.stations ? p.stations : R().actives); ((p && p.bonus) || []).forEach(id => ids.add(id)); return S.enigmes.filter(e => ids.has(e.id)); };
  const fiche = id => S.fiches.find(f => f.id === id);
  const cachette = () => (R().cachette || "").trim() || S.cachette;

  function fichesPour(index, nb) {
    if (nb === 1) return index === 0 ? (expertBoitier() ? ["A", "B", "C", "D", "E"] : ["A", "B", "C", "D"]) : [];
    if (expertBoitier()) {
      if (nb <= 2) return [["A", "B", "E"], ["C", "D"]][index] || [];
      if (nb === 3) return [["A", "B"], ["C", "E"], ["D"]][index] || [];
      if (nb === 4) return [["A"], ["B"], ["C", "E"], ["D"]][index] || [];
      return [["A"], ["B"], ["C"], ["D"], ["E", "S"], []][index] || [];
    }
    if (nb <= 2) return [["A", "B"], ["C", "D"]][index] || [];
    if (nb === 3) return [["A", "B"], ["C"], ["D"]][index] || [];
    return [["A"], ["B"], ["C"], ["D"], ["S"], []][index] || [];
  }
  const nomsFiches = ids => ids.map(id => "fiche " + id + " (" + fiche(id).nom + ")").join(" et ");

  /* Chronos : { debut, pauseDebut, pauseCumul } */
  function ecoule(t) { if (!t || !t.debut) return 0; return (t.pauseDebut || now()) - t.debut - t.pauseCumul; }
  function resteEnquete() { const p = P(); return R().dureeEnquete * 60000 + (p.enquete.bonusMs || 0) - ecoule(p.enquete); }
  function resteFinale() { const p = P(); return R().dureeFinale * 60000 - p.finale.penalites * PENALITE_FINALE_MS - ecoule(p.finale); }
  function pause(t) { if (t.debut && !t.pauseDebut) t.pauseDebut = now(); }
  function reprendre(t) { if (t.pauseDebut) { t.pauseCumul += now() - t.pauseDebut; t.pauseDebut = null; } }

  function scoreEquipe(eq, avecAccusation) {
    let s = eq.resolues.length * PTS.enigme - eq.erreurs * PTS.erreur;
    Object.values(eq.coups).forEach(n => { for (let i = 0; i < n; i++) s -= COUTS[i]; });
    if (avecAccusation && eq.accusation) {
      if (eq.accusation.suspect === S.solution.suspect) s += PTS.coupable;
      if (eq.accusation.methode === S.solution.methode) s += PTS.methode;
    }
    return s;
  }

  /* Rotation des stations : chaque équipe change de station toutes les N minutes */
  function rotation() {
    const p = P(), min = Number(R().rotationMin) || 0;
    if (!p || !min || !p.enquete.debut || express()) return null;
    const st = stationsBase(), nb = Math.max(p.equipes.length, st.length), dur = min * 60000, e = ecoule(p.enquete);
    // Rotation validée à la main : le tour ne change que quand le game master appuie sur « Faire tourner ».
    const tour = p.tour || 1, debut = p.tourDebutE || 0;
    const reste = dur - (e - debut);
    return { tour, nb, dur, reste, fini: tour > nb, ecoule: e - debut };
  }
  /* Une équipe a fini sa station quand elle a trouvé le code de l'énigme de ce tour (ou qu'elle est en pause dossier) */
  function stationFinie(i, tour) {
    const e = stationDe(i, tour), eq = P().equipes[i];
    return !e || eq.resolues.some(r => r.id === e.id);
  }
  const tousFinis = rot => P().equipes.every((eq, i) => stationFinie(i, rot.tour));
  const DELAI_TOUR_MS = 20000;   // les équipes ont 20 s pour ranger avant de tourner
  function avancerTour() {
    const p = P(), rot = rotation();
    if (!rot || rot.fini) return;
    adapterNiveaux(rot.tour);
    p.tour = rot.tour + 1; p.tourDebutE = ecoule(p.enquete); p.tourDebutT = now();
    p.tousFinisA = null; p.attenteTour = false; save(); tic();
  }
  /* Affectation des stations, tour par tour. Tour 1 : l'équipe i commence à la station i (comme l'affiche).
     Ensuite chaque équipe passe à la station suivante… sauf si elle l'a déjà résolue (code trouvé en avance,
     énigme faite pendant un temps libre) : on cherche alors la meilleure répartition sans doublon.
     Chaque tour est figé dès qu'il commence ; les tours futurs ne sont qu'une prévision. */
  function affectation(tour) {
    const p = P(), st = stationsBase(), nE = p.equipes.length, nb = Math.max(nE, st.length);
    p.affect = p.affect || {};
    if (p.affect[tour]) return p.affect[tour];
    const rot = rotation(), courant = rot ? Math.min(rot.tour, rot.nb) : 1;
    let a;
    if (tour <= 1) a = p.equipes.map((eq, i) => i % nb);
    else {
      const prec = affectation(tour - 1);
      if (tour > courant) a = prec.map(s => (s + 1) % nb);           // prévision
      else a = meilleureAffectation(prec, nb, st);
    }
    if (tour <= courant && p.enquete.debut) { p.affect[tour] = a; save(); }
    return a;
  }
  function meilleureAffectation(prec, nb, st) {
    const eqs = P().equipes, resolu = (i, s) => s < st.length && eqs[i].resolues.some(r => r.id === st[s].id);
    const resteAFaire = i => st.some((e, s) => !resolu(i, s));
    const cout = (i, s) => {
      const def = (prec[i] + 1) % nb, ecart = (s - def + nb) % nb;
      if (s >= st.length) return (resteAFaire(i) ? 50 : 0) + ecart;          // pause dossier
      return (resolu(i, s) ? 100 : 0) + ecart;                                // déjà faite : à éviter
    };
    let best = null, bestC = Infinity;
    const pris = new Array(nb).fill(false), cur = [];
    (function chercher(i, c) {
      if (c >= bestC) return;
      if (i === eqs.length) { bestC = c; best = cur.slice(); return; }
      for (let s = 0; s < nb; s++) if (!pris[s]) { pris[s] = true; cur[i] = s; chercher(i + 1, c + cout(i, s)); pris[s] = false; }
    })(0, 0);
    return best || prec.map(s => (s + 1) % nb);
  }
  function stationDe(i, tour) {
    const st = stationsBase(), k = affectation(tour)[i];
    return k != null && k < st.length ? st[k] : null;
  }
  /* Salle : une table fixe par station, ce sont les équipes qui se déplacent. */
  const numTable = e => { const i = stationsBase().findIndex(x => x.id === e.id); return i >= 0 ? i + 1 : null; };
  const nomTable = e => { const n = numTable(e); return n ? "Table " + n : "Table de réserve"; };
  function planSalle() {
    const st = stationsBase(), n = st.length;
    const coulT = i => { const eq = P() && P().equipes[i]; return (eq ? couleur(eq.couleur) : COULEURS[i] || COULEURS[0]).hex; };   // couleur de la table = couleur de l'équipe qui y démarre
    const cases = st.map((e, i) => `<div class="ps-t" style="border-color:${coulT(i)}"><span class="ps-n" style="color:${coulT(i)}">Table ${i + 1}</span><strong>${e.id}</strong><span>${esc(e.nom)}</span></div>`).join("")
      + `<div class="ps-t ps-gm"><span class="ps-n">Table ${n + 1}</span><strong>Game master</strong><span>tablette, coups de pouce</span></div>`
      + `<div class="ps-t ps-res"><span class="ps-n">Table ${n + 2}</span><strong>E9</strong><span>La chaîne humaine (Makey Makey)</span></div>`;
    return `<div class="plan-salle">${cases}</div>`;
  }
  function tableauRotation() {
    const p = P(), st = stationsBase(), nb = Math.max(p.equipes.length, st.length), min = Number(R().rotationMin);
    const tete = p.equipes.map(eq => `<th><span class="couleur-pastille" style="background:${couleur(eq.couleur).hex};width:18px;height:18px;display:inline-block;vertical-align:middle"></span> ${esc(eq.nom.replace(/^Équipe /, ""))}</th>`).join("");
    let lignes = "";
    for (let t = 1; t <= nb; t++) {
      lignes += `<tr><td><strong>Tour ${t}</strong><div class="douce" style="font-size:14px">${(t - 1) * min}–${t * min} min</div></td>${p.equipes.map((eq, i) => { const e = stationDe(i, t); return `<td>${e ? `<strong>${nomTable(e)}</strong> <span class="douce">${e.id}</span>` : `<span class="douce">pause dossier</span>`}</td>`; }).join("")}</tr>`;
    }
    return `<table class="liste rotation"><thead><tr><th></th>${tete}</tr></thead><tbody>${lignes}</tbody></table>`;
  }
  let annonceT = null;
  function annoncerTour(t) {
    const p = P(), el = $("#annonce");
    if (!el) return;
    const lignes = p.equipes.map((eq, i) => { const e = stationDe(i, t); const c = couleur(eq.couleur); const deja = e && eq.resolues.some(r => r.id === e.id); return `<div class="an-l"><span class="an-p" style="background:${c.hex}"></span><strong>${esc(eq.nom)}</strong><span>→ ${e ? `<strong>${nomTable(e)}</strong> · ${e.id} ${esc(e.nom)} ${pastilleNiv(eq, true)}${deja ? " <em>(déjà résolue : relisez vos indices)</em>" : ""}` : "pause dossier"}</span></div>`; }).join("");
    el.innerHTML = `<div class="an-boite" data-a="fermerAnnonce"><div class="an-t">On tourne !</div><div class="an-s">Tour ${t} · levez-vous et changez de table. Le matériel reste sur sa table.</div><div class="an-lignes">${lignes}</div><div class="an-f">Touchez pour fermer</div></div>`;
    el.classList.remove("cache");
    clearTimeout(annonceT); annonceT = setTimeout(() => el.classList.add("cache"), 12000);
  }

  const DELAI_ACCUS_MS = 20000;
  /* Niveau adaptatif : rapide → on monte d'un niveau ; table non résolue → on descend */
  function adapterNiveaux(tour) {
    if (!adaptatif()) return;
    const p = P(), debutT = p.tourDebutT || p.enquete.debut, seuil = (Number(R().seuilRapide) || 3) * 60000;
    p.equipes.forEach((eq, i) => {
      const e = stationDe(i, tour); eq.evol = 0;
      if (!e) return;
      const res = eq.resolues.find(r => r.id === e.id);
      const k = NIVEAUX.indexOf(niveauEq(eq));
      if (res && res.t >= debutT && res.t - debutT <= seuil && k < 2) { eq.niveau = NIVEAUX[k + 1]; eq.evol = 1; }
      else if (!res && k > 0) { eq.niveau = NIVEAUX[k - 1]; eq.evol = -1; }
      else eq.niveau = NIVEAUX[k];
    });
    save();
  }
  const pastilleNiv = (eq, fleche) => adaptatif() ? `<span class="niv niv-${niveauEq(eq)}">${NOM_NIV[niveauEq(eq)]}${fleche && eq.evol ? (eq.evol > 0 ? " ▲" : " ▼") : ""}</span>` : "";

  /* Alertes sonores et visuelles à 5 minutes et à 1 minute de la fin (tour ou enquête) */
  function alerteTemps(cle, reste, duree) {
    const p = P(); p.alertes = p.alertes || {};
    for (const [m, txt] of [[5, "Plus que 5 minutes"], [1, "Plus qu'une minute !"]]) {
      const k = cle + "-" + m;
      if (duree > m * 60000 + 30000 && reste <= m * 60000 && reste > m * 60000 - 15000 && !p.alertes[k]) {
        p.alertes[k] = 1; save(); son(m === 1 ? "alarme" : "fin"); flash(m === 1);
        toast((cle === "enq" ? "Enquête : " : "Ce tour : ") + txt.toLowerCase());
      }
    }
  }
  function flash(fort) {
    document.body.classList.remove("flash", "flash-fort"); void document.body.offsetWidth;
    document.body.classList.add(fort ? "flash-fort" : "flash");
    setTimeout(() => document.body.classList.remove("flash", "flash-fort"), 3200);
  }
  function annoncerFinTour(tour) {
    const el = $("#annonce"); if (!el) return;
    clearTimeout(annonceT);
    el.innerHTML = `<div class="an-boite"><div class="an-t">Fin du tour ${tour}</div><div class="an-s">On finit sa phrase, on range la table. Le game master fait tourner quand tout le monde est prêt.</div>
      <div class="ligne" style="justify-content:center;margin-top:14px"><button class="btn grand" style="background:#fff;color:var(--rouge)" data-a="tourSuivant">Faire tourner les équipes</button><button class="btn contour" style="color:#fff;border-color:#fff" data-a="fermerAnnonce">Encore un instant</button></div></div>`;
    el.classList.remove("cache");
  }

  function annoncerAutoAccus() {
    const el = $("#annonce"); if (!el) return;
    clearTimeout(annonceT);
    el.innerHTML = `<div class="an-boite"><div class="an-t">Toutes les énigmes sont résolues !</div>
      <div class="an-s">Tous les indices sont débloqués. Passage à l'accusation dans <b id="autoAccusN">${DELAI_ACCUS_MS / 1000}</b> s.</div>
      <div class="ligne" style="justify-content:center;margin-top:14px"><button class="btn grand" style="background:#fff;color:var(--rouge)" data-a="autoAccusGo">Passer à l'accusation maintenant</button><button class="btn contour" style="color:#fff;border-color:#fff" data-a="autoAccusStop">Rester en enquête</button></div></div>`;
    el.classList.remove("cache");
  }

  function annoncerBonus(e) {
    const el = $("#annonce");
    if (!el) return;
    el.innerHTML = `<div class="an-boite" data-a="fermerAnnonce"><div class="an-t">Nouvelle énigme !</div><div class="an-s">${esc(e.id)} · ${esc(e.nom)} · ${esc(e.domaine)}</div><div class="an-l" style="justify-content:center"><span>La table de réserve vient d'ouvrir. Les équipes qui ont fini leur station peuvent y aller, à tour de rôle. Elle rapporte ${PTS.enigme} points.</span></div><div class="an-f">Touchez pour fermer</div></div>`;
    el.classList.remove("cache");
    clearTimeout(annonceT); annonceT = setTimeout(() => el.classList.add("cache"), 15000);
  }

  /* ------------------------------------------------------------------ */
  /* Son, écran allumé, plein écran                                      */
  /* ------------------------------------------------------------------ */
  let ctx = null;
  function son(type) {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const notes = {
        ok: [[660, 0, .12, "sine"], [990, .12, .22, "sine"]],
        err: [[160, 0, .45, "sawtooth"]],
        tic: [[880, 0, .05, "square"]],
        fin: [[523, 0, .2, "triangle"], [659, .2, .2, "triangle"], [784, .4, .2, "triangle"], [1047, .6, .5, "triangle"]],
        alarme: [[440, 0, .3, "square"], [330, .35, .3, "square"], [440, .7, .3, "square"], [330, 1.05, .3, "square"]]
      }[type] || [];
      const t0 = ctx.currentTime;
      notes.forEach(([f, d, dur, forme]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = forme; o.frequency.value = f;
        g.gain.setValueAtTime(.0001, t0 + d);
        g.gain.exponentialRampToValueAtTime(.25, t0 + d + .01);
        g.gain.exponentialRampToValueAtTime(.0001, t0 + d + dur);
        o.connect(g).connect(ctx.destination); o.start(t0 + d); o.stop(t0 + d + dur + .05);
      });
    } catch (e) { /* pas de son, pas grave */ }
  }
  let verrouEcran = null;
  async function garderEcranAllume() {
    try { if ("wakeLock" in navigator && !verrouEcran) { verrouEcran = await navigator.wakeLock.request("screen"); verrouEcran.addEventListener("release", () => { verrouEcran = null; }); } } catch (e) { /* refusé */ }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") garderEcranAllume(); });
  function pleinEcran() {
    try { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } catch (e) { /* non pris en charge */ }
  }

  /* ------------------------------------------------------------------ */
  /* Fenêtres, toasts, code animateur                                    */
  /* ------------------------------------------------------------------ */
  let modal = null; // { rendu: () => html, ... }
  function ouvrir(m) { modal = m; rendreModal(); }
  function fermer() { modal = null; rendreModal(); }
  function rendreModal() {
    const el = $("#modal");
    if (!modal) { el.innerHTML = ""; return; }
    el.innerHTML = `<div class="voile" data-a="voile"><div class="fenetre ${modal.large ? "large" : ""}" data-stop>${modal.rendu()}</div></div>`;
  }
  let toastT = null;
  function toast(msg) {
    const el = $("#toast"); el.textContent = msg; el.classList.remove("cache");
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.add("cache"), 2600);
  }

  function demander(titre, texte, libelleOui, surOui) {
    ouvrir({ surOui, rendu: () => `<div class="entete"><h2>${esc(titre)}</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>
      <p style="font-size:19px">${esc(texte)}</p><div class="ligne mt"><button class="btn" data-a="oui">${esc(libelleOui)}</button><button class="btn contour" data-a="fermer">Annuler</button></div>` });
  }

  let adminJusqua = 0;
  // Après une remise à zéro : on recharge l'appli sur l'accueil, sans réécrire ce qui vient d'être effacé
  function recharger(sansSauver) {
    if (sansSauver) window.__razEnCours = true;
    location.replace(location.pathname + "#accueil"); location.reload();
  }
  function avecCode(suite, toujours) {
    if (!R().pin || (now() < adminJusqua && !toujours)) { suite(); return; }
    const m = {
      saisie: "", erreur: false,
      rendu() {
        return `<div class="entete"><h2>${toujours ? "Confirmez avec le code animateur" : "Code animateur"}</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>
          ${saisieHTML(this.saisie, R().pin.length, this.erreur ? "erreur" : "")}
          ${paveHTML("pin")}`;
      },
      touche(k) {
        if (k === "eff") this.saisie = this.saisie.slice(0, -1);
        else if (k === "ok") return this.valider();
        else if (this.saisie.length < R().pin.length) this.saisie += k;
        this.erreur = false;
        if (this.saisie.length === R().pin.length) return this.valider();
        rendreModal();
      },
      valider() {
        if (this.saisie === R().pin) { adminJusqua = now() + 10 * 60000; fermer(); suite(); }
        else { this.erreur = true; this.saisie = ""; son("err"); rendreModal(); }
      }
    };
    ouvrir(m);
  }

  function saisieHTML(valeur, n, etat) {
    let h = `<div class="saisie ${etat || ""}">`;
    for (let i = 0; i < n; i++) h += `<div class="case ${i === valeur.length ? "active" : ""}">${esc(valeur[i] || "")}</div>`;
    return h + "</div>";
  }
  function paveHTML(cible) {
    const t = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "eff", "0", "ok"];
    return `<div class="pave">${t.map(k => `<button data-a="pave" data-cible="${cible}" data-k="${k}" class="${k === "ok" ? "valider" : k === "eff" ? "effacer" : ""}">${k === "eff" ? "Effacer" : k === "ok" ? "Valider" : k}</button>`).join("")}</div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Partie                                                              */
  /* ------------------------------------------------------------------ */
  function nouvellePartie() {
    const nb = R().nbEquipes;
    store.partie = {
      phase: "brief",
      creeLe: now(),
      equipes: R().equipes.slice(0, nb).map((e, i) => ({
        couleur: e.couleur, nom: e.nom, fiches: fichesPour(i, nb),
        resolues: [], coups: {}, erreurs: 0, verrouJusqua: 0, ficheRemise: false, accusation: null, niveau: niveauDefautEq(), evol: 0
      })),
      enquete: { debut: null, pauseDebut: null, pauseCumul: 0, bonusMs: 0 },
      finale: { debut: null, pauseDebut: null, pauseCumul: 0, penalites: 0, ouvertA: null },
      etape: 0,
      finSonnee: false,
      stations: R().actives.slice(),
      bonus: []
    };
    save();
    aller("jeu");
  }

  /* Indices connus d'une équipe : celui de chaque énigme résolue (ou le premier libre si déjà connu),
     et tous les indices restants quand l'équipe a résolu toutes les énigmes de la séance. */
  function indicesConnus(eq) {
    const N = S.indices.length, connus = new Set();
    for (const r of eq.resolues) {
      const e = enigme(r.id);
      let n = e && e.indice;
      if (!n || n > N || connus.has(n)) { n = 0; for (let k = 1; k < N; k++) if (!connus.has(k)) { n = k; break; } }
      if (n) connus.add(n);
    }
    const toutFini = express() ? tousExpressFinis() : stationsBase().every(e => eq.resolues.some(r => r.id === e.id));
    if (toutFini) for (let k = 1; k <= N; k++) connus.add(k);
    return connus;
  }
  function saisirCode(iEq, code) {
    const p = P(), eq = p.equipes[iEq];
    const e = actives().find(x => (niveauParEquipe() ? codesDe(x) : [codeDe(x)]).includes(code));
    if (e && eq.resolues.some(r => r.id === e.id)) return { type: "deja", e };
    if (e && express() && eq.enigme !== e.id && !(p.bonus || []).includes(e.id)) return { type: "autre", e, prop: p.equipes.find(x => x.enigme === e.id) || null };
    if (!e) {
      eq.erreurs++; eq.verrouJusqua = now() + R().penaliteSec * 1000; save(); son("err");
      return { type: "faux" };
    }
    const avant = indicesConnus(eq);
    eq.resolues.push({ id: e.id, t: now(), niveau: niveauEq(eq) }); save(); son("ok");
    const k = eq.resolues.length;
    const nouveaux = [...indicesConnus(eq)].filter(n => !avant.has(n)).sort((x, y) => x - y).map(n => ({ n, ...S.indices[n - 1] }));
    return { type: "ok", e, indices: nouveaux, rang: k, fiche: k === seuilFiche() && eq.fiches.length ? eq.fiches : null };
  }

  /* ------------------------------------------------------------------ */
  /* Routage                                                             */
  /* ------------------------------------------------------------------ */
  function vue() { return (location.hash || "#").slice(1) || "accueil"; }
  function aller(v) { if (vue() === v) rendre(); else location.hash = v === "accueil" ? "" : v; }
  window.addEventListener("hashchange", () => { modal = null; rendreModal(); rendre(); });

  function rendre() {
    const v = vue();
    document.body.classList.toggle("ecran-noir", v === "station" || v === "boitier");
    const app = $("#app");
    if (v === "reglages") app.innerHTML = vueReglages();
    else if (v === "jeu" && P()) app.innerHTML = vueJeu();
    else if (v === "station") app.innerHTML = vueStation();
    else if (v === "boitier") app.innerHTML = vueBoitier();
    else if (v === "forum" && S.forum) app.innerHTML = vueForum();
    else app.innerHTML = vueAccueil();
    if (v === "jeu" && P() && ["enquete", "finale"].includes(P().phase)) garderEcranAllume();
    if (v === "station" || v === "boitier" || v === "forum") garderEcranAllume();
    tic();
  }

  function barre(contenuDroite) {
    return `<header class="topbar">
      <div class="brand"><span class="etiquette">ISEN Méditerranée · Fablab</span><span class="titre">${esc(S.titre)}</span></div>
      <div class="spacer"></div>${contenuDroite || ""}
      <button class="icon-btn" data-a="pleinecran" aria-label="Plein écran" title="Plein écran">⤢</button>
    </header>`;
  }

  /* ------------------------------------------------------------------ */
  /* Accueil                                                             */
  /* ------------------------------------------------------------------ */
  function vueAccueil() {
    const p = P();
    const reprise = p ? `<button class="tuile-menu" data-a="aller" data-v="jeu"><span class="etiquette">Partie en cours</span><strong>Reprendre la partie</strong><span>${p.equipes.length} équipes · phase : ${esc(libellePhase(p.phase))}</span></button>` : "";
    return barre() + `<main class="page"><div class="accueil-hero">
      <section class="panneau rouge pile hero-pixel"><img class="mascotte" src="img/pixel.png" alt="PIXEL, la mascotte du Fablab"><span class="etiquette" style="color:#fff">Jeu d'enquête · 1h30 · 2 à 6 équipes</span>
        <h1>${esc(S.titre)}</h1><p style="font-size:22px">${esc(S.accroche)}</p>
        <p style="margin-top:auto;opacity:.9">Application du maître du jeu. Elle fonctionne hors ligne une fois installée sur la tablette.<br><span style="font-size:14px;opacity:.8">Version ${VERSION_APP}</span></p></section>
      <section class="pile">${reprise}
        <button class="tuile-menu" data-a="nouvelle"><span class="etiquette">Animateur</span><strong>Nouvelle partie</strong><span>Vérifie les réglages, puis lance le briefing.</span></button>
        <div class="grille ${enigme("E9") && !enigme("E9").veille ? "g2" : ""}">
          ${enigme("E9") && !enigme("E9").veille ? `<button class="tuile-menu" data-a="aller" data-v="station"><span class="etiquette">2e tablette · Énigme en plus E9</span><strong>La chaîne humaine</strong><span>Si tu ajoutes E9 : Makey Makey branché en USB.</span></button>` : ""}
          <button class="tuile-menu" data-a="aller" data-v="boitier"><span class="etiquette">2e tablette · Finale</span><strong>Boîtier virtuel</strong><span>Le système de sécurité PIXEL-LOCK.</span></button>
        </div>
        ${S.forum ? `<button class="tuile-menu" data-a="aller" data-v="forum"><span class="etiquette">Salon, forum, JPO · ${FO.duree} min · Découverte ou Défi</span><strong>Mode Forum</strong><span>3 missions éclair, un code à 3 chiffres, les groupes s'enchaînent.</span></button>` : ""}
        <button class="tuile-menu" data-a="reglages"><span class="etiquette">Animateur</span><strong>Réglages</strong><span>Équipes, durées, énigmes, codes, QR code de fin.</span></button>
      </section></div></main>`;
  }
  function libellePhase(ph) { return { brief: "Briefing", enquete: "Enquête", accusation: "Accusation", finale: "Finale", revelation: "Révélation" }[ph] || ph; }

  /* ------------------------------------------------------------------ */
  /* Réglages                                                            */
  /* ------------------------------------------------------------------ */
  function vueReglages() {
    const r = R();
    const minutes = actives().reduce((a, e) => a + e.minutes, 0);
    const equipes = r.equipes.slice(0, r.nbEquipes).map((e, i) => {
      const c = couleur(e.couleur);
      return `<div class="ligne"><span class="couleur-pastille" style="background:${c.hex}"></span>
        <div class="champ" style="flex:1"><input type="text" value="${esc(e.nom)}" data-set="equipe" data-i="${i}" aria-label="Nom de l'équipe ${i + 1}"></div>
        <span class="douce fiche-label">${esc(nomsFiches(fichesPour(i, r.nbEquipes)) || "pas de fiche")}</span></div>`;
    }).join("");
    const lignes = S.enigmes.map(e => `<tr>
      <td><input type="checkbox" class="coche" data-set="active" data-id="${e.id}" ${r.actives.includes(e.id) && !e.veille ? "checked" : ""} ${e.veille ? "disabled title=\"En veille\"" : ""} aria-label="Jouer ${esc(e.nom)}"></td>
      <td><strong>${e.id}</strong></td><td>${esc(e.nom)}${e.veille ? ` <span class="douce">· en veille</span>` : ""}</td><td class="douce">${esc(e.domaine)}</td><td>${e.minutes} min</td>
      <td><input type="text" inputmode="numeric" maxlength="4" value="${esc(codeDe(e))}" data-set="code" data-id="${e.id}" aria-label="Code de ${esc(e.nom)}"></td></tr>`).join("");
    return barre(`<button class="btn contour petit" data-a="aller" data-v="accueil">Accueil</button>`) + `<main class="page pile">
      <h1>Réglages</h1>
      <section class="panneau pile"><h2 style="margin:0">Niveau</h2>
        <div class="grille g3">
          <button class="carte choix ${r.niveau === "decouverte" || !r.niveau ? "choisi" : ""}" data-a="niveau" data-v="decouverte"><div class="num">Seconde, JPO, grand public</div><strong>Découverte</strong><div class="douce" style="font-size:15px">Énigmes guidées, finale de 10 minutes.</div></button>
          <button class="carte choix ${r.niveau === "inter" ? "choisi" : ""}" data-a="niveau" data-v="inter"><div class="num">Première, Terminale</div><strong>Intermédiaire</strong><div class="douce" style="font-size:15px">Supports « Expert » avec la fiche méthode posée sur chaque table : mêmes énigmes, la démarche est expliquée pas à pas. Finale au choix.</div></button>
          <button class="carte choix ${r.niveau === "expert" ? "choisi" : ""}" data-a="niveau" data-v="expert"><div class="num">Terminale scientifique, 1re année</div><strong>Expert</strong><div class="douce" style="font-size:15px">Calculs, Vigenère, hexadécimal ; finale de 6 minutes, 3 erreurs maximum et un 5e module (loi d'Ohm). Supports « Expert » à imprimer.</div></button>
        </div>
        <button class="carte choix ${r.niveau === "adaptatif" ? "choisi" : ""}" data-a="niveau" data-v="adaptatif"><div class="num">Groupes hétérogènes, 1re année</div><strong>Par équipe, adaptatif</strong><div class="douce" style="font-size:15px">Chaque équipe a son niveau (Découverte, Intermédiaire, Expert), qui monte si elle va vite et descend si elle bloque. Sur chaque table : supports Découverte, supports Expert et fiche méthode.</div></button>
        ${r.niveau === "inter" ? `<div class="ligne"><span>Finale</span><button class="btn petit ${r.boitierExpert ? "contour" : ""}" data-a="boitierNiv" data-v="0">Boîtier Découverte</button><button class="btn petit ${r.boitierExpert ? "" : "contour"}" data-a="boitierNiv" data-v="1">Boîtier Expert</button></div>` : ""}
        ${r.niveau === "adaptatif" ? `<div class="ligne"><span>Monter d'un niveau si la table est résolue en moins de</span>${[2, 3, 4, 5].map(m => `<button class="btn petit ${Number(r.seuilRapide || 3) === m ? "" : "contour"}" data-a="seuilRapide" data-m="${m}">${m} min</button>`).join("")}</div>
        <div class="ligne"><span>Niveau de départ par défaut</span>${NIVEAUX.map(n => `<button class="btn petit ${(r.niveauDepart || "inter") === n ? "" : "contour"}" data-a="niveauDefaut" data-v="${n}">${NOM_NIV[n]}</button>`).join("")}</div>
        <div class="ligne"><span>Finale</span><button class="btn petit ${r.boitierExpert ? "contour" : ""}" data-a="boitierNiv" data-v="0">Boîtier Découverte</button><button class="btn petit ${r.boitierExpert ? "" : "contour"}" data-a="boitierNiv" data-v="1">Boîtier Expert</button></div>` : ""}
        <p class="douce" style="margin:0">Le niveau se règle sur chaque tablette : pensez aussi au boîtier (menu Animateur du boîtier).</p></section>
      <section class="panneau pile"><h2 style="margin:0">Format</h2>
        <div class="grille g2">
          <button class="carte choix ${r.format !== "express" ? "choisi" : ""}" data-a="format" data-v="complet"><div class="num">1h30 · 4 à 6 équipes</div><strong>Complet</strong><div class="douce" style="font-size:15px">Toutes les équipes font toutes les énigmes, en rotation. Enquête de 45 minutes.</div></button>
          <button class="carte choix ${r.format === "express" ? "choisi" : ""}" data-a="format" data-v="express"><div class="num">25 à 40 min · peu de participants</div><strong>Express</strong><div class="douce" style="font-size:15px">Chaque équipe (ou chaque élève) choisit une énigme selon ses goûts. Tout le monde joue en même temps ; une équipe qui a fini aide les autres. Enquête de 10 min (Découverte) ou 20 min (Expert).</div></button>
        </div></section>
      <div class="grille g2">
        <section class="panneau pile"><h2>Équipes</h2>
          <div class="stepper"><button class="icon-btn" data-a="nbEquipes" data-d="-1" aria-label="Moins d'équipes">−</button><span class="val">${r.nbEquipes}</span><button class="icon-btn" data-a="nbEquipes" data-d="1" aria-label="Plus d'équipes">+</button><span class="douce">${express() ? "équipes (1 par énigme au plus)" : "équipes (2 à 6)"}</span></div>
          ${equipes}
        </section>
        <section class="panneau pile"><h2>Durées et règles</h2>
          <div class="grille g2">
            <div class="champ"><label>Enquête (minutes)</label><input type="number" min="10" max="120" value="${r.dureeEnquete}" data-set="num" data-k="dureeEnquete"></div>
            <div class="champ"><label>Finale (minutes)</label><input type="number" min="3" max="30" value="${r.dureeFinale}" data-set="num" data-k="dureeFinale"></div>
            <div class="champ"><label>Blocage après erreur (secondes)</label><input type="number" min="0" max="300" value="${r.penaliteSec}" data-set="num" data-k="penaliteSec"></div>
            <div class="champ"><label>Page du manuel après (énigmes)</label><input type="number" min="1" max="8" value="${r.seuilManuel}" data-set="num" data-k="seuilManuel"></div>
            <div class="champ"><label>Rotation des stations (minutes, 0 = circulation libre)</label><input type="number" min="0" max="30" value="${r.rotationMin}" data-set="num" data-k="rotationMin"></div>
          </div>
          <div class="champ"><label>Cachette de PIXEL (affichée à l'ouverture du boîtier et à la révélation)</label><input type="text" placeholder="${esc(S.cachette)}" value="${esc(r.cachette)}" data-set="txt" data-k="cachette"></div>
          <div class="champ"><label>Lien du QR code de fin (formulaire, inscription JPO…)</label><input type="url" placeholder="https://…" value="${esc(r.lienFin)}" data-set="txt" data-k="lienFin"></div>
          <div class="champ"><label>Code animateur (vide = pas de code)</label><input type="text" inputmode="numeric" maxlength="8" value="${esc(r.pin)}" data-set="txt" data-k="pin"></div>
        </section>
      </div>
      <section class="panneau pile"><div class="ligne"><h2 style="margin:0;flex:1">Énigmes jouées</h2><span class="etiquette-contour">${actives().length} énigmes · ~${minutes} min de jeu</span></div>
        <p class="douce">Chaque code doit être unique. Les codes modifiés ici sont gardés sur cette tablette.</p>
        <table class="liste"><thead><tr><th></th><th>#</th><th>Énigme</th><th>Domaine</th><th>Durée</th><th>Code</th></tr></thead><tbody>${lignes}</tbody></table>
      </section>
      <div class="ligne"><button class="btn grand" data-a="lancerPartie">Lancer une nouvelle partie</button><button class="btn contour" data-a="resetReglages">Revenir aux réglages d'origine</button></div>
      <section class="panneau pile"><h2 style="margin:0">Remettre l'appli à zéro</h2>
        <p class="douce" style="margin:0">Pratique après des tests. Double validation : une confirmation, puis le code animateur.</p>
        <div class="ligne"><button class="btn contour" data-a="razPartie">Effacer la partie et le boîtier</button><button class="btn" data-a="razTout">Tout effacer (réglages compris)</button></div>
      </section><div class="ligne" style="display:none"></div>
    </main>`;
  }

  /* ------------------------------------------------------------------ */
  /* Jeu                                                                 */
  /* ------------------------------------------------------------------ */
  function vueJeu() {
    const p = P();
    if (p.phase === "brief") return vueBrief();
    if (p.phase === "enquete") return vueEnquete();
    if (p.phase === "accusation") return vueAccusation();
    if (p.phase === "finale") return vueFinale();
    return vueRevelation();
  }

  function cartesSuspects() {
    return `<div class="grille" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">${S.suspects.map(s => `<div class="carte"><div class="num">Suspect n° ${s.n}</div><h3>${esc(s.nom)}</h3><p class="douce" style="margin:0 0 6px">${esc(s.role)}</p><p style="margin:0;font-size:16px">${esc(s.mobile)}</p></div>`).join("")}</div>`;
  }

  function choixExpressHTML() {
    const p = P();
    const lignes = p.equipes.map((eq, i) => {
      const c = couleur(eq.couleur);
      const boutons = actives().map(e => {
        const prise = p.equipes.find((x, j) => j !== i && x.enigme === e.id);
        return `<button class="carte choix ${eq.enigme === e.id ? "choisi" : ""}" data-a="choixExpress" data-i="${i}" data-id="${e.id}" ${prise ? `style="opacity:.45"` : ""}><div class="num">${esc(e.domaine)}</div><strong>${e.id} · ${esc(e.nom)}</strong>${prise ? `<div class="douce" style="font-size:14px">prise par ${esc(prise.nom)}</div>` : ""}</button>`;
      }).join("");
      const niv = `<div class="ligne" style="gap:8px"><span class="douce">Votre niveau :</span>${NIVEAUX.map(n => `<button class="btn petit ${niveauEq(eq) === n ? "" : "contour"}" data-a="niveauExpress" data-i="${i}" data-v="${n}">${NOM_NIV_JOUEUR[n]}</button>`).join("")}<span class="douce" style="font-size:14px">→ ${SUPPORT_NIV[niveauEq(eq)]}</span></div>`;
      return `<div class="pile" style="gap:8px"><div class="ligne"><span class="couleur-pastille" style="background:${c.hex}"></span><strong style="font-size:20px">${esc(eq.nom)}</strong></div>${niv}<div class="grille" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">${boutons}</div></div>`;
    }).join("");
    return `<section class="panneau pile"><h2 style="margin:0">Format express : chaque équipe choisit son énigme</h2>
      <p class="douce" style="margin:0">Selon vos goûts : électronique, intelligence artificielle, cybersécurité ou informatique. Toutes les équipes jouent en même temps. Une équipe qui a fini va aider une autre, sans lui donner la réponse ; quand chacune a trouvé son code, vous mettez vos indices en commun pour la finale.</p>${lignes}</section>`;
  }

  function vueBrief() {
    return barre(`<span class="phase-pill">Briefing</span><button class="btn contour petit" data-a="animateur">Animateur</button>`) + `<main class="page pile">
      <div class="grille g2">
        <section class="panneau pile" style="background:var(--rouge);color:#fff"><div class="mission-tete"><div><span class="etiquette" style="color:#fff">Mission</span><h1 style="color:#fff">${esc(S.titre)}</h1></div><img class="mascotte-mini" src="img/pixel.png" alt="PIXEL"></div>${S.pitch.map(t => `<p style="font-size:20px">${esc(t)}</p>`).join("")}</section>
        <section class="panneau pile"><h2>Les règles</h2><ol style="margin:0;padding-left:24px;font-size:19px">${(express() ? ["Chaque équipe joue l'énigme qu'elle a choisie ci-dessous. Toutes les équipes jouent en même temps.", ...S.regles.slice(1), "Vous avez fini ? Allez aider une autre équipe, sans lui donner la réponse : c'est elle qui saisit son code."] : S.regles).map(t => `<li style="margin-bottom:8px">${esc(t)}</li>`).join("")}</ol>
          <p class="douce">${express() ? "Format express · " + pl(P().equipes.length, "énigme") + " en parallèle" : actives().length + " stations"} · ${R().dureeEnquete} minutes d'enquête · puis une finale où toutes les équipes devront coopérer.${expert() ? " <strong>Niveau Expert.</strong>" : inter() ? " <strong>Niveau Intermédiaire.</strong>" : ""}</p></section>
      </div>
      ${express() ? choixExpressHTML() : ""}
      ${adaptatif() ? `<section class="panneau pile"><h2 style="margin:0">Niveau de départ de chaque équipe</h2>
        <p class="douce" style="margin:0">À chaque changement de table : table résolue en moins de ${R().seuilRapide || 3} min → niveau au-dessus ; table non résolue → niveau en dessous. Découverte = supports Découverte ; Intermédiaire = supports Expert + fiche méthode ; Expert = supports Expert seuls.</p>
        ${P().equipes.map((eq, i) => `<div class="ligne"><span class="couleur-pastille" style="background:${couleur(eq.couleur).hex}"></span><strong style="min-width:150px">${esc(eq.nom)}</strong>${NIVEAUX.map(n => `<button class="btn petit ${niveauEq(eq) === n ? "" : "contour"}" data-a="niveauDepart" data-i="${i}" data-v="${n}">${NOM_NIV[n]}</button>`).join("")}</div>`).join("")}</section>` : ""}
      ${!express() && Number(R().rotationMin) ? `<section class="pile"><h2>La salle</h2><p class="douce" style="margin:0">Une station par table, le matériel ne bouge pas : ce sont les équipes qui changent de table.</p>${planSalle()}<h2>Qui commence où ?</h2><p class="douce" style="margin:0">Toutes les ${R().rotationMin} minutes, la tablette sonne « On tourne ! » : chaque équipe se lève et va à la table indiquée.</p>${tableauRotation()}</section>` : ""}
      <section class="pile"><h2>Les suspects</h2>${cartesSuspects()}</section>
      <div class="ligne"><button class="btn grand" data-a="lancerEnquete">Lancer l'enquête · ${R().dureeEnquete}:00</button></div>
    </main>`;
  }

  function tuileEquipe(eq, i, mode) {
    const c = couleur(eq.couleur);
    const n = express() ? 1 : actives().length;
    const puces = Array.from({ length: n }, (_, k) => `<span class="puce ${k < eq.resolues.length ? "pleine" : ""}"></span>`).join("");
    let bas = "", verrou = "";
    if (mode === "enquete") {
      const rot = rotation();
      if (express() && eq.enigme) { const e = enigme(eq.enigme), fait = eq.resolues.some(r => r.id === e.id); bas += `<span class="badge-station">${NOM_NIV_JOUEUR[niveauEq(eq)]} · ${SUPPORT_NIV[niveauEq(eq)]}</span><span class="badge-station">Énigme ${e.id} · ${esc(e.nom)}${fait ? " ✓ résolue" : ""}</span>`; }
      if (rot && !rot.fini) { const e = stationDe(i, rot.tour); bas += `<span class="badge-station">${e ? nomTable(e) + " · " + e.id + " " + esc(e.nom) + (stationFinie(i, rot.tour) ? " ✓ finie" : "") : "Pause : relisez votre dossier"}</span>${adaptatif() ? `<span class="badge-station" data-a="niveauEquipe" data-i="${i}">Niveau ${NOM_NIV[niveauEq(eq)]}${eq.evol ? (eq.evol > 0 ? " ▲" : " ▼") : ""} · changer</span>` : ""}`; }
      bas += `<div class="cta">Saisir un code</div>`;
      if (eq.verrouJusqua > now()) verrou = `<div class="verrou" data-verrou="${i}"><span>Clavier bloqué</span><span class="gros" data-reste="${i}">${fmt(eq.verrouJusqua - now())}</span><span style="font-size:15px;font-weight:600">Mauvais code : −${PTS.erreur} points</span></div>`;
    } else if (mode === "accusation") {
      bas = `<div class="cta">${eq.accusation ? "Accusation déposée ✓" : "Déposer l'accusation"}</div>`;
    }
    const fiche = eq.fiches.length && eq.resolues.length >= seuilFiche() ? `<span class="badge-fiche">${eq.ficheRemise ? "Fiche " + eq.fiches.join("+") + " remise" : "Fiche " + eq.fiches.join("+") + " à remettre"}</span>` : "";
    return `<button class="tuile-equipe ${c.texte !== "#fff" ? "texte-encre" : ""}" style="background:${c.hex}" data-a="${mode === "accusation" ? "accuser" : "equipe"}" data-i="${i}">
      <span class="nom">${esc(eq.nom)}</span>
      <div class="stats"><span><span class="gros">${eq.resolues.length}</span> / ${n} énigmes</span><span><span class="gros">${scoreEquipe(eq, false)}</span> pts</span></div>
      <div class="puces">${puces}</div>${fiche}${bas}${verrou}</button>`;
  }

  function tuileBonus(e) {
    const p = P(), faites = p.equipes.filter(eq => eq.resolues.some(r => r.id === e.id));
    const pastilles = p.equipes.map(eq => `<span class="pastille-bonus ${eq.resolues.some(r => r.id === e.id) ? "ok" : ""}" style="background:${couleur(eq.couleur).hex}"></span>`).join("");
    return `<button class="tuile-equipe tuile-bonus" data-a="bonusTuile" data-id="${e.id}">
      <span class="etiquette" style="color:rgba(255,252,247,.75)">Énigme en plus · ${esc(e.domaine)}</span>
      <span class="nom">${esc(e.id)} · ${esc(e.nom)}</span>
      <div class="pastilles">${pastilles}<span style="margin-left:8px">${faites.length} / ${p.equipes.length} équipes</span></div>
      <div class="cta">Saisir un code</div></button>`;
  }
  function fenetreChoixEquipe(e) {
    return {
      rendu() {
        const p = P();
        const boutons = p.equipes.map((eq, i) => {
          const c = couleur(eq.couleur), fait = eq.resolues.some(r => r.id === e.id), bloque = eq.verrouJusqua > now();
          return `<button class="choix-equipe ${c.texte !== "#fff" ? "texte-encre" : ""}" style="background:${c.hex}" data-a="equipe" data-i="${i}" ${fait || bloque ? "disabled" : ""}>${esc(eq.nom)}${fait ? "<small>déjà résolue ✓</small>" : bloque ? "<small>clavier bloqué</small>" : ""}</button>`;
        }).join("");
        return `<div class="entete"><h2>${esc(e.id)} · ${esc(e.nom)}</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>
          <p class="centre" style="font-size:20px">Quelle est votre équipe ?</p><div class="grille g2">${boutons}</div>`;
      }
    };
  }

  function vueEnquete() {
    const p = P();
    const enPause = !!p.enquete.pauseDebut;
    return barre(`<span class="phase-pill">${enPause ? "En pause" : "Enquête"}</span>${rotation() ? `<button class="rot" id="rot" data-a="tourSuivant">Tour –</button>` : ""}<span class="chrono" id="chrono">--:--</span>
        <button class="btn contour petit" data-a="dossierGeneral">Suspects</button><button class="btn contour petit" data-a="animateur">Animateur</button>`) +
      `<main class="page pile"><div class="equipes">${p.equipes.map((eq, i) => tuileEquipe(eq, i, "enquete")).join("")}</div>
       ${(p.bonus || []).length ? `<div class="equipes">${p.bonus.map(id => tuileBonus(enigme(id))).join("")}</div>` : ""}
       <p class="douce centre">Touche la couleur de ton équipe pour saisir un code, demander un coup de pouce ou relire ton dossier.</p></main>`;
  }

  function vueAccusation() {
    const p = P();
    const manquantes = p.equipes.filter(eq => eq.fiches.length && !eq.ficheRemise);
    return barre(`<span class="phase-pill">Accusation</span><button class="btn contour petit" data-a="dossierGeneral">Suspects</button><button class="btn contour petit" data-a="animateur">Animateur</button>`) +
      `<main class="page pile"><section class="panneau"><h2>Qui a pris PIXEL, et comment ?</h2><p style="font-size:19px;margin:0">Chaque équipe désigne en secret un suspect et une méthode. Bon coupable : +${PTS.coupable} points. Bonne méthode : +${PTS.methode} points. Les réponses restent cachées jusqu'à la révélation.</p></section>
       <div class="equipes">${p.equipes.map((eq, i) => tuileEquipe(eq, i, "accusation")).join("")}</div>
       ${manquantes.length ? `<section class="panneau pile"><h3>Avant la finale, remettre les pages du manuel</h3>${manquantes.map(eq => `<div class="ligne"><span class="couleur-pastille" style="background:${couleur(eq.couleur).hex}"></span><span style="flex:1">${esc(eq.nom)} : ${esc(nomsFiches(eq.fiches))}</span><button class="btn petit bleu" data-a="ficheRemise" data-i="${p.equipes.indexOf(eq)}">Fiche remise</button></div>`).join("")}</section>` : ""}
       <div class="ligne"><button class="btn grand" data-a="versFinale">Passer à la finale : ouvrir le boîtier</button></div></main>`;
  }

  function vueFinale() {
    return barre(`<span class="phase-pill">Finale</span><button class="btn contour petit" data-a="animateur">Animateur</button>`) +
      `<main class="page pile"><section class="panneau nuit pile centre"><span class="etiquette" style="color:var(--creme)">Finale</span><h2 style="color:#fff">Le boîtier PIXEL-LOCK</h2>
        <p>La finale se joue sur cette tablette, module par module.</p>
        <div class="ligne" style="justify-content:center"><button class="btn grand" data-a="aller" data-v="boitier">Ouvrir le boîtier</button>${B.partie === P().creeLe ? `<button class="btn contour" style="color:#fff;border-color:#fff" data-a="finaleVersRevelation">Passer à la révélation</button>` : ""}</div></section></main>`;
  }

  function vueRevelation() {
    const p = P(), et = p.etape || 0;
    const sol = S.suspects.find(s => s.n === S.solution.suspect);
    const meth = S.methodes.find(m => m.id === S.solution.methode);
    const temps = p.finale.ouvertA && p.finale.debut ? fmt(p.finale.ouvertA - p.finale.debut - p.finale.pauseCumul + p.finale.penalites * PENALITE_FINALE_MS) : null;
    let corps = "";
    if (et === 0) {
      corps = `<section class="panneau pile centre" style="background:var(--rouge);color:#fff;padding:64px"><span class="etiquette" style="color:#fff">Système déverrouillé${temps ? " en " + temps : ""}</span><h1 style="color:#fff;font-size:56px">${esc(cachette())}</h1><img class="mascotte-ouvert" src="img/pixel.png" alt="PIXEL"><p style="font-size:22px">Allez chercher PIXEL !</p></section>`;
    } else if (et === 1) {
      const res = p.equipes.map(eq => {
        const a = eq.accusation; const s = a && S.suspects.find(x => x.n === a.suspect); const m = a && S.methodes.find(x => x.id === a.methode);
        const okS = a && a.suspect === S.solution.suspect, okM = a && a.methode === S.solution.methode;
        return `<div class="ligne carte"><span class="couleur-pastille" style="background:${couleur(eq.couleur).hex}"></span><strong style="min-width:180px">${esc(eq.nom)}</strong>
          <span style="flex:1">${a ? `${okS ? "✓" : "✗"} ${esc(s.nom)} · ${okM ? "✓" : "✗"} ${esc(m.label)}` : "Pas d'accusation"}</span>
          <strong>${a ? "+" + ((okS ? PTS.coupable : 0) + (okM ? PTS.methode : 0)) : "+0"}</strong></div>`;
      }).join("");
      corps = `<div class="grille g2"><section class="panneau pile"><span class="etiquette">Le coupable</span><h1>${esc(sol.nom)}</h1><p><strong>${esc(sol.role)}</strong> · méthode : ${esc(meth.label)}</p><p style="font-size:19px">${esc(S.solution.explication)}</p></section>
        <section class="pile"><h2>Vos accusations</h2>${res}</section></div>`;
    } else if (et === 2) {
      const cl = p.equipes.map(eq => ({ eq, s: scoreEquipe(eq, true) })).sort((a, b) => b.s - a.s);
      corps = `<section class="pile"><h1>Classement</h1>${cl.map((x, k) => {
        const coups = Object.values(x.eq.coups).reduce((a, n) => a + n, 0);
        return `<div class="podium-ligne ${k === 0 ? "premier" : ""}"><span class="rang">${k + 1}</span><div><strong style="font-size:22px">${esc(x.eq.nom)}</strong><div style="font-size:15px;opacity:.85">${pl(x.eq.resolues.length, "énigme")} · ${pl(coups, "coup", "coups")} de pouce · ${pl(x.eq.erreurs, "erreur")}</div></div><span class="pts">${x.s} pts</span></div>`;
      }).join("")}</section>`;
    } else if (et === 3) {
      corps = `<section class="pile"><h1>Ce que tu viens de faire</h1><div class="grille g2">${actives().map(e => `<div class="carte"><div class="num">${e.id} · ${esc(e.domaine)}</div><h3>${esc(e.nom)}</h3><p>${esc(e.debrief.fait)}</p><p class="douce" style="margin:0">${esc(e.debrief.isen)}</p></div>`).join("")}</div></section>`;
    } else {
      let qr = "";
      if (R().lienFin && window.qrcode) {
        try { const q = window.qrcode(0, "M"); q.addData(R().lienFin); q.make(); qr = `<div class="qr">${q.createSvgTag({ cellSize: 8, margin: 2, scalable: true })}</div>`; } catch (e) { qr = ""; }
      }
      corps = `<section class="panneau pile centre" style="padding:48px;align-items:center"><span class="etiquette">Cellule d'enquête du Fablab ISEN</span><h1 style="max-width:900px">${esc(S.messageFinal)}</h1>${qr}${qr ? `<p class="douce">Scanne pour recevoir ton diplôme d'enquêteur et les prochaines dates.</p>` : ""}</section>`;
    }
    const nav = `<div class="ligne" style="justify-content:space-between">${et > 0 ? `<button class="btn contour" data-a="etape" data-d="-1">Précédent</button>` : "<span></span>"}
      ${et < 4 ? `<button class="btn grand" data-a="etape" data-d="1">${["La solution", "Le classement", "Le débrief", "Le mot de la fin"][et]}</button>` : `<button class="btn grand" data-a="terminer">Terminer la partie</button>`}</div>`;
    return barre(`<span class="phase-pill">Révélation</span>`) + `<main class="page pile">${corps}${nav}</main>`;
  }

  /* --- Fenêtres de l'enquête --- */
  function fenetreEquipe(i) {
    const p = P(), eq = p.equipes[i], c = couleur(eq.couleur);
    const entete = titre => `<div class="entete"><span class="pastille" style="background:${c.hex}"></span><h2>${esc(titre)}</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>`;
    const m = {
      i, saisie: "", etat: "", resultat: null, choix: null, confirme: false, onglet: "code",
      rendu() {
        if (this.onglet === "resultat") return entete(eq.nom) + this.vueResultat();
        if (this.onglet === "coups") return entete(eq.nom + " · coup de pouce") + this.vueCoups();
        if (this.onglet === "dossier") return entete(eq.nom + " · dossier d'enquête") + this.vueDossier();
        return entete(eq.nom) + `<p class="centre douce">Tape le code à 4 chiffres trouvé à une station, puis appuie sur Valider.</p>${saisieHTML(this.saisie, 4, this.etat)}${paveHTML("equipe")}
          <div class="ligne mt" style="justify-content:center"><button class="btn contour" data-a="onglet" data-o="coups">Coup de pouce</button><button class="btn contour" data-a="onglet" data-o="dossier">Dossier d'enquête (${eq.resolues.length})</button></div>`;
      },
      vueResultat() {
        const r = this.resultat;
        if (r.type === "autre") return `<div class="carte centre"><h3>${r.prop ? "Bon code… mais pas le vôtre" : "Énigme pas jouée aujourd'hui"}</h3><p>${r.prop ? `${esc(r.e.id)} · ${esc(r.e.nom)} est l'énigme de l'${esc(r.prop.nom)} : c'est à elle de saisir son code. Merci pour l'aide !` : "Allez plutôt aider une équipe qui bloque, sans lui donner la réponse."} Pas de pénalité.</p></div><div class="ligne mt" style="justify-content:center"><button class="btn" data-a="fermer">OK</button></div>`;
        if (r.type === "deja") return `<div class="carte centre"><h3>Énigme déjà résolue</h3><p>${esc(r.e.id)} · ${esc(r.e.nom)}. Pas de pénalité, va vers une autre station.</p></div><div class="ligne mt" style="justify-content:center"><button class="btn" data-a="fermer">OK</button></div>`;
        const bonus = r.indices.length > 1 ? `<p class="centre" style="margin:12px 0 0;font-weight:700">Toutes vos énigmes sont résolues : vous gagnez aussi le dernier indice !</p>` : "";
        const ind = r.indices.length ? bonus + r.indices.map(i => `<div class="carte indice mt"><div class="num">Indice n° ${i.n} · ${esc(i.titre)}</div><p style="font-size:21px;margin:6px 0 0">${esc(i.texte)}</p></div>`).join("") + `<p class="centre" style="margin:12px 0 0;font-weight:800;color:var(--bleu)">Le game master vous remet ${r.indices.length > 1 ? "les cartes indices n° " + r.indices.map(i => i.n).join(" et ") : "la carte indice n° " + r.indices[0].n}.</p>` : `<div class="carte mt"><p style="margin:0">Pas de nouvel indice avec cette énigme. Elle rapporte quand même ${PTS.enigme} points.</p></div>`;
        const fi = r.fiche ? `<div class="carte mt" style="border:2px solid var(--bleu)"><div class="num" style="color:var(--bleu)">Pour la finale</div><p style="font-size:19px;margin:6px 0 0">Vous avez gagné votre page du manuel : <strong>${esc(nomsFiches(r.fiche))}</strong>. Allez la chercher auprès de l'animateur et gardez-la secrète.</p></div>` : "";
        return `<div class="centre"><span class="etiquette">Énigme résolue · +${PTS.enigme} points</span><h2 style="margin-top:6px">${esc(r.e.id)} · ${esc(r.e.nom)}</h2></div>${ind}${fi}<div class="ligne mt" style="justify-content:center"><button class="btn grand" data-a="fermer">Compris</button></div>`;
      },
      vueCoups() {
        const liste = actives().filter(e => !eq.resolues.some(r => r.id === e.id));
        if (!this.choix) {
          return `<p>Sur quelle énigme êtes-vous bloqués ? Coûts : ${COUTS[0]}, puis ${COUTS[1]}, puis ${COUTS[2]} points pour la solution.</p>
            <div class="grille g2">${liste.map(e => `<button class="carte choix" data-a="choixCoup" data-id="${e.id}"><div class="num">${e.id} · ${esc(e.domaine)}</div><strong>${esc(e.nom)}</strong><div class="douce" style="font-size:15px">${eq.coups[e.id] || 0} / 3 utilisés</div></button>`).join("") || "<p>Toutes vos énigmes sont résolues.</p>"}</div>
            <div class="ligne mt"><button class="btn contour" data-a="onglet" data-o="code">Retour</button></div>`;
        }
        const e = enigme(this.choix), n = eq.coups[e.id] || 0;
        const v = versionDe(e, eq), textes = [...v.coups, "Solution : " + v.solution];
        const vus = textes.slice(0, n).map((t, k) => `<div class="carte indice" style="margin-bottom:12px"><div class="num">${k < 2 ? "Coup de pouce " + (k + 1) : "Solution"}</div><p style="font-size:20px;margin:4px 0 0">${esc(t)}</p></div>`).join("");
        const suivant = n < 3 ? `<button class="btn ${this.confirme ? "" : "bleu"}" data-a="voirCoup">${this.confirme ? "Confirmer : −" + COUTS[n] + " points" : (n < 2 ? "Voir le coup de pouce " + (n + 1) : "Voir la solution") + " (−" + COUTS[n] + " pts)"}</button>` : "";
        return `<h3>${esc(e.id)} · ${esc(e.nom)}</h3>${vus || `<p class="douce">Aucun coup de pouce utilisé sur cette énigme.</p>`}
          <div class="ligne mt">${suivant}<button class="btn contour" data-a="retourCoups">Autre énigme</button><button class="btn contour" data-a="onglet" data-o="code">Saisir un code</button></div>`;
      },
      vueDossier() {
        const connus = indicesConnus(eq), N = S.indices.length;
        const cartes = S.indices.map((ind, k) => connus.has(k + 1)
          ? `<div class="carte indice"><div class="num">Indice n° ${k + 1} · ${esc(ind.titre)}</div><p style="margin:4px 0 0;font-size:19px">${esc(ind.texte)}</p></div>`
          : `<div class="carte verrouille"><div class="num" style="color:var(--encre-douce)">Indice n° ${k + 1}</div><p style="margin:4px 0 0">${k + 1 === N ? "Résolvez toutes les énigmes pour le débloquer." : "Il se cache derrière une énigme que vous n'avez pas encore résolue."}</p></div>`).join("");
        return `<div class="pile">${cartes}</div><h3 class="mt">Les suspects</h3>${cartesSuspects()}<div class="ligne mt"><button class="btn contour" data-a="onglet" data-o="code">Retour</button></div>`;
      },
      touche(k) {
        if (this.etat) return;
        if (eq.verrouJusqua > now()) { fermer(); return; }
        if (k === "eff") this.saisie = this.saisie.slice(0, -1);
        else if (k === "ok") { if (this.saisie.length === 4) this.valider(); return; }
        else if (this.saisie.length < 4) this.saisie += k;
        rendreModal();
      },
      valider() {
        if (this.etat) return;
        const r = saisirCode(this.i, this.saisie);
        if (r.type === "faux") {
          this.etat = "erreur"; rendreModal(); rendre();
          setTimeout(() => { if (modal === this) fermer(); }, 1400);
          return;
        }
        this.etat = "ok"; rendreModal();
        setTimeout(() => { if (modal !== this) return; this.resultat = r; this.onglet = "resultat"; rendreModal(); rendre(); }, 450);
      }
    };
    return m;
  }

  function fenetreAccusation(i) {
    const eq = P().equipes[i], c = couleur(eq.couleur);
    return {
      large: true,
      suspect: eq.accusation ? eq.accusation.suspect : null,
      methode: eq.accusation ? eq.accusation.methode : null,
      rendu() {
        return `<div class="entete"><span class="pastille" style="background:${c.hex}"></span><h2>${esc(eq.nom)} · accusation secrète</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>
          <h3>Le coupable</h3><div class="grille" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">${S.suspects.map(s => `<button class="carte choix ${this.suspect === s.n ? "choisi" : ""}" data-a="choixSuspect" data-n="${s.n}"><div class="num">Suspect n° ${s.n}</div><strong>${esc(s.nom)}</strong><div class="douce" style="font-size:15px">${esc(s.role)}</div></button>`).join("")}</div>
          <h3 class="mt">La méthode</h3><div class="grille g2">${S.methodes.map(m => `<button class="carte choix ${this.methode === m.id ? "choisi" : ""}" data-a="choixMethode" data-id="${m.id}"><strong>${esc(m.label)}</strong></button>`).join("")}</div>
          <div class="ligne mt"><button class="btn grand" data-a="validerAccusation" ${this.suspect && this.methode ? "" : "disabled"}>Valider en secret</button></div>`;
      },
      valider() { eq.accusation = { suspect: this.suspect, methode: this.methode, t: now() }; save(); son("ok"); fermer(); rendre(); toast("Accusation enregistrée. Chut !"); }
    };
  }

  function sectionAjout() {
    const act = actives(), libres = S.enigmes.filter(e => !e.veille && !act.some(x => x.id === e.id)).sort((x, y) => (y.pret ? 1 : 0) - (x.pret ? 1 : 0));
    if (!libres.length) return "";
    const lignes = libres.map(e => {
      const conflit = act.find(x => codeDe(x) === codeDe(e));
      return `<div class="ligne"><span style="flex:1"><strong>${esc(e.id)} · ${esc(e.nom)}</strong> <span class="douce">${esc(e.domaine)} · ${e.minutes} min${e.pret ? "" : " · matériel à préparer"}</span>${conflit ? `<br><span class="douce">Même code que ${esc(conflit.id)} : changez-le dans les Réglages pour l'ajouter.</span>` : ""}</span>
        <button class="btn petit ${conflit ? "contour" : "bleu"}" data-a="ajouterEnigme" data-id="${e.id}" ${conflit ? "disabled" : ""}>Ajouter</button></div>`;
    }).join("");
    return `<h3 class="mt">Ajouter une énigme en cours de partie</h3><p class="douce" style="margin:0 0 8px">Pour les équipes qui avancent vite : posez son matériel sur une table libre. Elle n'entre pas dans la rotation, les équipes y vont quand elles ont fini leur station.</p><div class="pile">${lignes}</div>`;
  }

  function fenetreAnimateur() {
    return {
      rendu() {
        const p = P();
        const enq = p.phase === "enquete", br = p.phase === "brief";
        const enPause = !!p.enquete.pauseDebut;
        const fiches = p.equipes.map((eq, i) => eq.fiches.length ? `<div class="ligne"><span class="couleur-pastille" style="background:${couleur(eq.couleur).hex}"></span><span style="flex:1">${esc(eq.nom)} · ${esc(nomsFiches(eq.fiches))} · ${eq.resolues.length} énigme(s)</span>
          <button class="btn petit ${eq.ficheRemise ? "contour" : "bleu"}" data-a="ficheRemise" data-i="${i}">${eq.ficheRemise ? "Remise ✓" : "Marquer remise"}</button></div>` : "").join("");
        return `<div class="entete"><h2>Animateur</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>
          ${enq ? `<div class="ligne"><button class="btn" data-a="pauseEnquete">${enPause ? "Reprendre le chrono" : "Mettre en pause"}</button><button class="btn contour" data-a="bonus" data-d="5">+5 min</button><button class="btn contour" data-a="bonus" data-d="-5">−5 min</button></div>` : ""}
          ${!br ? `<h3 class="mt">Pages du manuel</h3><div class="pile">${fiches}</div>` : ""}
          ${enq ? sectionAjout() : ""}
          <h3 class="mt">Phase</h3><div class="ligne">
            ${enq && rotation() && !rotation().fini ? `<button class="btn" data-a="tourSuivant">Tour suivant maintenant</button>` : ""}
            ${enq ? `<button class="btn bleu" data-a="versAccusation">Fin de l'enquête → accusation</button>` : ""}
            ${p.phase === "accusation" ? `<button class="btn bleu" data-a="versFinale">Passer à la finale</button>` : ""}
            ${p.phase === "finale" ? `<button class="btn bleu" data-a="${enFinalePartie() ? "finaleVersRevelation" : "finaleOuvert"}">Aller à la révélation</button>` : ""}
            <button class="btn contour" data-a="aller" data-v="accueil">Accueil (la partie reste en mémoire)</button>
          </div>`;
      }
    };
  }

  function fenetreSuspects() {
    return { large: true, rendu() { return `<div class="entete"><h2>Les suspects</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>${cartesSuspects()}`; } };
  }

  /* ------------------------------------------------------------------ */
  /* Station circuit (E2, Makey Makey)                                   */
  /* ------------------------------------------------------------------ */
  /* Le Makey Makey se comporte comme un clavier : tant qu'un circuit est fermé entre une porte
     (touche Haut, Bas, Gauche ou Droite) et la bande MASSE (Earth), la touche reste enfoncée.
     Chaque case affiche son chiffre tant que son circuit est fermé. La touche Espace = zone interdite. */
  const stationFerme = {};          // touche -> true tant que le circuit est fermé
  let stationTest = {};             // cases allumées au doigt (mode test)
  let stationAlarmeT = null;
  /* Station E9 « La chaîne humaine » : 4 missions, chacune révèle un chiffre du code */
  const NOM_BORNE = k => (S.stationCircuit.find(p => p.touche === k) || {}).porte || k;
  const TOUCHES = () => S.stationCircuit.map(p => p.touche);
  let ST = null;                     // état de la station
  function nouvellesMissions() {
    const T = TOUCHES(), CH = S.stationCircuit.map(p => p.chiffre);
    let a1 = T[0], paire = [T[1], T[2]], a4 = T[3];
    if (expert()) {                  // Expert : bornes tirées au hasard à chaque partie
      const m = T.slice().sort(() => Math.random() - .5);
      a1 = m[0]; paire = [m[1], m[2]]; a4 = m[3];
    }
    return [
      { bornes: [a1], titre: `Fermez la borne ${NOM_BORNE(a1)}`, aide: "Un élève tient la poignée MASSE, un autre touche la borne. Donnez-vous la main.", chiffre: CH[0] },
      { bornes: paire, titre: `${NOM_BORNE(paire[0])} et ${NOM_BORNE(paire[1])} en même temps`, aide: "Deux branches qui partent de la même poignée : c'est un circuit en parallèle.", chiffre: CH[1] },
      { bornes: T.slice(), titre: "Les 4 bornes en même temps", aide: "Une seule chaîne humaine, et chacun touche une borne avec ce qu'il a de libre : coude, genou, joue…", chiffre: CH[2] },
      { bornes: [a4], titre: `${NOM_BORNE(a4)}, sans la toucher avec la peau`, aide: "Passez par un objet de la boîte : lesquels laissent passer le courant ?", chiffre: CH[3] }
    ];
  }
  function stationInit() { ST = { missions: nouvellesMissions(), k: 0, debutTenue: null, trop: false, expert: expert() }; }
  const tenueMs = () => (ST && ST.expert ? 4000 : 2000);
  const bornesFermees = () => TOUCHES().filter(t => stationFerme[t] || stationTest[t]);
  function etatMission() {
    if (!ST || ST.k >= ST.missions.length) return { ok: false, trop: false };
    const m = ST.missions[ST.k], f = bornesFermees();
    const toutes = m.bornes.every(b => f.includes(b)), enTrop = f.some(b => !m.bornes.includes(b));
    return { ok: toutes && !(ST.expert && enTrop), trop: ST.expert && toutes && enTrop };
  }
  function stationTick() {
    if (vue() !== "station" || !ST || ST.k >= ST.missions.length) return;
    const e = etatMission();
    if (e.ok) {
      if (!ST.debutTenue) ST.debutTenue = now();
      const p = Math.min(1, (now() - ST.debutTenue) / tenueMs());
      const barre = $("#stJauge"); if (barre) barre.style.width = (p * 100) + "%";
      if (p >= 1) { ST.k++; ST.debutTenue = null; son(ST.k >= ST.missions.length ? "fin" : "ok"); rendre(); }
    } else if (ST.debutTenue) { ST.debutTenue = null; const barre = $("#stJauge"); if (barre) barre.style.width = "0%"; }
    const t = $("#stTrop"); if (t) t.classList.toggle("cache", !e.trop);
  }
  setInterval(stationTick, 100);
  function vueStation() {
    if (!ST || ST.expert !== expert()) stationInit();
    const e9 = enigme("E9"), fini = ST.k >= ST.missions.length, m = ST.missions[ST.k];
    const f = bornesFermees();
    const bornes = S.stationCircuit.map(p => {
      const on = f.includes(p.touche), vise = !fini && m.bornes.includes(p.touche);
      return `<button class="porte-case ${on ? "on" : ""} ${vise ? "vise" : ""}" data-a="stationTest" data-touche="${p.touche}">
        <span class="porte-nom">${esc(p.porte)}</span><span class="porte-etat">${on ? "circuit fermé" : "ouvert"}</span></button>`;
    }).join("");
    const code = ST.missions.map((mi, i) => `<span class="st-chiffre ${i < ST.k ? "ok" : ""}">${i < ST.k ? esc(mi.chiffre) : "?"}</span>`).join("");
    const etapes = ST.missions.map((mi, i) => `<span class="st-etape ${i < ST.k ? "ok" : i === ST.k ? "cours" : ""}">${i + 1}</span>`).join("");
    const centre = fini
      ? `<div class="st-mission fini"><div class="etiquette" style="color:var(--encre)">Toutes les missions sont réussies</div><h2>Saisissez le code sur la tablette principale</h2></div>`
      : `<div class="st-mission"><div class="ligne" style="justify-content:center;gap:10px">${etapes}</div>
          <div class="etiquette" style="color:rgba(255,252,247,.7)">Mission ${ST.k + 1} sur ${ST.missions.length}</div>
          <h2>${esc(m.titre)}</h2><p>${esc(m.aide)}</p>
          <div class="st-jauge"><div id="stJauge"></div></div>
          <p class="douce" style="color:rgba(255,252,247,.65);margin:0">Tenez ${tenueMs() / 1000} secondes sans lâcher.${ST.expert ? " Aucune autre borne ne doit être fermée." : ""}</p>
          <div id="stTrop" class="alarme cache">Trop de bornes fermées : lâchez les autres !</div></div>`;
    return `<header class="topbar" style="border-color:rgba(255,252,247,.15)"><div class="brand"><span class="etiquette" style="color:rgba(255,252,247,.7)">Station E9${ST.expert ? " · Expert" : ""}</span><span class="titre" style="color:#fff">${esc(e9 ? e9.nom : "La chaîne humaine")}</span></div><div class="spacer"></div>
      <button class="btn contour petit" style="color:#fff;border-color:rgba(255,255,255,.6)" data-a="stationRecommencer">Recommencer</button>
      <button class="btn contour petit" style="color:#fff;border-color:rgba(255,255,255,.6)" data-a="quitterStation">Quitter</button><button class="icon-btn" style="color:#fff;border-color:rgba(255,255,255,.6)" data-a="pleinecran" aria-label="Plein écran">⤢</button></header>
      <main class="station st-chaine">${centre}
      <div class="portes-cases">${bornes}</div>
      <div class="st-code"><span class="etiquette" style="color:rgba(255,252,247,.7)">Code</span>${code}</div>
      <p style="opacity:.55;font-size:14px;max-width:900px;margin:0">Animateur : touche une borne pour la tester sans Makey Makey. Câblage : poignée MASSE sur Earth ; bornes HAUT, BAS, GAUCHE, DROITE sur Up, Down, Left, Right.</p></main>`;
  }
  function stationKey(key, enfonce) {
    if (!TOUCHES().includes(key)) return false;
    const avant = !!stationFerme[key];
    stationFerme[key] = enfonce;
    if (enfonce && !avant) son("tic");
    if (avant !== enfonce) rendre();
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Boîtier virtuel PIXEL-LOCK                                           */
  /* ------------------------------------------------------------------ */
  const FILS = { rouge: "#E30613", bleu: "#2f6fd6", vert: "#6AB87E", jaune: "#F5C400" };
  const BOUTONS = { bleu: "#2f6fd6", rouge: "#E30613", vert: "#6AB87E", blanc: "#F4F1EA" };
  const SIMON = ["rouge", "bleu", "vert", "jaune"];
  const MAP_VOYELLE = { rouge: "bleu", bleu: "jaune", vert: "vert", jaune: "rouge" };
  const MAP_SANS = { rouge: "jaune", bleu: "vert", vert: "rouge", jaune: "bleu" };
  // Expert : la correspondance change avec le nombre d'erreurs déjà commises (0, 1 ou 2)
  const MAPS_EXPERT = {
    voyelle: [MAP_VOYELLE, { rouge: "jaune", bleu: "vert", vert: "bleu", jaune: "rouge" }, { rouge: "vert", bleu: "rouge", vert: "jaune", jaune: "bleu" }],
    sans: [MAP_SANS, { rouge: "rouge", bleu: "jaune", vert: "bleu", jaune: "vert" }, { rouge: "bleu", bleu: "rouge", vert: "jaune", jaune: "vert" }]
  };
  const MAX_ERREURS_EXPERT = 3;
  // Module E (Expert) : loi d'Ohm
  const BANDES = { noir: "#1b1b1b", marron: "#6B3A1E", rouge: "#D3202A", orange: "#F08A1C", jaune: "#F4C20D", vert: "#2E9B47", bleu: "#1F5FC4", violet: "#7B3FA0", gris: "#8A8A8A", blanc: "#F7F7F7" };
  const ORDRE_BANDES = ["noir", "marron", "rouge", "orange", "jaune", "vert", "bleu", "violet", "gris", "blanc"];
  function tirerOhm() {
    const valeurs = [[1, 0, 2], [1, 5, 1], [2, 2, 1], [3, 3, 1], [4, 7, 1], [6, 8, 1], [1, 5, 2], [2, 2, 2], [3, 3, 2], [4, 7, 2], [6, 8, 2], [2, 7, 1], [3, 9, 1], [5, 6, 1], [8, 2, 1]];
    for (let essai = 0; essai < 200; essai++) {
      const [d1, d2, m] = valeurs[alea(valeurs.length)], U = [5, 9, 12][alea(3)];
      const R = (d1 * 10 + d2) * Math.pow(10, m), I = U / R * 1000, frac = I - Math.floor(I);
      if (I >= 2 && I <= 150 && Math.abs(frac - 0.5) > 0.1 && Math.abs(I - Math.round(I)) > 0.05) return { d1, d2, m, U, R, I: Math.round(I) };
    }
    return { d1: 4, d2: 7, m: 1, U: 9, R: 470, I: 19 };
  }
  const alea = n => Math.floor(Math.random() * n);
  const melange = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = alea(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function nouveauBoitier() {
    const L = "ABCDEFGHJKLMNPQRSTUVWXZ";
    const lettres = L[alea(L.length)] + L[alea(L.length)];
    const chiffres = String(alea(10)) + alea(10) + alea(10);
    return {
      lettres, chiffres,
      fils: melange(Object.keys(FILS)), debranche: null,
      bouton: alea(2) === 0 ? "blanc" : ["bleu", "rouge", "vert"][alea(3)],   // le blanc (le plus subtil) sort 1 fois sur 2
      sequence: Array.from({ length: expertBoitier() ? 5 : 3 }, () => SIMON[alea(4)]), prog: 0,
      expert: expertBoitier(), ohm: tirerOhm(), saisieOhm: "", strikes: 0,
      ok: { A: false, B: false, C: false, D: false, E: !expertBoitier() },
      code: "", erreurs: 0, chrono: { debut: null, pauseDebut: null, pauseCumul: 0 }, ouvertA: null
    };
  }
  let B = lire(LS_BOITIER) || nouveauBoitier();
  if (B.expert === undefined || B.expert !== expertBoitier()) B = nouveauBoitier();
  const saveB = () => { if (!window.__razEnCours) ecrire(LS_BOITIER, B); };
  const voyelle = () => /[AEIOU]/.test(B.lettres);
  function filAttendu() {
    const f = B.fils, dernier = Number(B.chiffres[2]);
    if (f[0] === "rouge") return 3;
    const ib = f.indexOf("bleu"), iv = f.indexOf("vert");
    if (Math.abs(ib - iv) === 1) return ib;
    if (dernier % 2 === 0) return 1;
    return f.indexOf("jaune");
  }
  function boutonAttendu() {
    if (B.bouton === "bleu") return "bref";
    if (B.bouton === "rouge") return "long";
    if (B.bouton === "vert") return "double";
    return voyelle() ? "long" : "bref";
  }
  const tableC = () => B.expert ? MAPS_EXPERT[voyelle() ? "voyelle" : "sans"][Math.min(2, B.strikes || 0)] : (voyelle() ? MAP_VOYELLE : MAP_SANS);
  const sequenceAttendue = () => B.sequence.map(c => tableC()[c]);
  const codeAttendu = () => String(S.solution.suspect) + B.chiffres.split("").reverse().join("");
  const resteBoitier = () => R().dureeFinale * 60000 - B.erreurs * PENALITE_FINALE_MS - ecoule(B.chrono);

  function erreurBoitier(msg) {
    B.erreurs++; son("err");
    if (!B.chrono.debut) B.chrono.debut = now();
    if (B.expert) {
      B.strikes = (B.strikes || 0) + 1;
      if (B.strikes >= MAX_ERREURS_EXPERT) {
        B.strikes = 0; B.ok = { A: false, B: false, C: false, D: false, E: false }; B.prog = 0; B.code = ""; B.saisieOhm = ""; B.debranche = null;
        saveB(); son("alarme"); toast("ALARME ! 3 erreurs : le système se réarme, tous les modules sont à refaire.");
        rendre(); return;
      }
    }
    saveB();
    toast(msg || "Erreur ! −30 secondes");
    document.querySelectorAll(".led").forEach(l => { l.classList.add("err"); setTimeout(() => l.classList.remove("err"), 600); });
    majEnteteBoitier();
  }
  function moduleOK(id) {
    B.ok[id] = true; saveB(); son("ok"); moduleOuvert = null;
    if (!B.chrono.debut) B.chrono.debut = now();
    if (B.ok.A && B.ok.B && B.ok.C && B.ok.D && B.ok.E) { B.ouvertA = now(); saveB(); son("fin"); }
    rendre();
  }
  const texteErreurs = () => B.expert ? `${B.strikes || 0} / ${MAX_ERREURS_EXPERT}` : String(B.erreurs);
  function majEnteteBoitier() { const e = $("#bErreurs"); if (e) e.textContent = texteErreurs(); }
  function resistanceSVG(o) {
    const bandes = [ORDRE_BANDES[o.d1], ORDRE_BANDES[o.d2], ORDRE_BANDES[o.m]];
    const xs = [70, 100, 130];
    return `<svg viewBox="0 0 300 80" style="width:100%;max-width:380px"><line x1="0" y1="40" x2="300" y2="40" stroke="#C9CCD1" stroke-width="5"/>
      <rect x="50" y="18" width="200" height="44" rx="22" fill="#E7D3A6"/>
      ${bandes.map((c, k) => `<rect x="${xs[k]}" y="18" width="16" height="44" fill="${BANDES[c]}"/>`).join("")}<rect x="210" y="18" width="16" height="44" fill="#C9A227"/></svg>`;
  }

  /* Qui guide (équipe qui a la page du manuel) et qui manipule (un membre d'une autre équipe), module par module */
  const MODULES_B = () => (B.expert ? ["A", "B", "C", "E", "D"] : ["A", "B", "C", "D"]);
  const NOMS_MOD = { A: "Les fils", B: "Le bouton", C: "La séquence", D: "Le code final", E: "Le courant" };
  function rolesBoitier() {
    const p = P();
    if (!p || !p.equipes || !p.equipes.length) return null;
    const eqs = p.equipes, n = eqs.length, charge = new Array(n).fill(0), roles = {};
    for (const m of MODULES_B()) {
      const g = eqs.findIndex(eq => (eq.fiches || []).includes(m));
      let cands = eqs.map((_, i) => i).filter(i => n === 1 || i !== g);
      cands.sort((a, b) => charge[a] - charge[b] || ((a - g + n) % n) - ((b - g + n) % n));
      const s = cands[0]; charge[s]++;
      roles[m] = { guide: g, solveur: s };
    }
    return roles;
  }
  function pastilleEq(i) { const eq = P().equipes[i], c = couleur(eq.couleur); return `<span class="eq-tag" style="background:${c.hex};color:${c.texte}">${esc(eq.nom)}</span>`; }
  function bandeauRoles(m) {
    const r = rolesBoitier();
    if (!r || !r[m]) return `<div class="roles"><div><span class="role-i">✋</span> Manipule : <b>une personne qui n'a pas vu la page ${m} du manuel</b></div><div><span class="role-i">📖</span> Guide : <b>l'équipe qui a la page ${m}</b>, sans regarder l'écran</div></div>`;
    const { guide, solveur } = r[m];
    return `<div class="roles"><div><span class="role-i">✋</span> Manipule : <b>un membre de</b> ${pastilleEq(solveur)}</div><div><span class="role-i">📖</span> Guide : ${guide >= 0 ? pastilleEq(guide) + ` <span class="douce-c">lit la page ${m} du manuel, sans regarder l'écran</span>` : `<b>l'équipe qui a la page ${m}</b>`}</div></div>`;
  }
  let moduleOuvert = null;
  const enFinalePartie = () => { const p = P(); return !!(p && p.phase === "finale" && B.partie === p.creeLe); };
  function finaleVersRevelation() {
    const p = P(); if (!p) return;
    p.finale = { debut: B.chrono.debut, pauseDebut: null, pauseCumul: B.chrono.pauseCumul || 0, penalites: B.erreurs, ouvertA: B.ouvertA || (B.chrono.debut ? now() : null) };
    p.phase = "revelation"; p.etape = 0; save(); son("fin"); fermer(); aller("jeu");
  }
  function vueBoitier() {
    if (B.ouvertA) {
      const t = fmt(B.ouvertA - B.chrono.debut - B.chrono.pauseCumul + B.erreurs * PENALITE_FINALE_MS);
      return `<main class="ouvert"><div class="panneau pile centre" style="background:var(--vert);color:var(--encre);max-width:900px;padding:56px">
        <span class="etiquette" style="color:var(--encre)">PIXEL-LOCK · système déverrouillé en ${t}</span><h1 style="color:var(--encre);font-size:56px">${esc(cachette())}</h1>
        <p style="font-size:20px">${pl(B.erreurs, "erreur")}. Bravo à toutes les équipes.</p>
        <div class="ligne" style="justify-content:center">${enFinalePartie() ? `<button class="btn grand" data-a="finaleVersRevelation">Passer à la révélation</button>` : `<button class="btn bleu" data-a="boitierNouveau">Nouvelle combinaison</button><button class="btn contour" data-a="aller" data-v="accueil">Accueil</button>`}</div></div></main>`;
    }
    const fils = B.fils.map((c, k) => `<button class="fil ${B.debranche === k ? "debranche" : ""}" data-a="fil" data-k="${k}" ${B.ok.A ? "disabled" : ""}><span>${k + 1}</span><span class="borne"></span><span class="cable" style="background:${FILS[c]}"></span><span class="borne"></span></button>`).join("");
    const simon = SIMON.map(c => `<button data-a="simon" data-c="${c}" data-simon="${c}" style="background:${FILS[c]};color:${FILS[c]}" ${B.ok.C ? "disabled" : ""}><span style="color:rgba(0,0,0,.55)">${c.toUpperCase()}</span></button>`).join("");
    const progC = sequenceAttendue().map((_, k) => `<span class="puce ${k < B.prog || B.ok.C ? "pleine" : ""}"></span>`).join("");
    const dFerme = !(B.ok.A && B.ok.B && B.ok.C && B.ok.E);
    const moduleE = B.expert ? `<section class="module ${B.ok.E ? "resolu" : ""}"><h3><span class="led ${B.ok.E ? "ok" : ""}"></span>Module E · Le courant</h3>
          ${resistanceSVG(B.ohm)}<p style="margin:0;font-size:20px">Tension : <strong>U = ${B.ohm.U} V</strong></p>
          <div class="ligne"><span style="font-size:18px">Intensité I =</span><span class="afficheur" style="font-size:34px;min-width:120px">${(B.ok.E ? String(B.ohm.I) : B.saisieOhm) || "___"}</span><span style="font-size:18px">mA</span></div>
          ${B.ok.E ? "" : paveHTML("ohm")}</section>` : "";
    return `<div class="boitier-entete"><div class="brand"><span class="etiquette" style="color:rgba(255,252,247,.7)">Système de sécurité</span><span class="titre" style="color:#fff">PIXEL-LOCK</span></div>
        <div><div class="etiquette" style="color:rgba(255,252,247,.7)">N° de série</div><div class="afficheur">${B.lettres} ${B.chiffres}</div></div>
        <div><div class="etiquette" style="color:rgba(255,252,247,.7)">Temps restant</div><div class="chrono" id="chrono" style="color:#fff;font-size:44px">--:--</div></div>
        <div><div class="etiquette" style="color:rgba(255,252,247,.7)">Erreurs</div><div class="chrono" id="bErreurs" style="color:#fff;font-size:44px">${texteErreurs()}</div></div>
        ${B.expert ? `<span class="phase-pill" style="background:var(--rouge);color:#fff">EXPERT</span>` : ""}
        <div class="spacer" style="flex:1"></div>
        ${!B.chrono.debut ? `<button class="btn" data-a="boitierDemarrer">Démarrer</button>` : ""}
        <button class="btn contour petit" style="color:#fff;border-color:rgba(255,255,255,.6)" data-a="boitierMenu">Animateur</button>
      </div>
      ${corpsBoitier(fils, simon, progC, dFerme, moduleE)}`;
  }

  function corpsBoitier(fils, simon, progC, dFerme, moduleE) {
    const contenu = {
      A: `<section class="module ${B.ok.A ? "resolu" : ""}"><h3><span class="led ${B.ok.A ? "ok" : ""}"></span>Module A · Les fils</h3><p style="margin:0;opacity:.75;font-size:15px">Touchez un fil pour le débrancher.</p><div class="fils">${fils}</div></section>`,
      B: `<section class="module ${B.ok.B ? "resolu" : ""}"><h3><span class="led ${B.ok.B ? "ok" : ""}"></span>Module B · Le bouton</h3>
          <button class="gros-bouton" id="grosBouton" style="background:${BOUTONS[B.bouton]}" ${B.ok.B ? "disabled" : ""}>APPUYER</button>
          <div class="jauge"><div id="jaugeB"></div></div></section>`,
      C: `<section class="module ${B.ok.C ? "resolu" : ""}"><h3><span class="led ${B.ok.C ? "ok" : ""}"></span>Module C · La séquence</h3>
          <div class="simon">${simon}</div><div class="ligne"><button class="btn contour petit" style="color:#fff;border-color:rgba(255,255,255,.6)" data-a="voirSequence" ${B.ok.C ? "disabled" : ""}>Voir la séquence</button><div class="puces" style="color:#fff">${progC}</div></div></section>`,
      E: moduleE,
      D: `<section class="module module-d ${B.ok.D ? "resolu" : ""}"><h3><span class="led ${B.ok.D ? "ok" : ""}"></span>Module D · Le code final</h3>
          <div class="afficheur" style="font-size:44px">${(B.code + "____").slice(0, 4).split("").join(" ")}</div>${paveHTML("boitier")}</section>`
    };
    if (moduleOuvert && !(moduleOuvert === "D" && dFerme) && !B.ok[moduleOuvert]) {
      return `<main class="boitier-page"><div class="bp-haut"><button class="btn contour" style="color:#fff;border-color:rgba(255,255,255,.6)" data-a="moduleFermer">← Tous les modules</button>${bandeauRoles(moduleOuvert)}</div>
        <div class="bp-module">${contenu[moduleOuvert]}</div></main>`;
    }
    const tuiles = MODULES_B().map(m => {
      const ferme = m === "D" && dFerme, ok = B.ok[m];
      return `<button class="tuile-module ${ok ? "resolu" : ""} ${ferme ? "ferme" : ""}" data-a="moduleOuvrir" data-m="${m}" ${ok || ferme ? "disabled" : ""}>
        <div class="tm-t"><span class="led ${ok ? "ok" : ""}"></span><strong>Module ${m}</strong><span>${NOMS_MOD[m]}</span></div>
        ${ok ? `<div class="tm-etat">Désamorcé ✓</div>` : (ferme ? `<div class="tm-etat">🔒 Se débloque quand ${MODULES_B().filter(x => x !== "D").join(", ")} sont désamorcés</div>` : "") + bandeauRoles(m)}
      </button>`;
    }).join("");
    return `<main class="boitier-tableau"><p class="bt-consigne">Choisissez un module. Un seul module s'affiche à la fois : seule la personne qui manipule regarde l'écran, l'équipe qui guide lit son manuel sans le voir.</p><div class="tuiles-modules">${tuiles}</div></main>`;
  }

  /* Bouton du module B : appui bref, long (3 s) ou double */
  const APPUI_LONG_MS = 1500;   // appui long : jauge pleine (verte) + bip, environ 2 secondes en ressenti
  let bAppui = 0, bAttente = null, bJauge = null, bDernierBref = 0;
  function bDown() {
    if (B.ok.B || B.ouvertA) return;
    bAppui = now();
    const j = $("#jaugeB");
    clearInterval(bJauge);
    let bipe = false;
    bJauge = setInterval(() => {
      const d = now() - bAppui;
      if (j) { j.style.width = Math.min(100, d / (APPUI_LONG_MS / 100)) + "%"; j.style.background = d >= APPUI_LONG_MS ? "var(--vert)" : "var(--creme)"; }
      if (d >= APPUI_LONG_MS && !bipe) { bipe = true; son("tic"); try { navigator.vibrate && navigator.vibrate(60); } catch (e) {} }
    }, 40);
  }
  function bUp() {
    if (!bAppui) return;
    const d = now() - bAppui; bAppui = 0; clearInterval(bJauge);
    const j = $("#jaugeB"); if (j) j.style.width = "0";
    let geste;
    if (d < 700) {
      if (bAttente && now() - bDernierBref < 900) { clearTimeout(bAttente); bAttente = null; geste = "double"; }
      else { bDernierBref = now(); bAttente = setTimeout(() => { bAttente = null; evaluerBouton("bref"); }, 900); return; }
    } else if (d >= APPUI_LONG_MS && d < 8000) geste = "long";
    else geste = "invalide";
    evaluerBouton(geste);
  }
  function evaluerBouton(geste) {
    if (geste === boutonAttendu()) moduleOK("B");
    else erreurBoitier(geste === "invalide" ? "Appui ni bref ni long : −30 secondes" : "Mauvais geste : −30 secondes");
  }

  let enFlash = false;
  async function voirSequence() {
    if (enFlash) return; enFlash = true;
    for (const c of B.sequence) {
      const el = document.querySelector(`[data-simon="${c}"]`);
      if (el) el.classList.add("flash"); son("tic");
      await new Promise(r => setTimeout(r, 650));
      if (el) el.classList.remove("flash");
      await new Promise(r => setTimeout(r, 250));
    }
    enFlash = false;
  }

  function fenetreBoitierAnimateur() {
    return {
      rendu() {
        const f = B.fils[filAttendu()];
        return `<div class="entete"><h2>Boîtier · animateur</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>
          <div class="carte pile"><div><strong>Module A :</strong> débrancher le fil n° ${filAttendu() + 1} (${f})</div>
          <div><strong>Module B :</strong> ${{ bref: "un appui bref", long: "maintenir jusqu'à la jauge pleine (2 s)", double: "deux appuis brefs" }[boutonAttendu()]} (bouton ${B.bouton})</div>
          <div><strong>Module C :</strong> ${sequenceAttendue().join(", ")} (séquence ${B.sequence.join(", ")}, ${voyelle() ? "avec" : "sans"} voyelle${B.expert ? `, ${B.strikes || 0} erreur(s) : la réponse change à chaque erreur` : ""})</div>
          ${B.expert ? `<div><strong>Module E :</strong> ${B.ohm.I} mA (R = ${B.ohm.R} Ω : ${ORDRE_BANDES[B.ohm.d1]}, ${ORDRE_BANDES[B.ohm.d2]}, ${ORDRE_BANDES[B.ohm.m]} ; U = ${B.ohm.U} V ; I = U / R)</div>` : ""}
          <div><strong>Module D :</strong> ${codeAttendu()}</div></div>
          <div class="champ mt"><label>Cachette de PIXEL affichée à l'ouverture (vide = texte par défaut)</label><input type="text" placeholder="${esc(S.cachette)}" value="${esc(R().cachette)}" data-set="txt" data-k="cachette"></div>
          <div class="ligne mt">${B.chrono.debut ? `<button class="btn" data-a="boitierPause">${B.chrono.pauseDebut ? "Reprendre le chrono" : "Mettre en pause"}</button>` : ""}${enFinalePartie() ? `<button class="btn bleu" data-a="finaleVersRevelation">Arrêter la finale et passer à la révélation</button>` : `<button class="btn bleu" data-a="boitierNouveau">Nouvelle combinaison</button><button class="btn contour" data-a="aller" data-v="accueil">Accueil</button>`}</div>
          <div class="ligne mt"><span class="douce" style="flex:1">Niveau du boîtier : <strong>${B.expert ? "Expert (5 modules, 3 erreurs max)" : "Découverte"}</strong></span><button class="btn contour petit" data-a="niveauBoitier">Passer en ${B.expert ? "Découverte" : "Expert"}</button></div>`;
      }
    };
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */
  const actions = {
    fermerAnnonce() { const el = $("#annonce"); if (el) el.classList.add("cache"); },
    oui() { const f = modal && modal.surOui; fermer(); if (f) f(); },
    voile(d, el, ev) { if (ev.target === el) fermer(); },
    fermer() { fermer(); },
    pleinecran() { pleinEcran(); },
    aller(d) { fermer(); aller(d.v); },
    reglages() { avecCode(() => aller("reglages")); },
    forumLancer() { forumLancer(); },
    forumSuivant() { forumSuivant(); },
    forumMenu() { avecCode(fenetreForum); },
    forumNiveau(d) { if (FO.phase === "jeu") return; FO.niveau = d.n; saveForum(); rendreModal(); rendre(); },
    forumDuree(d) { FO.duree = Number(d.m); saveForum(); rendreModal(); rendre(); },
    forumVariante(d) { FO.v = Number(d.i); saveForum(); rendreModal(); rendre(); },
    forumAbandon() { fermer(); forumFinir(false); },
    forumRazJour() { demander("Effacer les temps du jour ?", "Le classement du jour et le compteur de groupes repartent de zéro.", "Effacer", () => { FO.resultats = []; FO.groupe = 1; saveForum(); rendre(); }); },
    forumQuitter() { fermer(); aller("accueil"); },
    nouvelle() { avecCode(() => { if (P() && P().phase !== "revelation") demander("Une partie est en cours", "La lancer à nouveau effacera la partie en cours au moment du lancement.", "Continuer vers les réglages", () => aller("reglages")); else aller("reglages"); }); },
    lancerPartie() { if (!verifCodes()) return; nouvellePartie(); },
    razPartie() {
      demander("Effacer la partie et le boîtier ?", "La partie en cours (équipes, scores, indices) et l'état du boîtier virtuel sont effacés sur cette tablette. Les réglages (équipes, durées, codes, cachette) sont gardés.", "Continuer", () =>
        avecCode(() => { store.partie = null; save(); try { localStorage.removeItem("pixel-gm:boitier:" + S.id); } catch (e) {} recharger(); }, true));
    },
    razTout() {
      demander("Tout effacer sur cette tablette ?", "Partie, boîtier et réglages repartent de zéro, comme à la première installation : la cachette et les codes modifiés seront aussi effacés. Le code animateur redevient celui d'origine.", "Continuer", () =>
        avecCode(() => { try { Object.keys(localStorage).filter(k => k.startsWith("pixel-gm:")).forEach(k => localStorage.removeItem(k)); } catch (e) {} store.partie = null; recharger(true); }, true));
    },
    format(d) {
      const r = R(); if (r.format === d.v) return;
      r.format = d.v; r.dureeEnquete = d.v === "express" ? ({ expert: 20, inter: 15 }[r.niveau] || 10) : S.dureeEnquete;
      if (d.v === "express" && r.nbEquipes > actives().length) r.nbEquipes = actives().length;
      save(); rendre();
      toast(d.v === "express" ? `Format express : une énigme par équipe, ${r.dureeEnquete} minutes d'enquête.` : "Format complet : rotation de toutes les énigmes, 45 minutes.");
    },
    niveau(d) {
      const r = R(); if (r.niveau === d.v) return;
      r.niveau = d.v; r.codes = {}; r.dureeFinale = d.v === "expert" ? 6 : S.dureeFinale;
      if (r.format === "express") r.dureeEnquete = { expert: 20, inter: 15 }[d.v] || 10;
      if (r.format === "express" && P()) P().equipes.forEach(eq => { delete eq.niveau; });
      save(); B = nouveauBoitier(); saveB(); rendre();
      toast(d.v === "expert" ? "Niveau Expert : finale de 6 minutes, nouvelle combinaison du boîtier." : d.v === "inter" ? "Niveau Intermédiaire : supports Expert + fiche méthode sur chaque table." : d.v === "adaptatif" ? "Niveau par équipe : choisissez le niveau de départ de chaque équipe au briefing." : "Niveau Découverte : finale de 10 minutes.");
    },
    seuilRapide(d) { R().seuilRapide = Number(d.m); save(); rendre(); },
    niveauDefaut(d) { R().niveauDepart = d.v; save(); rendre(); },
    boitierNiv(d) { R().boitierExpert = d.v === "1"; save(); B = nouveauBoitier(); saveB(); rendre(); },
    niveauBoitier() { if (adaptatif() || inter()) { R().boitierExpert = !R().boitierExpert; save(); B = nouveauBoitier(); saveB(); fermer(); rendre(); return; } actions.niveau({ v: expert() ? "decouverte" : "expert" }); fermer(); },
    resetReglages() { demander("Revenir aux réglages d'origine ?", "Équipes, durées, énigmes cochées et codes reprennent leurs valeurs par défaut.", "Réinitialiser", () => { store.reglages = reglagesParDefaut(); save(); rendre(); }); },
    nbEquipes(d) { R().nbEquipes = Math.max(express() ? 1 : 2, Math.min(express() ? Math.min(6, actives().length) : 6, R().nbEquipes + Number(d.d))); save(); rendre(); },
    animateur() { avecCode(() => ouvrir(fenetreAnimateur())); },
    dossierGeneral() { ouvrir(fenetreSuspects()); },
    choixExpress(d) {
      const p = P(), i = Number(d.i);
      p.equipes.forEach((x, j) => { if (j !== i && x.enigme === d.id) x.enigme = null; });
      p.equipes[i].enigme = d.id; save(); rendre();
    },
    lancerEnquete() {
      if (express() && P().equipes.some(eq => !eq.enigme)) { toast("Chaque équipe doit d'abord choisir son énigme."); return; }
      avecCode(() => { const p = P(); p.phase = "enquete"; p.enquete.debut = now(); p.tourVu = 1; save(); son("fin"); rendre(); if (rotation()) annoncerTour(1); });
    },
    bonusTuile(d) { const e = enigme(d.id); if (e) ouvrir(fenetreChoixEquipe(e)); },
    equipe(d) {
      const eq = P().equipes[Number(d.i)];
      if (eq.verrouJusqua > now()) { son("err"); return; }
      ouvrir(fenetreEquipe(Number(d.i)));
    },
    pave(d) {
      if (d.cible === "boitier") return toucheBoitier(d.k);
      if (d.cible === "ohm") return toucheOhm(d.k);
      if (d.cible === "forum") return toucheForum(d.k);
      if (modal && modal.touche) modal.touche(d.k);
    },
    onglet(d) { modal.onglet = d.o; modal.choix = null; modal.confirme = false; rendreModal(); },
    choixCoup(d) { modal.choix = d.id; modal.confirme = false; rendreModal(); },
    retourCoups() { modal.choix = null; modal.confirme = false; rendreModal(); },
    voirCoup() {
      const eq = P().equipes[modal.i];
      if (!modal.confirme) { modal.confirme = true; rendreModal(); return; }
      eq.coups[modal.choix] = Math.min(3, (eq.coups[modal.choix] || 0) + 1); modal.confirme = false; save(); rendreModal(); rendre();
    },
    pauseEnquete() { const t = P().enquete; if (t.pauseDebut) reprendre(t); else pause(t); save(); rendreModal(); rendre(); },
    bonus(d) { P().enquete.bonusMs = (P().enquete.bonusMs || 0) + Number(d.d) * 60000; P().finSonnee = false; save(); toast((Number(d.d) > 0 ? "+" : "−") + Math.abs(d.d) + " minutes"); rendre(); },
    ficheRemise(d) { const eq = P().equipes[Number(d.i)]; eq.ficheRemise = !eq.ficheRemise; save(); rendreModal(); rendre(); },
    autoAccusGo() { $("#annonce") && $("#annonce").classList.add("cache"); actions.versAccusation(); },
    autoAccusStop() { avecCode(() => { const p = P(); if (p.autoAccus) p.autoAccus.annule = true; save(); $("#annonce") && $("#annonce").classList.add("cache"); toast("Accusation en attente : menu Animateur → Fin de l'enquête quand vous êtes prêts."); }); },
    versAccusation() { const p = P(); pause(p.enquete); p.phase = "accusation"; save(); fermer(); rendre(); },
    accuser(d) { ouvrir(fenetreAccusation(Number(d.i))); },
    choixSuspect(d) { modal.suspect = Number(d.n); rendreModal(); },
    choixMethode(d) { modal.methode = d.id; rendreModal(); },
    validerAccusation() { modal.valider(); },
    versFinale() {
      const p = P();
      const sans = p.equipes.filter(eq => !eq.accusation).length;
      const go = () => { p.phase = "finale"; save(); fermer(); B = nouveauBoitier(); B.partie = p.creeLe; saveB(); moduleOuvert = null; aller("boitier"); };
      if (sans) demander(pl(sans, "équipe") + " sans accusation", "Elles ne pourront plus accuser après. Passer quand même à la finale ?", "Passer à la finale", go);
      else go();
    },
    ajouterEnigme(d) {
      const e = enigme(d.id);
      if (!e) return;
      avecCode(() => demander(`Ajouter ${e.id} · ${e.nom} ?`, "Une annonce prévient les équipes. Son matériel doit être prêt sur une table libre. L'énigme reste dans la partie jusqu'à la fin.", "Ajouter l'énigme", () => {
        const p = P(); p.bonus = p.bonus || []; if (!p.bonus.includes(e.id)) p.bonus.push(e.id);
        p.toutResoluVu = false; p.autoAccus = null; save(); son("fin"); fermer(); rendre(); annoncerBonus(e);
      }));
    },
    niveauEquipe(d) {
      avecCode(() => {
        const eq = P().equipes[Number(d.i)], k = NIVEAUX.indexOf(niveauEq(eq));
        eq.niveau = NIVEAUX[(k + 1) % 3]; eq.evol = 0; save(); rendre(); toast(`${eq.nom} : niveau ${NOM_NIV[eq.niveau]} (${SUPPORT_NIV[eq.niveau]}).`);
      });
    },
    niveauExpress(d) {
      const p = P(); p.equipes[Number(d.i)].niveau = d.v;
      const MIN = { decouverte: 10, inter: 15, expert: 20 };                  // durée : celle du niveau le plus élevé
      R().dureeEnquete = Math.max(...p.equipes.map(eq => MIN[niveauEq(eq)])); save(); rendre();
    },
    niveauDepart(d) { const eq = P().equipes[Number(d.i)]; eq.niveau = d.v; save(); rendre(); },
    tourSuivant() {
      const rot = rotation();
      if (!rot || rot.fini) return;
      if (P().tousFinisA || rot.reste <= 0) { $("#annonce") && $("#annonce").classList.add("cache"); avancerTour(); return; }
      avecCode(() => demander("Passer au tour suivant ?", `Le tour ${rot.tour} s'arrête maintenant (il restait ${fmt(rot.reste)}) et chaque équipe change de table. Les tours suivants gardent leur durée.`, "Tourner maintenant", avancerTour));
    },
    finaleDemarrer() { P().finale.debut = now(); save(); son("fin"); rendre(); },
    finalePause() { const f = P().finale; if (f.pauseDebut) reprendre(f); else pause(f); save(); rendre(); },
    finaleErreur() { P().finale.penalites++; save(); son("err"); rendre(); },
    finaleOuvert() {
      const p = P();
      if (p.finale.debut && !p.finale.ouvertA) { reprendre(p.finale); p.finale.ouvertA = now(); }
      p.phase = "revelation"; p.etape = 0; save(); son("fin"); fermer(); rendre();
    },
    etape(d) { const p = P(); p.etape = Math.max(0, Math.min(4, (p.etape || 0) + Number(d.d))); save(); rendre(); },
    terminer() { avecCode(() => { store.partie = null; save(); aller("accueil"); }); },
    stationTest(d) { stationTest[d.touche] = !stationTest[d.touche]; if (stationTest[d.touche]) son("tic"); rendre(); },
    stationRecommencer() { avecCode(() => { stationInit(); stationTest = {}; rendre(); }); },
    quitterStation() { avecCode(() => aller("accueil")); },
    fil(d) {
      if (B.ok.A) return;
      const k = Number(d.k);
      if (k === filAttendu()) { B.debranche = k; moduleOK("A"); }
      else { B.debranche = k; rendre(); setTimeout(() => { B.debranche = null; rendre(); }, 700); erreurBoitier("Mauvais fil : −30 secondes"); }
    },
    simon(d) {
      if (B.ok.C || enFlash) return;
      const att = sequenceAttendue();
      if (d.c === att[B.prog]) { B.prog++; son("tic"); if (B.prog >= att.length) moduleOK("C"); else { saveB(); rendre(); } }
      else { B.prog = 0; saveB(); erreurBoitier("Mauvaise couleur : la séquence repart de zéro, −30 secondes"); rendre(); }
    },
    voirSequence() { voirSequence(); },
    moduleOuvrir(d) { moduleOuvert = d.m; rendre(); },
    moduleFermer() { moduleOuvert = null; rendre(); },
    finaleVersRevelation() { finaleVersRevelation(); },
    boitierDemarrer() { B.chrono.debut = now(); saveB(); son("fin"); rendre(); },
    boitierMenu() { avecCode(() => ouvrir(fenetreBoitierAnimateur())); },
    boitierPause() { if (B.chrono.pauseDebut) reprendre(B.chrono); else pause(B.chrono); saveB(); fermer(); rendre(); },
    boitierNouveau() { B = nouveauBoitier(); saveB(); fermer(); rendre(); toast("Nouvelle combinaison tirée"); }
  };

  function toucheBoitier(k) {
    if (!(B.ok.A && B.ok.B && B.ok.C && B.ok.E) || B.ok.D) return;
    if (k === "eff") B.code = B.code.slice(0, -1);
    else if (k === "ok") {
      if (B.code === codeAttendu()) { moduleOK("D"); return; }
      B.code = ""; saveB(); erreurBoitier("Code refusé : −30 secondes"); rendre(); return;
    } else if (B.code.length < 4) { B.code += k; son("tic"); }
    saveB(); rendre();
  }

  function toucheOhm(k) {
    if (B.ok.E || B.ouvertA) return;
    if (!B.chrono.debut) B.chrono.debut = now();
    if (k === "eff") B.saisieOhm = B.saisieOhm.slice(0, -1);
    else if (k === "ok") {
      if (Number(B.saisieOhm) === B.ohm.I) { B.saisieOhm = ""; moduleOK("E"); return; }
      B.saisieOhm = ""; saveB(); erreurBoitier("Mauvaise intensité : −30 secondes"); rendre(); return;
    } else if (B.saisieOhm.length < 3) { B.saisieOhm += k; son("tic"); }
    saveB(); rendre();
  }

  function verifCodes() {
    const codes = actives().map(codeDe);
    if (codes.some(c => !/^\d{4}$/.test(c))) { toast("Chaque code doit avoir exactement 4 chiffres."); return false; }
    if (new Set(codes).size !== codes.length) { toast("Deux énigmes ont le même code : corrige-les."); return false; }
    if (actives().length < 1) { toast("Coche au moins une énigme."); return false; }
    return true;
  }

  document.addEventListener("click", ev => {
    const el = ev.target.closest("[data-a]");
    if (!el) return;
    const fn = actions[el.dataset.a];
    if (fn) fn(el.dataset, el, ev);
  });
  document.addEventListener("change", ev => {
    const el = ev.target; const t = el.dataset.set; if (!t) return;
    const r = R();
    if (t === "equipe") r.equipes[Number(el.dataset.i)].nom = el.value.trim() || ("Équipe " + couleur(r.equipes[Number(el.dataset.i)].couleur).nom);
    else if (t === "num") { const v = parseInt(el.value, 10); if (!isNaN(v)) r[el.dataset.k] = Math.max(Number(el.min || 0), Math.min(Number(el.max || 999), v)); }
    else if (t === "txt") r[el.dataset.k] = el.value.trim();
    else if (t === "code") { const v = el.value.replace(/\D/g, "").slice(0, 4); const e = enigme(el.dataset.id); if (v === codeBase(e)) delete r.codes[e.id]; else r.codes[e.id] = v; }
    else if (t === "active") { const id = el.dataset.id; r.actives = el.checked ? S.enigmes.filter(e => r.actives.includes(e.id) || e.id === id).map(e => e.id) : r.actives.filter(x => x !== id); }
    save();
    if (t === "active" || t === "num") rendre();
  });
  document.addEventListener("keyup", ev => { if (vue() === "station" && stationKey(ev.key, false)) ev.preventDefault(); });
  window.addEventListener("blur", () => { Object.keys(stationFerme).forEach(k => { stationFerme[k] = false; }); });
  document.addEventListener("pointerdown", ev => { if (ev.target.closest("#grosBouton")) { ev.preventDefault(); bDown(); } });
  document.addEventListener("pointerup", () => bUp());
  document.addEventListener("pointercancel", () => bUp());
  document.addEventListener("keydown", ev => {
    if (vue() === "station") { if (ev.repeat) { ev.preventDefault(); return; } if (stationKey(ev.key, true)) ev.preventDefault(); return; }
    if (vue() === "forum" && !modal) { if (/^[0-9]$/.test(ev.key)) toucheForum(ev.key); else if (ev.key === "Backspace") toucheForum("eff"); else if (ev.key === "Enter") toucheForum("ok"); return; }
    if (ev.target.matches && ev.target.matches("input")) return;
    if (modal && modal.touche && /^[0-9]$/.test(ev.key)) { modal.touche(ev.key); ev.preventDefault(); }
    else if (modal && modal.touche && ev.key === "Backspace") modal.touche("eff");
    else if (modal && modal.touche && ev.key === "Enter") { modal.touche("ok"); ev.preventDefault(); }
    else if (modal && ev.key === "Escape") fermer();
  });


  /* ------------------------------------------------------------------ */
  /* Mode Forum : sessions éclair de 8 minutes, groupes à la chaîne      */
  /* ------------------------------------------------------------------ */
  const LS_FORUM = "pixel-gm:forum:" + S.id;
  const MOTS = { UN: 1, DEUX: 2, TROIS: 3, QUATRE: 4, CINQ: 5, SIX: 6, SEPT: 7, HUIT: 8, NEUF: 9 };
  const FO = Object.assign({ v: 0, phase: "pret", debut: 0, fin: 0, saisie: "", essais: 0, dernier: null, groupe: 1, niveau: "decouverte", duree: (S.forum || {}).duree || 8, jour: "", resultats: [] }, lire(LS_FORUM) || {});
  function saveForum() { if (!window.__razEnCours) ecrire(LS_FORUM, FO); }
  const auj = () => new Date().toISOString().slice(0, 10);
  if (FO.jour !== auj()) { FO.jour = auj(); FO.resultats = []; FO.groupe = 1; }
  const varianteF = () => S.forum.variantes[FO.v % S.forum.variantes.length];
  const lettreF = i => (FO.niveau === "defi" ? "IJKLMNOP" : "ABCDEFGH")[i % 8];
  const codeForum = v => "" + v.r + MOTS[v.mot] + v.bin;
  const resteForum = () => FO.duree * 60000 - (now() - FO.debut);
  function forumLancer() { Object.assign(FO, { phase: "jeu", debut: now(), fin: 0, saisie: "", essais: 0, dernier: null }); saveForum(); son("tic"); garderEcranAllume(); rendre(); }
  function forumFinir(gagne) {
    FO.phase = gagne ? "gagne" : "perdu"; FO.fin = now();
    FO.resultats.push({ groupe: FO.groupe, niveau: FO.niveau, v: lettreF(FO.v), ms: gagne ? FO.fin - FO.debut : null, essais: FO.essais });
    saveForum(); son(gagne ? "fin" : "alarme"); rendre();
  }
  function forumSuivant() { FO.v = (FO.v + 1) % S.forum.variantes.length; FO.groupe++; Object.assign(FO, { phase: "pret", saisie: "", essais: 0, dernier: null }); saveForum(); rendre(); }
  function toucheForum(k) {
    if (FO.phase !== "jeu") return;
    if (k === "eff") FO.saisie = FO.saisie.slice(0, -1);
    else if (k === "ok") { if (FO.saisie.length === 3) return validerForum(); }
    else if (FO.saisie.length < 3) FO.saisie += k;
    saveForum(); majSaisieForum();
    if (FO.saisie.length === 3) setTimeout(() => { if (FO.saisie.length === 3 && FO.phase === "jeu") validerForum(); }, 250);
  }
  function validerForum() {
    const bon = codeForum(varianteF());
    FO.essais++;
    if (FO.saisie === bon) { FO.dernier = { code: FO.saisie, ok: [true, true, true] }; return forumFinir(true); }
    FO.dernier = { code: FO.saisie, ok: [...FO.saisie].map((c, i) => c === bon[i]) };
    FO.saisie = ""; saveForum(); son("err"); rendre();
  }
  function majSaisieForum() { const z = $("#foSaisie"); if (z) z.innerHTML = saisieForumHTML(); }
  function saisieForumHTML() {
    const ms = S.forum.missions;
    return `<div class="fo-cases">${ms.map((m, i) => `<div class="fo-case ${i === FO.saisie.length ? "active" : ""}" style="--c:${m.couleur}"><span class="n">${m.n}</span><b>${esc(FO.saisie[i] || "")}</b></div>`).join("")}</div>`;
  }
  function classementForum() {
    const ok = FO.resultats.filter(r => r.ms != null && (r.niveau || "defi") === FO.niveau).sort((a, b) => a.ms - b.ms);
    return ok;
  }
  const NIV_F = { decouverte: { nom: "Découverte", detail: "Dès la seconde" }, defi: { nom: "Défi", detail: "Terminale scientifique" } };
  const choixNiveauForum = () => `<div class="fo-niveaux">${Object.entries(NIV_F).map(([k, n]) => `<button class="fo-niv ${FO.niveau === k ? "actif" : ""}" data-a="forumNiveau" data-n="${k}"><strong>${n.nom}</strong><span>${n.detail}</span></button>`).join("")}</div>`;
  function tempsLisible(ms) { const s = Math.round(ms / 1000); return Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0"); }
  function qrForum() {
    if (!R().lienFin || !window.qrcode) return "";
    try { const q = window.qrcode(0, "M"); q.addData(R().lienFin); q.make(); return `<div class="qr fo-qr">${q.createSvgTag({ cellSize: 8, margin: 2, scalable: true })}</div>`; } catch (e) { return ""; }
  }
  function vueForum() {
    const v = varianteF(), ms = S.forum.missions, nbV = S.forum.variantes.length;
    const suivante = lettreF(FO.v + 1);
    const tete = `<header class="topbar"><div class="brand"><span class="etiquette">ISEN Méditerranée · Fablab · Mode Forum</span><span class="titre">Libérez PIXEL</span></div><div class="spacer"></div>
      ${FO.phase === "jeu" ? `<div class="chrono" id="chrono">${fmt(Math.max(0, resteForum()))}</div>` : `<span class="phase-pill">${esc(NIV_F[FO.niveau].nom)} · Groupe ${FO.groupe}</span>`}
      <button class="icon-btn" data-a="forumMenu" aria-label="Menu animateur" title="Menu animateur">⚙</button>
      <button class="icon-btn" data-a="pleinecran" aria-label="Plein écran" title="Plein écran">⤢</button></header>`;
    const missions = `<div class="fo-missions">${ms.map(m => `<div class="fo-mission" style="--c:${m.couleur}"><span class="n">${m.n}</span><div><strong>${esc(m.nom)}</strong><span>${esc(m.domaine)}</span></div></div>`).join("")}</div>`;
    if (FO.phase === "pret") {
      const top = classementForum()[0];
      return tete + `<main class="page fo"><div class="fo-pret">
        <img class="mascotte-ouvert" src="img/pixel.png" alt="PIXEL">
        <h1>${esc(S.forum.pitch)}</h1>${missions}${choixNiveauForum()}
        <div class="fo-prep"><span class="etiquette">Animateur</span> Sur les tables : les <b>3 cartes ${esc(NIV_F[FO.niveau].nom)} ${esc(lettreF(FO.v))}</b>${FO.resultats.length ? ` · groupes du jour : ${FO.resultats.length}` : ""}${top ? ` · record : ${tempsLisible(top.ms)}` : ""}</div>
        <button class="btn fo-go" data-a="forumLancer">C'est parti : ${FO.duree} minutes</button></div></main>`;
    }
    if (FO.phase === "jeu") {
      const d = FO.dernier;
      const retour = d ? `<div class="fo-retour">Code ${esc(d.code)} refusé. ${d.ok.some(x => x) ? "Chiffres justes : " + d.ok.map((x, i) => x ? `<b style="color:${ms[i].couleur}">${ms[i].n}</b>` : "").filter(Boolean).join(", ") + "." : "Aucun chiffre juste."}</div>` : `<div class="fo-retour neutre">Chaque mission donne un chiffre. Entrez-les dans l'ordre 1, 2, 3.</div>`;
      return tete + `<main class="page fo"><div class="fo-jeu">
        <section class="fo-gauche"><img class="mascotte-ouvert" src="img/pixel.png" alt="PIXEL" style="width:170px">${missions}${retour}</section>
        <section class="fo-droite"><div id="foSaisie">${saisieForumHTML()}</div>${paveHTML("forum")}</section>
        </div><div class="fo-prochain">Niveau ${esc(NIV_F[FO.niveau].nom)} · préparer ensuite : cartes ${esc(suivante)}</div></main>`;
    }
    const cl = classementForum(), moi = FO.resultats[FO.resultats.length - 1];
    const rang = moi && moi.ms != null ? cl.findIndex(r => r === cl.find(x => x.groupe === moi.groupe && x.ms === moi.ms)) + 1 : 0;
    const podium = cl.slice(0, 5).map((r, i) => `<li class="${r.groupe === moi.groupe ? "moi" : ""}"><span>${i + 1}</span>Groupe ${r.groupe}<b>${tempsLisible(r.ms)}</b></li>`).join("");
    const gagne = FO.phase === "gagne";
    return tete + `<main class="page fo"><div class="fo-fin ${gagne ? "" : "perdu"}">
      <section><img class="mascotte-ouvert" src="img/pixel.png" alt="PIXEL">
        <h1>${gagne ? "PIXEL est libéré !" : "PIXEL s'est échappé…"}</h1>
        <p class="fo-temps">${gagne ? `En ${tempsLisible(moi.ms)}${rang ? ` · ${rang}<sup>${rang === 1 ? "er" : "e"}</sup> sur ${cl.length} aujourd'hui` : ""}` : `Le code était <b>${codeForum(v)}</b>.`}</p>
        <p>${esc(gagne ? "Électronique, cybersécurité, informatique : en quelques minutes, vous avez fait le travail d'une équipe d'ingénieurs du numérique." : "Pas grave : électronique, cybersécurité et informatique, c'est exactement ce qu'on apprend à l'ISEN.")}</p></section>
      <section>${cl.length ? `<h2>Meilleurs temps du jour · ${esc(NIV_F[FO.niveau].nom)}</h2><ol class="fo-podium">${podium}</ol>` : ""}${qrForum()}
        <button class="btn bleu fo-go" data-a="forumSuivant">Groupe suivant (cartes ${esc(NIV_F[FO.niveau].nom)} ${esc(suivante)})</button></section></div></main>`;
  }
  function fenetreForum() {
    ouvrir({ large: true, rendu: () => {
      const vs = S.forum.variantes;
      return `<div class="entete"><h2>Mode Forum · animateur</h2><button class="icon-btn" data-a="fermer" aria-label="Fermer">✕</button></div>
        <p>Groupe ${FO.groupe} · cartes <b>${esc(lettreF(FO.v))}</b> · code <b>${codeForum(varianteF())}</b></p>
        <div class="champ"><label>Niveau (change aussi le classement affiché)</label>${choixNiveauForum()}</div>
        <div class="champ"><label>Durée d'une session</label><div class="ligne">${[6, 8, 10].map(m => `<button class="btn ${FO.duree === m ? "" : "contour"}" data-a="forumDuree" data-m="${m}">${m} min</button>`).join("")}</div></div>
        <div class="champ"><label>Cartes du prochain groupe</label><div class="ligne">${vs.map((x, i) => `<button class="btn ${i === FO.v ? "" : "contour"}" data-a="forumVariante" data-i="${i}" style="min-width:56px">${lettreF(i)}</button>`).join("")}</div></div>
        <table class="fo-codes"><tr>${vs.map((x, i) => `<th>${lettreF(i)}</th>`).join("")}</tr><tr>${vs.map(x => `<td>${codeForum(x)}</td>`).join("")}</tr></table>
        <div class="ligne mt">${FO.phase === "jeu" ? `<button class="btn contour" data-a="forumAbandon">Arrêter ce groupe</button>` : ""}
          <button class="btn contour" data-a="forumRazJour">Effacer les temps du jour</button>
          <button class="btn bleu" data-a="forumQuitter">Quitter le mode Forum</button></div>`;
    } });
  }

  /* ------------------------------------------------------------------ */
  /* Horloge                                                             */
  /* ------------------------------------------------------------------ */
  function tic() {
    const v = vue(), el = $("#chrono");
    if (v === "jeu" && P()) {
      const p = P();
      if (el && p.phase === "enquete") {
        const r = resteEnquete();
        el.textContent = fmt(Math.max(0, r));
        el.classList.toggle("alerte", r > 0 && r < 5 * 60000);
        el.classList.toggle("fini", r <= 0);
        alerteTemps("enq", r, R().dureeEnquete * 60000);
        if (r <= 0 && !p.finSonnee) { p.finSonnee = true; save(); son("alarme"); toast("Temps écoulé ! L'animateur passe à l'accusation."); }
        if (express() && r > 0 && !p.toutResoluVu && tousExpressFinis()) {
          p.toutResoluVu = true; save(); son("fin"); toast("Toutes les énigmes sont résolues : tous les indices sont débloqués. Mettez-les en commun, puis passez à l'accusation (menu Animateur).");
        }
        const toutResolu = p.equipes.length && p.equipes.every(eq => actives().every(e => eq.resolues.some(x => x.id === e.id)));
        if (toutResolu && r > 0 && !p.autoAccus && !p.enquete.pauseDebut) { p.autoAccus = { a: now() }; save(); son("fin"); annoncerAutoAccus(); }
        if (p.autoAccus && !p.autoAccus.annule) {
          const reste = DELAI_ACCUS_MS - (now() - p.autoAccus.a), c = $("#autoAccusN");
          if (c) c.textContent = Math.max(0, Math.ceil(reste / 1000));
          if (reste <= 0) { $("#annonce") && $("#annonce").classList.add("cache"); actions.versAccusation(); return; }
        }
        const rot = rotation(), zr = $("#rot");
        if (rot && !(p.autoAccus && !p.autoAccus.annule)) {
          const fin = !rot.fini && r > 0 && !p.enquete.pauseDebut && tousFinis(rot);
          if (fin && !p.tousFinisA) { p.tousFinisA = now(); save(); son("ok"); toast("Toutes les équipes ont fini leur table : faites tourner quand vous voulez."); }
          if (!fin && p.tousFinisA) { p.tousFinisA = null; save(); }
          if (!rot.fini && r > 0) {
            alerteTemps("t" + rot.tour, rot.reste, rot.dur);
            if (rot.reste <= 0 && !p.attenteTour) { p.attenteTour = true; save(); son("alarme"); flash(true); annoncerFinTour(rot.tour); }
          }
          if (zr) {
            const attente = !rot.fini && (rot.reste <= 0 || fin);
            zr.textContent = rot.fini ? "Temps libre" : attente ? `Tour ${rot.tour}/${rot.nb} · faire tourner ▶` : `Tour ${rot.tour}/${rot.nb} · ${fmt(rot.reste)}`;
            zr.classList.toggle("tous-finis", attente);
          }
          if (rot.fini && r > 0 && !p.toutResoluVu && p.equipes.every(eq => eq.resolues.length >= actives().length)) {
            p.toutResoluVu = true; save(); son("ok"); toast("Toutes les équipes ont résolu toutes les énigmes : vous pouvez passer à l'accusation (menu Animateur).");
          }
          const vu = p.tourVu || 1;
          if (rot.tour > vu && r > 0) {
            p.tourVu = rot.tour; save(); son("alarme");
            if (!rot.fini) annoncerTour(rot.tour); else toast("Fin des tours : finissez vos énigmes en cours.");
            rendre();
          }
        }
      }
      if (el && p.phase === "finale") {
        const r = p.finale.debut ? resteFinale() : R().dureeFinale * 60000;
        el.textContent = fmt(r);
        el.classList.toggle("fini", r <= 0);
      }
      if (p.phase === "enquete") {
        let relance = false;
        p.equipes.forEach((eq, i) => {
          const z = document.querySelector(`[data-reste="${i}"]`);
          if (z) { const r = eq.verrouJusqua - now(); if (r <= 0) relance = true; else z.textContent = fmt(r); }
        });
        if (relance) rendre();
      }
    } else if (v === "forum" && FO.phase === "jeu") {
      const r = resteForum();
      if (el) { el.textContent = fmt(Math.max(0, r)); el.classList.toggle("alerte", r < 60000); }
      if (r <= 0) forumFinir(false);
    } else if (v === "boitier" && el && !B.ouvertA) {
      const r = B.chrono.debut ? resteBoitier() : R().dureeFinale * 60000;
      el.textContent = r < 0 ? "Prolong." : fmt(r);
    }
  }
  setInterval(tic, 250);

  /* ------------------------------------------------------------------ */
  /* Démarrage                                                           */
  /* ------------------------------------------------------------------ */
  rendre();
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    const avaitControleur = !!navigator.serviceWorker.controller;
    let recharge = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!avaitControleur || recharge) return;
      recharge = true; location.reload();   // nouvelle version installée : on recharge une fois
    });
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").then(reg => {
      reg.update();
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update(); });
    }).catch(() => {}));
  }
  window.__pixel = { store, actions, FO, codeForum, varianteF, get B() { return B; }, filAttendu, boutonAttendu, sequenceAttendue, codeAttendu }; // pour les tests
})();
