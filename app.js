/* My IPTV — client IPTV pour VIDAA. ES5 (navigateurs TV). Aucune dépendance.
   Playlists Xtream/M3U, favoris, lecteur + menu contextuel. Stockage localStorage.
   Les flux et la playlist passent par le proxy du Mac (/api/m3u, /api/stream)
   pour contourner CORS et le contenu mixte http/https. */
(function () {
  'use strict';

  var VERSION = '1.8.2';

  var KEY = {
    LEFT: [37], UP: [38], RIGHT: [39], DOWN: [40],
    OK: [13], SPACE: [32],
    BACK: [8, 27, 461, 10009, 166],
    PLAYPAUSE: [415, 19, 10252, 179],
    STOP: [413, 178],
    FF: [417, 228], RW: [412, 227],
    RED: [403], GREEN: [404], YELLOW: [405], BLUE: [406],
    ZERO: [48, 96],
    CHUP: [427, 33], CHDOWN: [428, 34],
    // Touches Hisense VIDAA (codes probables, à confirmer avec le testeur de touches des Réglages)
    MENU: [18, 93, 462], GUIDE: [458], FAV: [171, 10233], INFO: [457]
  };
  var KEY_LABEL = { 37: '◀', 38: '▲', 39: '▶', 40: '▼', 13: 'OK', 8: 'Retour', 27: 'Retour', 461: 'Retour', 10009: 'Retour', 166: 'Retour',
    415: '⏯', 19: '⏯', 10252: '⏯', 179: '⏯', 427: 'CH ∧', 33: 'CH ∧', 428: 'CH ∨', 34: 'CH ∨',
    18: '≡ Menu', 93: '≡ Menu', 462: '≡ Menu', 458: 'GUIDE', 171: '♡+', 10233: '♡+', 457: 'Info',
    403: 'Rouge', 404: 'Verte', 405: 'Jaune', 406: 'Bleue' };
  var KEY_NAMES = {
    ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13,
    Backspace: 8, Escape: 27, GoBack: 461, BrowserBack: 166, MediaPlayPause: 179,
    ChannelUp: 427, ChannelDown: 428, PageUp: 33, PageDown: 34,
    ContextMenu: 93, Guide: 458, BrowserFavorites: 171, Info: 457
  };
  function is(code, list) { return list.indexOf(code) !== -1; }

  // ---------- DOM ----------
  function $(id) { return document.getElementById(id); }
  function hasClass(el, c) { return el && (' ' + el.className + ' ').indexOf(' ' + c + ' ') !== -1; }
  function addClass(el, c) { if (el && !hasClass(el, c)) { el.className = (el.className + ' ' + c).replace(/^\s+/, ''); } }
  function removeClass(el, c) { if (el) { el.className = (' ' + el.className + ' ').replace(' ' + c + ' ', ' ').replace(/^\s+|\s+$/g, ''); } }
  function setTransform(el, v) { if (el) { el.style.webkitTransform = v; el.style.transform = v; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function show(el) { if (el) { el.hidden = false; } }
  function hide(el) { if (el) { el.hidden = true; } }
  // N'affiche qu'UNE seule section d'écran et masque toutes les autres.
  // Évite qu'une page reste affichée sous une autre (rendu illisible).
  function showOnly(id) {
    var ids = ['home', 'search', 'browse', 'setup'];
    for (var i = 0; i < ids.length; i++) { if (ids[i] === id) { show($(ids[i])); } else { hide($(ids[i])); } }
  }

  // ---------- Stockage ----------
  var SK = { sources: 'myiptv.sources', favorites: 'myiptv.favorites', lastGroup: 'myiptv.lastGroup', quality: 'myiptv.quality', conn: 'myiptv.conn', welcome: 'myiptv.welcome', history: 'myiptv.history', archive: 'myiptv.archive', replayFmt: 'myiptv.replayFmt', replayStat: 'myiptv.replayStat', ytQ: 'myiptv.ytQ' };
  var DEFAULT_WELCOME = 'Diagne Family IPTV';
  // Certains webviews TV (VIDAA sideload) ne conservent pas le localStorage entre
  // deux ouvertures. On double donc chaque écriture avec un cookie longue durée,
  // et on relit depuis le cookie si le localStorage est vide au démarrage.
  function setCookie(k, s) {
    try { document.cookie = 'ck_' + encodeURIComponent(k) + '=' + encodeURIComponent(s) + ';path=/;max-age=31536000'; } catch (e) {}
  }
  function getCookie(k) {
    try {
      var name = 'ck_' + encodeURIComponent(k);
      var parts = document.cookie ? document.cookie.split('; ') : [];
      for (var i = 0; i < parts.length; i++) {
        var eq = parts[i].indexOf('=');
        if (eq > -1 && parts[i].slice(0, eq) === name) { return decodeURIComponent(parts[i].slice(eq + 1)); }
      }
    } catch (e) {}
    return null;
  }
  function load(k, def) {
    var v = null;
    try { v = localStorage.getItem(k); } catch (e) {}
    if (v == null) { v = getCookie(k); }
    if (v == null) { return def; }
    try { return JSON.parse(v); } catch (e) { return def; }
  }
  function save(k, v) {
    var s;
    try { s = JSON.stringify(v); } catch (e) { return; }
    try { localStorage.setItem(k, s); } catch (e) {}
    if (s.length < 3800) { setCookie(k, s); }  // limite d'un cookie ~4 Ko
  }

  // ---------- État ----------
  var state = {
    screen: 'browse',     // home | browse | setup
    layer: 'none',        // none | player | ctx | modal
    tab: 'live',          // home | live | movies | series | fav | settings
    account: null,        // infos abonnement Xtream (user_info)
    group: 'Tous',
    setupMode: 'xtream',
    editing: false,
    grid: [], r: 0, c: 0, lastCol: {},
    channels: [],         // toutes les chaînes chargées
    groups: [],           // noms de groupes
    view: [],             // chaînes affichées (filtrées) = base préc/suiv
    playIndex: -1
  };
  var sources = load(SK.sources, []);
  var favorites = load(SK.favorites, []);   // tableau d'objets chaîne (id = url)

  function favIndex(url) {
    for (var i = 0; i < favorites.length; i++) { if (favorites[i].url === url) { return i; } }
    return -1;
  }
  function isFav(url) { return favIndex(url) !== -1; }

  // ---------- Parsing playlist ----------
  // Regex précompilées (la playlist peut contenir des dizaines de milliers de
  // lignes : recompiler une regex par champ et par ligne serait trop lent).
  var RE_LOGO = /tvg-logo="([^"]*)"/i, RE_GROUP = /group-title="([^"]*)"/i, RE_ID = /tvg-id="([^"]*)"/i;
  function m1(re, line) { var m = re.exec(line); return m ? m[1] : ''; }
  function parseM3U(text) {
    var out = [], lines = text.split(/\r?\n/), cur = null, n = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.indexOf('#EXTINF') === 0) {
        var comma = line.indexOf(',');
        var name = comma >= 0 ? line.slice(comma + 1).trim() : 'Chaîne';
        cur = {
          name: name || 'Chaîne',
          logo: m1(RE_LOGO, line),
          group: m1(RE_GROUP, line) || 'Divers',
          id: m1(RE_ID, line),
          epg: m1(RE_ID, line)          // identifiant de guide (tvg-id), vide si aucun
        };
      } else if (line && line.charAt(0) !== '#') {
        var url = line.trim();
        if (!url) { continue; }
        if (!cur) { cur = { name: 'Chaîne', logo: '', group: 'Divers', id: '' }; }
        cur.url = url;
        if (!cur.id) { cur.id = url; }
        cur.num = ++n;
        var low = url.toLowerCase();
        cur.ptype = (low.indexOf('/series/') !== -1) ? 'series'
                  : ((low.indexOf('/movie/') !== -1 || low.indexOf('/movies/') !== -1) ? 'movies' : 'live');
        out.push(cur);
        cur = null;
      }
    }
    return out;
  }

  function sourceToUrl(src) {
    if (src.type === 'm3u') { return src.url; }
    // Xtream : construit l'URL get.php m3u_plus
    var host = src.host.replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(host)) { host = 'http://' + host; }
    return host + '/get.php?username=' + encodeURIComponent(src.user) +
      '&password=' + encodeURIComponent(src.pass) + '&type=m3u_plus&output=ts';
  }
  // La playlist passe par un petit worker Cloudflare (https + CORS) car la webview
  // refuse de télécharger des DONNÉES http depuis une page https. Les FLUX vidéo,
  // eux, sont lus en direct (la vidéo http est autorisée sur une page https).
  var WORKER = 'https://myiptv-proxy.mayoro.workers.dev';
  function proxyM3U(url) { return WORKER + '/?u=' + encodeURIComponent(url); }
  function proxyStream(url) { return url; }
  // Les logos des chaînes sont souvent en http : sur une page https, une image http
  // est bloquée (contenu mixte). On les fait passer par le proxy https pour les afficher.
  function logoSrc(u) { return /^http:\/\//i.test(u) ? WORKER + '/?u=' + encodeURIComponent(u) : u; }

  // ---------- Journal de diagnostic ----------
  // Garde un tampon en mémoire (window.MyIPTV.logs) ET, si l'app est servie depuis
  // le Mac, envoie chaque ligne à /log. Les URLs sont anonymisées (identifiants retirés)
  // pour ne jamais faire fuiter d'identifiants dans un journal.
  var DBG = [];
  function redact(u) {
    if (!u) { return u; }
    try {
      return String(u)
        .replace(/(username=)[^&]*/ig, '$1***')
        .replace(/(password=)[^&]*/ig, '$1***')
        .replace(/(:\/\/[^/]+\/(?:timeshift|live|movie|series)\/)[^/]+\/[^/]+\//i, '$1***/***/') // Xtream .../timeshift|live/user/pass/...
        .replace(/(:\/\/[^/]+\/)(?!timeshift\/|live\/|movie\/|series\/|\*)[^/]+\/[^/]+\/(\d+)/, '$1***/***/$2'); // Xtream .../user/pass/id
    } catch (e) { return '?'; }
  }
  function dbg(tag, data) {
    var line = { t: Date.now(), tag: tag };
    if (data) { for (var k in data) { if (data.hasOwnProperty(k)) { line[k] = data[k]; } } }
    DBG.push(line); if (DBG.length > 400) { DBG.shift(); }
    // N'envoie à /log que si l'app est servie en local (Mac) : en prod github.io, rien.
    if (/github\.io$/i.test(location.hostname)) { return; }
    try {
      var x = new XMLHttpRequest();
      x.open('POST', 'log', true);           // relatif : seul le Mac hôte le reçoit
      x.setRequestHeader('Content-Type', 'text/plain');
      x.send(JSON.stringify(line));
    } catch (e) {}
  }

  function xhrText(url, cb) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.onreadystatechange = function () {
      if (x.readyState === 4) {
        if (x.status >= 200 && x.status < 300) { cb(null, x.responseText); }
        else { cb(new Error('HTTP ' + x.status + (x.responseText ? ' — ' + x.responseText.slice(0, 120) : '')), null); }
      }
    };
    x.onerror = function () { cb(new Error('réseau'), null); };
    try { x.send(); } catch (e) { cb(e, null); }
  }

  // ---------- Chargement des chaînes ----------
  function fetchPlaylist(src, cb) {
    xhrText(proxyM3U(sourceToUrl(src)), cb);
  }

  function loadAllChannels(done) {
    if (!sources.length) { state.channels = []; rebuildGroups(); if (done) { done(); } return; }
    showLoading('Chargement de la playlist…');
    var all = [], pending = sources.length, hadError = null;
    for (var i = 0; i < sources.length; i++) {
      (function (src) {
        fetchPlaylist(src, function (err, text) {
          if (err) { hadError = err; }
          else {
            var chans = parseM3U(text);
            for (var j = 0; j < chans.length; j++) { chans[j].src = src.name || 'Playlist'; all.push(chans[j]); }
          }
          if (--pending === 0) {
            state.channels = all;
            rebuildGroups();
            hideLoading();
            loadArchiveList();             // pour le groupe « ⏪ Replay » (en cache 24 h)
            if (hadError && !all.length) { toast('Erreur playlist : ' + hadError.message); }
            else if (hadError) { toast('Une playlist n’a pas pu être chargée'); }
            if (done) { done(); }
          }
        });
      })(sources[i]);
    }
  }

  function rebuildGroups() {
    var by = { live: {}, movies: {}, series: {} };
    for (var i = 0; i < state.channels.length; i++) {
      var c = state.channels[i], t = c.ptype || 'live', g = c.group || 'Divers';
      if (!by[t]) { by[t] = {}; }
      by[t][g] = (by[t][g] || 0) + 1;
    }
    state.groupsByType = {};
    state.typeCount = {};
    for (var tt in by) {
      if (!by.hasOwnProperty(tt)) { continue; }
      var arr = [], total = 0;
      for (var gg in by[tt]) { if (by[tt].hasOwnProperty(gg)) { arr.push(gg); total += by[tt][gg]; } }
      arr.sort();
      state.groupsByType[tt] = arr;
      state.typeCount[tt] = total;
    }
    state.groups = state.groupsByType[typeOfTab(state.tab)] || [];
  }

  // ---------- Filtrage affiché ----------
  var VIEW_CAP = 400;
  // Groupe virtuel des chaînes avec replay (liste fournie par le fournisseur, rafraîchie 1×/jour).
  var REPLAY_GROUP = '⏪ Replay';
  function isReplayChan(c) { var sid = streamIdOf(c.url); return !!(sid && isArchive(sid) && !replayBad(sid)); }
  function replayCount() {
    if (!state.archive || !state.archive.ids) { return 0; }
    var n = 0;
    for (var i = 0; i < state.channels.length; i++) { var c = state.channels[i]; if ((c.ptype || 'live') === 'live' && isReplayChan(c)) { n++; } }
    return n;
  }
  function computeView() {
    var list, i;
    if (state.tab === 'fav') {
      list = favorites.slice();
    } else {
      var t = typeOfTab(state.tab);
      list = [];
      for (i = 0; i < state.channels.length; i++) {
        var c = state.channels[i];
        if ((c.ptype || 'live') !== t) { continue; }
        if (state.group === REPLAY_GROUP) { if (isReplayChan(c)) { list.push(c); } }
        else if (state.group === 'Tous' || c.group === state.group) { list.push(c); }
      }
    }
    state.viewFull = list;
    state.view = list.length > VIEW_CAP ? list.slice(0, VIEW_CAP) : list;
    return state.view;
  }

  // ---------- Rendu : menu ----------
  var TABS = ['home', 'search', 'live', 'movies', 'series', 'fav', 'kids', 'settings'];
  function typeOfTab(tab) { return (tab === 'movies' || tab === 'series') ? tab : 'live'; }
  function isTypeTab(tab) { return tab === 'live' || tab === 'movies' || tab === 'series'; }
  function renderMenu() {
    var items = [
      { tab: 'home', label: 'Accueil' },
      { tab: 'search', label: 'Rechercher' },
      { tab: 'live', label: 'Live TV' },
      { tab: 'movies', label: 'Films' },
      { tab: 'series', label: 'Séries' },
      { tab: 'fav', label: 'Favoris' },
      { tab: 'kids', label: 'Enfants' },
      { tab: 'settings', label: 'Réglages' }
    ];
    var html = '';
    for (var i = 0; i < items.length; i++) {
      html += '<div class="menu-item focusable' + (items[i].tab === state.tab ? ' active' : '') +
        '" data-tab="' + items[i].tab + '">' + esc(items[i].label) + '</div>';
    }
    $('menu').innerHTML = html;
  }

  // ---------- Recherche ----------
  var KB_LAYOUT = [
    ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    ['H', 'I', 'J', 'K', 'L', 'M', 'N'],
    ['O', 'P', 'Q', 'R', 'S', 'T', 'U'],
    ['V', 'W', 'X', 'Y', 'Z', '0', '1'],
    ['2', '3', '4', '5', '6', '7', '8', '9'],
    [{ k: 'space', l: 'Espace' }, { k: 'back', l: '⌫ Effacer' }, { k: 'clear', l: 'Vider' }]
  ];
  function sNorm(s) { return (s || '').toUpperCase(); }
  function renderKb() {
    var html = '';
    for (var r = 0; r < KB_LAYOUT.length; r++) {
      html += '<div class="kb-row">';
      for (var c = 0; c < KB_LAYOUT[r].length; c++) {
        var key = KB_LAYOUT[r][c];
        if (typeof key === 'string') { html += '<div class="kb-key focusable" data-k="' + key + '">' + key + '</div>'; }
        else { html += '<div class="kb-key kb-wide focusable" data-k="' + key.k + '">' + esc(key.l) + '</div>'; }
      }
      html += '</div>';
    }
    $('search-kb').innerHTML = html;
  }
  function searchType(k) {
    if (state.query === undefined) { state.query = ''; }
    if (k === 'space') { state.query += ' '; }
    else if (k === 'back') { state.query = state.query.slice(0, -1); }
    else if (k === 'clear') { state.query = ''; }
    else { state.query += k; }
    $('search-query').textContent = state.query;
    var r = state.r, c = state.c;        // garde le focus sur la touche
    renderSearchResults();
    buildSearchGrid();
    focus(r, c);
  }
  function renderSearchResults() {
    var q = (state.query || '').replace(/^\s+|\s+$/g, '');
    var box = $('search-results'), title = $('search-results-title');
    if (!q) { state.view = []; box.innerHTML = ''; title.textContent = 'Tape des lettres pour chercher…'; return; }
    var qq = sNorm(q), res = [];
    for (var i = 0; i < state.channels.length && res.length < 48; i++) {
      if (sNorm(state.channels[i].name).indexOf(qq) !== -1) { res.push(state.channels[i]); }
    }
    state.view = res;
    title.textContent = res.length ? (res.length >= 48 ? '48+ résultats' : res.length + ' résultat' + (res.length > 1 ? 's' : '')) : 'Aucun résultat';
    var html = '';
    for (var j = 0; j < res.length; j++) {
      var ch = res[j], fav = isFav(ch.url);
      var initial = (ch.name || '?').replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase() || '#';
      html += '<div class="chan focusable' + (fav ? ' is-fav' : '') + '" data-i="' + j + '">' +
        '<div class="chan-logo">' + (ch.logo ? '<img src="' + esc(logoSrc(ch.logo)) + '" loading="lazy" onerror="this.style.display=\'none\'">' : esc(initial)) + '</div>' +
        '<div class="chan-main"><div class="chan-name">' + esc(ch.name) + '</div>' +
        '<div class="chan-group">' + esc(ch.group || '') + '</div></div>' +
        '<div class="chan-fav">&#9829;</div></div>';
    }
    box.innerHTML = html;
  }
  function searchResultEls() { return [].slice.call($('search-results').getElementsByClassName('chan')); }
  function buildSearchGrid() {
    var grid = [[].slice.call($('menu').getElementsByClassName('menu-item'))];
    var kbRows = $('search-kb').getElementsByClassName('kb-row');
    for (var i = 0; i < kbRows.length; i++) { grid.push([].slice.call(kbRows[i].getElementsByClassName('kb-key'))); }
    state.chanRowStart = grid.length;
    var rows = groupChannelRows(searchResultEls());
    for (var r = 0; r < rows.length; r++) { grid.push(rows[r]); }
    state.grid = grid;
  }
  function renderSearch() {
    state.screen = 'search'; state.tab = 'search';
    if (state.query === undefined) { state.query = ''; }
    clearAllFocus();
    showOnly('search');
    $('search-query').textContent = state.query;
    renderMenu(); renderKb(); renderSearchResults(); buildSearchGrid();
    focus(1, 0);
  }
  function activateSearch() {
    var el = currentEl(); if (!el) { return; }
    if (state.r === 0) { selectTab(el.getAttribute('data-tab')); return; }
    if (hasClass(el, 'kb-key')) { searchType(el.getAttribute('data-k')); return; }
    if (hasClass(el, 'chan')) { var i = +el.getAttribute('data-i'); state.playIndex = i; openChannel(i); }
  }
  function scrollSearch(el) {
    if (!el) { return; }
    var box = $('search'), er = el.getBoundingClientRect(), br = box.getBoundingClientRect();
    var margin = br.height * 0.18;
    if (er.bottom > br.bottom - margin) { box.scrollTop += (er.bottom - (br.bottom - margin)); }
    else if (er.top < br.top + margin) { box.scrollTop -= ((br.top + margin) - er.top); }
  }

  // ---------- Accueil ----------
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  function welcomeName() {
    var w = load(SK.welcome, '');
    w = w ? String(w).replace(/^\s+|\s+$/g, '') : '';
    return w || DEFAULT_WELCOME;
  }
  function homeDateStr() {
    var d = new Date();
    return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()] + ' ' + d.getFullYear();
  }

  // ---------- Historique : dernières chaînes regardées ----------
  // Stockage COMPACT (doit tenir dans le cookie de secours ~4 Ko) : pour chaque chaîne,
  // une empreinte de son URL (k), son nom (n) et l'heure (t, en minutes). Aucune URL
  // ni identifiant n'est stocké ; la chaîne complète est retrouvée dans la playlist.
  var HIST_MAX = 20, histTimer = null;
  var histList = load(SK.history, []);
  if (!(histList instanceof Array)) { histList = []; }
  function urlHash(s) {
    var h = 5381; s = String(s || '');
    for (var i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
    return (h >>> 0).toString(36);
  }
  function recordHistory(ch) {
    if (!ch || !ch.url) { return; }
    var k = urlHash(ch.url), list = [];
    for (var i = 0; i < histList.length; i++) { if (histList[i].k !== k) { list.push(histList[i]); } }
    list.unshift({ k: k, n: ch.name || '', t: Math.round(Date.now() / 60000) });
    histList = list.slice(0, HIST_MAX);
    save(SK.history, histList);
  }
  // Retrouve les chaînes de l'historique dans la playlist chargée (filtre d'abord par nom = rapide).
  function resolveHistory() {
    if (!histList.length) { return []; }
    var byName = {}, i, found = {};
    for (i = 0; i < histList.length; i++) { byName[histList[i].n] = true; }
    var pools = [state.channels, favorites];
    for (var p = 0; p < pools.length; p++) {
      for (i = 0; i < pools[p].length; i++) {
        var c = pools[p][i];
        if (!byName[c.name]) { continue; }
        var k = urlHash(c.url);
        if (!found[k]) { found[k] = c; }
      }
    }
    var out = [];
    for (i = 0; i < histList.length; i++) { var ch = found[histList[i].k]; if (ch) { out.push({ ch: ch, t: histList[i].t }); } }
    return out;
  }
  function fmtAgo(t) {
    var d = Math.round(Date.now() / 60000) - t;
    if (d < 1) { return 'à l’instant'; }
    if (d < 60) { return 'il y a ' + d + ' min'; }
    if (d < 1440) { return 'il y a ' + Math.floor(d / 60) + ' h'; }
    return 'il y a ' + Math.floor(d / 1440) + ' j';
  }
  function chanCardInner(ch) {
    var initial = (ch.name || '?').replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase() || '#';
    return '<div class="chan-logo">' + (ch.logo ? '<img src="' + esc(logoSrc(ch.logo)) + '" loading="lazy" onerror="this.style.display=\'none\'">' : esc(initial)) + '</div>';
  }
  function playFromList(list, idx) { if (!list || !list[idx]) { return; } state.view = list; openChannel(idx); }

  // ▲ en lecture (ou bleue / 0 si présentes) : en lecture = chaîne précédente ; ailleurs = reprendre la dernière regardée.
  function goPrevious() {
    var inPlayer = hasClass($('player'), 'open');
    var target = inPlayer ? state.prevCh : state.nowCh;
    var hist = resolveHistory(), chs = [], i;
    for (i = 0; i < hist.length; i++) { chs.push(hist[i].ch); }
    if (!target) {
      for (i = 0; i < chs.length; i++) { if (!inPlayer || !state.nowCh || chs[i].url !== state.nowCh.url) { target = chs[i]; break; } }
    }
    if (!target) { toast('Aucune chaîne précédente'); return; }
    if (state.layer === 'recents') { closeRecents(true); }
    if (state.layer === 'ctx') { closeCtx(true); }
    // Si la chaîne est dans la liste en cours, on y reste : ◀▶ / P± continuent de zapper dans cette liste.
    var view = state.view || [];
    for (i = 0; i < view.length; i++) {
      if (view[i] && view[i].url === target.url) { openChannel(i); toast((inPlayer ? 'Chaîne précédente : ' : 'Reprise : ') + target.name); return; }
    }
    var idx = -1;
    for (i = 0; i < chs.length; i++) { if (chs[i].url === target.url) { idx = i; break; } }
    if (idx === -1) { chs.unshift(target); idx = 0; }
    if (state.layer === 'recents') { closeRecents(true); }
    if (state.layer === 'ctx') { closeCtx(true); }
    playFromList(chs, idx);
    toast((inPlayer ? 'Chaîne précédente : ' : 'Reprise : ') + target.name);
  }

  // Panneau « Dernières chaînes regardées » (touche verte, ou ▼ pendant la lecture).
  function openRecents() {
    var hist = resolveHistory();
    state.recents = hist;
    state.recentsReturn = state.layer;          // 'player' ou 'none'
    state.recentsI = 0;
    var row = $('recents-row'), html = '';
    var cur = state.nowCh && hasClass($('player'), 'open') ? state.nowCh.url : null;
    for (var i = 0; i < hist.length; i++) {
      var ch = hist[i].ch, isCur = cur && ch.url === cur;
      html += '<div class="rec-card focusable' + (isCur ? ' is-current' : '') + '" data-r="' + i + '">' + chanCardInner(ch) +
        '<div class="rec-name">' + esc(ch.name) + '</div>' +
        '<div class="rec-when">' + (isCur ? 'En cours' : esc(fmtAgo(hist[i].t))) + '</div></div>';
    }
    row.innerHTML = html;
    if (hist.length) { hide($('recents-empty')); } else { show($('recents-empty')); }
    var d = new Date();
    $('recents-clock').textContent = (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
    show($('recents'));
    state.layer = 'recents';
    if (state.recentsReturn === 'player') { addClass($('player-ui'), 'hidden'); }
    // En lecture, se placer sur la chaîne d'avant (la 1re est souvent celle en cours).
    if (cur && hist.length > 1 && hist[0].ch.url === cur) { state.recentsI = 1; }
    focusRecents(state.recentsI);
  }
  function focusRecents(i) {
    var cards = $('recents-row').getElementsByClassName('rec-card');
    if (!cards.length) { return; }
    for (var j = 0; j < cards.length; j++) { removeClass(cards[j], 'focused'); }
    state.recentsI = Math.max(0, Math.min(cards.length - 1, i));
    addClass(cards[state.recentsI], 'focused');
    // défilement horizontal : garder la carte visible
    var row = $('recents-row'), card = cards[state.recentsI];
    var off = Math.max(0, card.offsetLeft - row.parentNode.clientWidth / 2 + card.offsetWidth / 2);
    setTransform(row, 'translateX(' + (-off) + 'px)');
  }
  function closeRecents(silent) {
    hide($('recents'));
    var back = state.recentsReturn || 'none';
    state.layer = back === 'player' && hasClass($('player'), 'open') ? 'player' : 'none';
    if (!silent && state.layer === 'player') { showPlayerUi(); }
  }
  function activateRecents() {
    var hist = state.recents || [];
    if (!hist[state.recentsI]) { return; }
    var chs = [];
    for (var i = 0; i < hist.length; i++) { chs.push(hist[i].ch); }
    closeRecents(true);
    playFromList(chs, state.recentsI);
  }

  // ---------- Capacités du fournisseur : programmes (EPG) et replay ----------
  // Interroge l'API Xtream depuis la TV et n'affiche QUE des compteurs / titres : jamais d'identifiants.
  function b64txt(v) { try { return decodeURIComponent(escape(atob(v || ''))); } catch (e) { return v || ''; } }
  function streamIdOf(url) { var m = /\/(\d+)(?:\.[a-z0-9]+)?(?:\?.*)?$/i.exec(url || ''); return m ? m[1] : null; }
  function hm(unix) { var d = new Date(parseInt(unix, 10) * 1000); return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes(); }
  function checkProvider() {
    var creds = null;
    for (var i = 0; i < sources.length && !creds; i++) { creds = accountCreds(sources[i]); }
    var lines = [];
    function out(t) { lines.push(t); $('modal-body').textContent = lines.join('\n'); }
    $('modal-title').textContent = 'Programmes & replay';
    state.modalReturn = 'none'; state.layer = 'modal';
    addClass($('modal'), 'open'); addClass($('modal-close'), 'focused');
    if (!creds) { out('Ta playlist n’est pas un abonnement Xtream : impossible de demander au fournisseur.'); return; }
    var api = creds.host + '/player_api.php?username=' + encodeURIComponent(creds.user) + '&password=' + encodeURIComponent(creds.pass);
    out('Interrogation du fournisseur… (peut prendre 10 à 30 s)');
    xhrText(proxyM3U(api + '&action=get_live_streams'), function (err, text) {
      var list = null;
      if (!err) { try { list = JSON.parse(text); } catch (e) { err = new Error('réponse illisible'); } }
      if (err || !list || !list.length) { out('✗ Liste des chaînes : ' + redact(err ? err.message : 'vide')); return; }
      var arch = [], epg = 0, maxDays = 0;
      for (var j = 0; j < list.length; j++) {
        var c = list[j];
        if (c.epg_channel_id) { epg++; }
        if (String(c.tv_archive) === '1') { arch.push(c); maxDays = Math.max(maxDays, parseInt(c.tv_archive_duration, 10) || 0); }
      }
      lines = [];
      out('Chaînes en direct : ' + list.length);
      out('');
      out('📺 PROGRAMMES (EPG)');
      out('  Chaînes avec un identifiant de guide : ' + epg + ' / ' + list.length);
      out('');
      out('⏪ REPLAY / REVOIR DEPUIS LE DÉBUT');
      if (arch.length) {
        out('  ✓ ' + arch.length + ' chaînes avec replay, jusqu’à ' + maxDays + ' jour(s) en arrière');
        var names = [];
        for (var a = 0; a < arch.length && names.length < 8; a++) { names.push(arch[a].name); }
        out('  Exemples : ' + names.join(', '));
      } else {
        out('  ✗ Aucune chaîne avec replay chez ce fournisseur');
      }
      // Test réel du guide sur une chaîne : celle en cours si possible, sinon une chaîne avec replay / EPG.
      var sid = null, sname = '';
      var cur = state.nowCh;
      if (cur && streamIdOf(cur.url)) { sid = streamIdOf(cur.url); sname = cur.name; }
      if (!sid) {
        var pick = arch[0] || null;
        for (var b = 0; !pick && b < list.length; b++) { if (list[b].epg_channel_id) { pick = list[b]; } }
        if (pick) { sid = String(pick.stream_id); sname = pick.name; }
      }
      if (!sid) { return; }
      out('');
      out('Test du guide sur « ' + sname + ' »…');
      xhrText(proxyM3U(api + '&action=get_short_epg&stream_id=' + encodeURIComponent(sid) + '&limit=4'), function (e2, t2) {
        lines.pop();
        var d = null; if (!e2) { try { d = JSON.parse(t2); } catch (x) {} }
        var l = d && d.epg_listings ? d.epg_listings : [];
        if (!l.length) { out('  ✗ Pas de programme renvoyé pour « ' + sname + ' »'); return; }
        out('  ✓ Guide reçu pour « ' + sname + ' » :');
        for (var q = 0; q < l.length; q++) {
          out('    ' + hm(l[q].start_timestamp) + '–' + hm(l[q].stop_timestamp) + '  ' + b64txt(l[q].title));
        }
      });
    });
  }

  // ---------- Guide des programmes (EPG) + replay ----------
  // Coût Cloudflare : 1 requête worker par chaîne ouverte qui a un guide (tvg-id), mise en
  // cache jusqu'à la fin des programmes reçus ; + 1 requête par jour pour la liste des
  // chaînes avec replay. Le flux replay, lui, est lu en direct (http) : il ne passe PAS par le worker.
  var epgCache = {}, epgTimer = null;
  function xtreamCreds() {
    for (var i = 0; i < sources.length; i++) { var c = accountCreds(sources[i]); if (c) { return c; } }
    return null;
  }
  function xtreamApi(c) { return c.host + '/player_api.php?username=' + encodeURIComponent(c.user) + '&password=' + encodeURIComponent(c.pass); }
  function nowSec() { return Math.floor(Date.now() / 1000); }
  function epgNowNext(sid) {
    var e = epgCache[sid]; if (!e || !e.list) { return null; }
    var t = nowSec(), cur = null, next = null;
    for (var i = 0; i < e.list.length; i++) {
      var p = e.list[i];
      if (p.start <= t && t < p.stop) { cur = p; next = e.list[i + 1] || null; break; }
      if (p.start > t && !next) { next = p; }
    }
    return { now: cur, next: next };
  }
  function epgForChannel(ch) {
    clearTimeout(epgTimer);
    renderEpg();
    var sid = streamIdOf(ch && ch.url), c = xtreamCreds();
    if (!sid || !c) { return; }
    loadArchiveList();
    // Pas d'identifiant de guide ni de replay : inutile de questionner le fournisseur.
    if (!hasGuide(ch) && !isArchive(sid)) { return; }
    var cached = epgCache[sid], age = cached ? Date.now() - cached.t : 1e12;
    var nn = epgNowNext(sid);
    if (nn && nn.now && (nn.next || age < 600000)) { return; }   // cache encore valable
    if (cached && !cached.list.length && age < 1800000) { return; } // aucun programme : on ne redemande pas avant 30 min
    epgTimer = setTimeout(function () {                      // anti-zapping rapide
      if (!state.nowCh || streamIdOf(state.nowCh.url) !== sid) { return; }
      xhrText(proxyM3U(xtreamApi(c) + '&action=get_short_epg&stream_id=' + encodeURIComponent(sid) + '&limit=6'), function (err, text) {
        var d = null; if (!err) { try { d = JSON.parse(text); } catch (x) {} }
        var l = (d && d.epg_listings) || [], list = [];
        for (var i = 0; i < l.length; i++) {
          var st = parseInt(l[i].start_timestamp, 10), sp = parseInt(l[i].stop_timestamp, 10);
          if (st && sp) { list.push({ start: st, stop: sp, title: b64txt(l[i].title), startStr: l[i].start || '' }); }
        }
        list.sort(function (a, b) { return a.start - b.start; });
        epgCache[sid] = { list: list, t: Date.now() };
        if (state.epgPend === sid) { state.epgPend = null; }
        dbg('epg', { n: list.length, err: err ? redact(err.message) : '' });
        renderEpg();
      });
    }, 700);
  }
  // Les favoris / l'historique peuvent être d'anciens objets sans « epg » : on relit la playlist.
  function hasGuide(ch) {
    if (ch.epg !== undefined) { return !!ch.epg; }
    for (var i = 0; i < state.channels.length; i++) { if (state.channels[i].url === ch.url) { return !!state.channels[i].epg; } }
    return false;
  }
  function renderEpg() {
    var box = $('player-epg'); if (!box) { return; }
    var ch = state.nowCh, sid = streamIdOf(ch && ch.url);
    var nn = sid ? epgNowNext(sid) : null;
    if (state.replay) {
      show(box);
      var r = state.replay, dur = Math.max(1, r.prog.stop - r.prog.start);
      $('epg-now-time').textContent = '⏪ REPLAY · ' + hm(r.prog.start) + '–' + hm(r.prog.stop);
      $('epg-now-title').textContent = r.prog.title;
      $('epg-fill').style.width = Math.min(100, Math.max(0, (video ? video.currentTime : 0) / dur * 100)) + '%';
      $('epg-next').textContent = 'Retour : revenir au direct';
      hide($('epg-replay'));
      return;
    }
    if (!nn || (!nn.now && !nn.next)) {
      hide(box);
      // Programmes reçus tous terminés : on redemande la suite (une seule demande à la fois).
      var ec = sid ? epgCache[sid] : null;
      if (ch && ec && ec.list.length && state.epgPend !== sid) { state.epgPend = sid; epgForChannel(ch); }
      return;
    }
    show(box);
    var t = nowSec();
    if (nn.now) {
      $('epg-now-time').textContent = hm(nn.now.start) + '–' + hm(nn.now.stop);
      $('epg-now-title').textContent = nn.now.title;
      $('epg-fill').style.width = Math.min(100, (t - nn.now.start) / Math.max(1, nn.now.stop - nn.now.start) * 100) + '%';
    } else {
      $('epg-now-time').textContent = ''; $('epg-now-title').textContent = 'Programme non communiqué'; $('epg-fill').style.width = '0%';
    }
    $('epg-next').textContent = nn.next ? 'Ensuite ' + hm(nn.next.start) + ' · ' + nn.next.title : '';
    if (canRestart()) { show($('epg-replay')); } else { hide($('epg-replay')); }
  }

  // Liste des chaînes avec replay : 1 requête/jour, gardée en mémoire + stockage (ids seulement).
  var archiveLoading = false;
  function loadArchiveList() {
    var a = state.archive || load(SK.archive, null);
    if (a && a.t && Date.now() - a.t < 86400000) { state.archive = a; return; }
    var c = xtreamCreds(); if (!c || archiveLoading) { return; }
    archiveLoading = true;
    xhrText(proxyM3U(xtreamApi(c) + '&action=get_live_streams'), function (err, text) {
      archiveLoading = false;
      var list = null; if (!err) { try { list = JSON.parse(text); } catch (x) {} }
      if (!list || !list.length) { dbg('archive', { err: err ? redact(err.message) : 'vide' }); return; }
      var ids = {}, n = 0;
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].tv_archive) === '1') { ids[list[i].stream_id] = parseInt(list[i].tv_archive_duration, 10) || 1; n++; }
      }
      state.archive = { t: Date.now(), ids: ids };
      save(SK.archive, state.archive);
      dbg('archive', { n: n });
      renderEpg();
    });
  }
  function isArchive(sid) { var a = state.archive; return !!(a && a.ids && a.ids[sid]); }
  // Le fournisseur annonce parfois un replay qui ne marche pas : on retient le résultat réel.
  // Échec → chaîne retirée du groupe Replay et bouton ⏪ caché pendant 3 jours, puis nouvel essai.
  var REPLAY_BAD_MS = 3 * 86400000;
  function replayStats() { if (!state.replayStat) { state.replayStat = load(SK.replayStat, {}) || {}; } return state.replayStat; }
  function markReplay(sid, ok) {
    var st = replayStats();
    if (ok) { delete st[sid]; } else { st[sid] = Date.now(); }
    // garde la valeur petite (cookie de secours < 3800 car.) : on oublie les plus vieux
    var keys = []; for (var k in st) { if (st.hasOwnProperty(k)) { keys.push(k); } }
    keys.sort(function (a, b) { return st[b] - st[a]; });
    for (var i = 150; i < keys.length; i++) { delete st[keys[i]]; }
    save(SK.replayStat, st);
    dbg('replay-mark', { sid: sid, ok: ok ? 1 : 0 });
  }
  function replayBad(sid) { var t = replayStats()[sid]; return !!(t && Date.now() - t < REPLAY_BAD_MS); }
  function canRestart() {
    var ch = state.nowCh, sid = streamIdOf(ch && ch.url);
    if (!sid || state.replay || !isArchive(sid) || replayBad(sid) || !xtreamCreds()) { return false; }
    var nn = epgNowNext(sid);
    return !!(nn && nn.now && nowSec() - nn.now.start > 60);
  }
  // Heure de début au format du serveur (fuseau du fournisseur) : AAAA-MM-JJ:HH-MM.
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function serverOffsetSec() {
    var si = state.serverInfo;
    if (si && si.time_now && si.timestamp_now) {
      var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(si.time_now);
      if (m) {
        var asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000;
        return Math.round((asUtc - parseInt(si.timestamp_now, 10)) / 900) * 900;
      }
    }
    return null;
  }
  function tsStart(prog, offOverride) {
    var off = offOverride !== undefined ? offOverride : serverOffsetSec();
    if (off === null) {
      var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(prog.startStr || '');
      if (m) { return m[1] + '-' + m[2] + '-' + m[3] + ':' + m[4] + '-' + m[5]; }
      off = -new Date(prog.start * 1000).getTimezoneOffset() * 60;   // à défaut : heure de la TV
    }
    var d = new Date((prog.start + off) * 1000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ':' + pad2(d.getUTCHours()) + '-' + pad2(d.getUTCMinutes());
  }
  // Les serveurs Xtream n'acceptent pas tous le même format d'adresse replay. On génère les
  // combinaisons plausibles : format (ts / m3u8 / timeshift.php) × durée (émission entière ou
  // seulement le temps déjà écoulé) × fuseau (serveur ou UTC).
  function timeshiftUrls(c, sid, prog) {
    var u = encodeURIComponent(c.user), pw = encodeURIComponent(c.pass);
    var full = Math.ceil((prog.stop - prog.start) / 60) + 5;
    var elapsed = Math.max(5, Math.ceil((nowSec() - prog.start) / 60) - 1);
    var so = serverOffsetSec(), offs = [so === null ? undefined : so];
    if (so !== 0) { offs.push(0); }
    var durs = [full]; if (elapsed < full) { durs.push(elapsed); }
    var out = [];
    for (var d = 0; d < durs.length; d++) {
      for (var o = 0; o < offs.length; o++) {
        var st = tsStart(prog, offs[o]), mins = durs[d];
        var base = c.host + '/timeshift/' + u + '/' + pw + '/' + mins + '/' + st + '/' + sid;
        var tag = (d ? 'écoulé' : 'entier') + '·' + (o ? 'UTC' : 'serveur');
        out.push({ f: 'php', url: c.host + '/streaming/timeshift.php?username=' + u + '&password=' + pw + '&stream=' + sid + '&start=' + st + '&duration=' + mins, tag: tag, at: st, mins: mins });
        out.push({ f: 'ts', url: base + '.ts', tag: tag, at: st, mins: mins });
        out.push({ f: 'm3u8', url: base + '.m3u8', tag: tag, at: st, mins: mins });
      }
    }
    // Le format qui a déjà marché chez ce fournisseur passe en tête.
    var pref = load(SK.replayFmt, '');
    if (pref) { out.sort(function (a, b) { return ((b.f + '|' + b.tag) === pref) - ((a.f + '|' + a.tag) === pref); }); }
    return out;
  }
  // Sonde une adresse via le worker (https) : statut HTTP + premiers octets, puis coupe.
  // Le lecteur natif ne dit pas ce que répond le serveur ; ce sondage, si.
  function probeUrl(url, cb) {
    var x = new XMLHttpRequest(), done = false;
    function fin(ok, info) { if (done) { return; } done = true; clearTimeout(tm); try { x.abort(); } catch (e) {} cb(ok, info); }
    var tm = setTimeout(function () { fin(false, 'délai'); }, 15000);
    x.open('GET', proxyM3U(url), true);
    x.onreadystatechange = function () {
      if (x.readyState >= 2 && (x.status < 200 || x.status >= 300)) { fin(false, 'HTTP ' + x.status); return; }
      if (x.readyState >= 3) {
        var t = ''; try { t = x.responseText || ''; } catch (e) {}
        var ct = (x.getResponseHeader('Content-Type') || '').toLowerCase();
        if (/^\s*#EXTM3U/.test(t)) {
          if (x.readyState === 4) { fin(/#EXTINF|#EXT-X-STREAM-INF/.test(t), 'm3u8 ' + (/#EXTINF|#EXT-X-STREAM-INF/.test(t) ? 'ok' : 'vide')); }
          return;
        }
        if (t.length >= 188) { fin(t.charCodeAt(0) === 0x47 || /mp2t|octet|video/.test(ct), 'données ' + (ct || '?')); return; }
        if (x.readyState === 4) { fin(t.length > 0 && t.charCodeAt(0) === 0x47, t.length ? 'réponse ' + t.length + ' o' : 'vide'); }
      }
    };
    x.onerror = function () { fin(false, 'réseau'); };
    try { x.send(); } catch (e) { fin(false, 'envoi'); }
  }
  function playReplayVariant() {
    var r = state.replay; if (!r) { return; }
    var v = r.variants[r.vi];
    r.at = v.at;
    lastError = ''; state.altTried = true; state.hlsTried = true; reconnectTries = 0;
    dbg('replay-try', { f: v.f, cas: v.tag, n: (r.vi + 1) + '/' + r.variants.length, at: v.at, min: v.mins });
    setPlayerState('Replay… (essai ' + (r.vi + 1) + '/' + r.variants.length + ')');
    setBusy(true, 'Chargement du replay…');
    r.url = v.url;
    playProxied(v.url, v.url, null);
    startWatchdog(v.url, v.url, v.f === 'm3u8' ? 'hls' : 'ts');
  }
  // Échec d'un format : on passe au suivant ; tous en échec → message + retour au direct.
  function nextReplayVariant(why) {
    var r = state.replay; if (!r) { return; }
    if (!r.variants.length) { return; }
    dbg('replay-fail', { f: r.variants[r.vi].f, why: why || lastError });
    if (r.vi + 1 < r.variants.length) { r.vi++; playReplayVariant(); return; }
    clearInterval(watchdog);
    setPlayerState('Replay indisponible pour cette émission', true);
    markReplay(r.sid, false);
    toast('Replay indisponible sur cette chaîne : retirée du groupe Replay');
    setTimeout(function () { if (state.replay === r) { backToLive(); } }, 3500);
  }
  function playFromStart() {
    if (!canRestart()) { toast('Replay indisponible pour cette émission'); return; }
    var ch = state.nowCh, sid = streamIdOf(ch.url), c = xtreamCreds();
    var prog = epgNowNext(sid).now;
    var cands = timeshiftUrls(c, sid, prog);
    var r = { url: cands[0].url, prog: prog, sid: sid, variants: [], vi: 0, at: cands[0].at, probing: true, probe: [] };
    state.replay = r;
    addClass($('player'), 'replay');
    // On coupe le direct pendant le sondage (beaucoup d'abonnements n'autorisent qu'1 connexion).
    clearInterval(watchdog); teardownEngine();
    setBusy(true, 'Recherche du replay…');
    setPlayerState('Recherche du replay…');
    showPlayerUi();
    renderEpg();
    var acc = state.account || {};
    dbg('replay', { at: cands[0].at, tz: (state.serverInfo && state.serverInfo.timezone) || '?', cons: (acc.active_cons || '?') + '/' + (acc.max_connections || '?') });
    toast('⏪ Depuis le début : ' + prog.title);
    var i = 0;
    (function next() {
      if (state.replay !== r) { return; }                      // l'utilisateur a zappé / quitté
      if (i >= cands.length) {
        r.probing = false;
        dbg('replay-none', { essais: cands.length });
        markReplay(r.sid, false);
        setBusy(false);
        setPlayerState('Le fournisseur ne renvoie pas ce replay', true);
        toast('Replay indisponible sur cette chaîne : retirée du groupe Replay');
        setTimeout(function () { if (state.replay === r) { backToLive(); } }, 4000);
        return;
      }
      var cand = cands[i++];
      setBusy(true, 'Recherche du replay… (' + i + '/' + cands.length + ')');
      probeUrl(cand.url, function (ok, info) {
        r.probe.push(cand.f + '·' + cand.tag + ' : ' + info);
        dbg('probe', { f: cand.f, cas: cand.tag, ok: ok ? 1 : 0, r: info });
        if (state.replay !== r) { return; }
        if (!ok) { next(); return; }
        // Trouvé : ce format d'abord, puis les autres formats du même cas en secours.
        r.variants = [cand];
        for (var k = 0; k < cands.length; k++) { if (cands[k] !== cand && cands[k].tag === cand.tag) { r.variants.push(cands[k]); } }
        r.probing = false;
        setTimeout(function () { if (state.replay === r) { playReplayVariant(); } }, 1200);  // laisse le serveur fermer la connexion du sondage
      });
    })();
  }
  function backToLive() {
    if (!state.replay) { return; }
    state.replay = null;
    removeClass($('player'), 'replay');
    toast('Retour au direct');
    openChannel(state.playIndex);
  }

  // ---------- Test de débit (façon fast.com) ----------
  // Mesure le débit Internet réel de la TV vers les serveurs de test publics de Cloudflare
  // (speed.cloudflare.com, CORS ouvert). N'utilise PAS notre worker : aucun impact sur le plan gratuit.
  var SPEED_HOST = 'https://speed.cloudflare.com';
  var speedRun = 0, speedXhrs = [];
  function openSpeed() {
    state.speedReturn = state.layer;
    state.layer = 'speed';
    show($('speed'));
    focusSpeedBtn(1);
    runSpeed();
  }
  function closeSpeed() {
    speedRun++; speedAbort();
    hide($('speed'));
    state.layer = 'none';
  }
  function focusSpeedBtn(i) {
    state.speedBtn = i;
    var b = [$('speed-again'), $('speed-close')];
    for (var j = 0; j < b.length; j++) { if (j === i) { addClass(b[j], 'focused'); } else { removeClass(b[j], 'focused'); } }
  }
  function speedAbort() { for (var i = 0; i < speedXhrs.length; i++) { try { speedXhrs[i].abort(); } catch (e) {} } speedXhrs = []; }
  function fmtMbps(v) { return v >= 100 ? String(Math.round(v)) : v >= 10 ? v.toFixed(0) : v.toFixed(1); }
  // Échelle non linéaire du cadran (comme les testeurs de débit) : Mbps → fraction 0..1.
  var GAUGE_PTS = [[0, 0], [5, .1], [10, .2], [25, .35], [50, .5], [100, .68], [150, .8], [250, .9], [500, 1]];
  function gaugeFrac(v) {
    if (v <= 0) { return 0; }
    for (var i = 1; i < GAUGE_PTS.length; i++) {
      var a = GAUGE_PTS[i - 1], b = GAUGE_PTS[i];
      if (v <= b[0]) { return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]); }
    }
    return 1;
  }
  function setGauge(v) {
    var f = gaugeFrac(v), fill = $('g-fill'), nd = $('g-needle');
    if (fill) { fill.style.strokeDashoffset = String(801.1 * (1 - f)); }
    if (nd) { var r = 'rotate(' + (-135 + 270 * f) + 'deg)'; nd.style.transform = r; nd.style.webkitTransform = r; }
  }
  function speedShow(v, phase, done) {
    setGauge(v);
    $('speed-val').textContent = fmtMbps(v);
    $('speed-phase').textContent = phase;
    if (done) { addClass($('speed'), 'done'); } else { removeClass($('speed'), 'done'); }
  }
  function speedMore(k, v) { $('speed-' + k).textContent = v; }
  function runSpeed() {
    var run = ++speedRun; speedAbort();
    speedShow(0, 'Mesure de la latence…', false);
    speedMore('lat', '—'); speedMore('down', '—'); speedMore('up', '—');
    $('speed-verdict').innerHTML = '';
    hide($('speed-more-box'));
    speedLatency(run, function (lat) {
      if (run !== speedRun) { return; }
      speedMore('lat', lat ? lat + ' ms' : '—');
      speedDownload(run, function (down) {
        if (run !== speedRun) { return; }
        speedMore('down', fmtMbps(down) + ' Mbps');
        speedShow(down, 'Envoi (upload)…', false);
        show($('speed-more-box'));
        speedUpload(run, function (up) {
          if (run !== speedRun) { return; }
          speedMore('up', up ? fmtMbps(up) + ' Mbps' : '—');
          speedShow(down, 'Ton débit Internet sur la TV', true);
          speedVerdict(down, lat);
          dbg('speed', { down: Math.round(down), up: Math.round(up || 0), lat: lat || 0 });
        });
      });
    });
  }
  // Latence : plus petit aller-retour sur 6 petites requêtes.
  function speedLatency(run, cb) {
    var best = 0, n = 0;
    (function one() {
      if (run !== speedRun) { return; }
      if (n >= 6) { cb(best); return; }
      n++;
      var x = new XMLHttpRequest(), t0 = Date.now();
      speedXhrs.push(x);
      x.open('GET', SPEED_HOST + '/__down?bytes=0&r=' + Math.random(), true);
      x.onreadystatechange = function () {
        if (x.readyState === 4) { var d = Date.now() - t0; if (x.status === 200 && (!best || d < best)) { best = d; } one(); }
      };
      try { x.send(); } catch (e) { one(); }
    })();
  }
  // Téléchargement : 4 flux en parallèle pendant ~12 s, débit affiché en direct (fenêtre glissante 2 s).
  function speedDownload(run, cb) {
    var STREAMS = 4, DURATION = 12000, CHUNK = 25000000;
    var t0 = Date.now(), total = 0, samples = [], timer, finished = false;
    function start() {
      if (finished || run !== speedRun) { return; }
      var x = new XMLHttpRequest(), last = 0;
      speedXhrs.push(x);
      x.open('GET', SPEED_HOST + '/__down?bytes=' + CHUNK + '&r=' + Math.random(), true);
      try { x.responseType = 'blob'; } catch (e) {}
      x.onprogress = function (ev) { total += ev.loaded - last; last = ev.loaded; };
      x.onloadend = function () { if (!finished) { start(); } };
      try { x.send(); } catch (e) {}
    }
    for (var i = 0; i < STREAMS; i++) { start(); }
    timer = setInterval(function () {
      if (run !== speedRun) { clearInterval(timer); return; }
      var now = Date.now();
      samples.push({ t: now, b: total });
      while (samples.length > 1 && now - samples[0].t > 2000) { samples.shift(); }
      var s0 = samples[0], mbps = s0 && now > s0.t ? (total - s0.b) * 8 / ((now - s0.t) / 1000) / 1e6 : 0;
      speedShow(mbps, 'Téléchargement…', false);
      if (now - t0 >= DURATION) {
        finished = true; clearInterval(timer); speedAbort();
        // Résultat : moyenne après la montée en charge (on ignore les 3 premières secondes).
        cb(state.speedWarm ? Math.max(0, (total - state.speedWarm.b) * 8 / ((now - state.speedWarm.t) / 1000) / 1e6) : mbps);
        state.speedWarm = null;
      } else if (now - t0 >= 3000 && !state.speedWarm) {
        state.speedWarm = { t: now, b: total };
      }
    }, 250);
  }
  // Envoi : 3 flux de 2 Mo pendant ~7 s.
  function speedUpload(run, cb) {
    var STREAMS = 3, DURATION = 7000, SIZE = 2000000;
    var payload; try { payload = new Blob([new Uint8Array(SIZE)], { type: 'application/octet-stream' }); } catch (e) { cb(0); return; }
    var t0 = Date.now(), total = 0, finished = false, warm = null;
    function start() {
      if (finished || run !== speedRun) { return; }
      var x = new XMLHttpRequest(), last = 0;
      speedXhrs.push(x);
      x.open('POST', SPEED_HOST + '/__up?r=' + Math.random(), true);
      if (x.upload) { x.upload.onprogress = function (ev) { total += ev.loaded - last; last = ev.loaded; }; }
      x.onloadend = function () { if (!finished) { start(); } };
      try { x.send(payload); } catch (e) {}
    }
    for (var i = 0; i < STREAMS; i++) { start(); }
    var timer = setInterval(function () {
      if (run !== speedRun) { clearInterval(timer); return; }
      var now = Date.now();
      if (!warm && now - t0 >= 2000) { warm = { t: now, b: total }; }
      if (now - t0 >= DURATION) {
        finished = true; clearInterval(timer); speedAbort();
        cb(warm && now > warm.t ? (total - warm.b) * 8 / ((now - warm.t) / 1000) / 1e6 : 0);
      }
    }, 250);
  }
  function speedVerdict(down, lat) {
    var rows = [
      ['4K / UHD', 25], ['Full HD 1080p', 10], ['HD 720p', 5]
    ], html = '';
    for (var i = 0; i < rows.length; i++) {
      var ok = down >= rows[i][1];
      html += '<div class="sv-row ' + (ok ? 'ok' : 'ko') + '"><span>' + (ok ? '✓' : '✗') + '</span> ' + esc(rows[i][0]) + ' <em>(≈ ' + rows[i][1] + ' Mbps)</em></div>';
    }
    if (down >= 85 && down <= 100) {
      html += '<div class="sv-note">Résultat proche de 100 Mbps : c’est souvent la limite du port réseau (Ethernet 100 Mbit/s) ou du Wi-Fi de la TV, pas de ta box.</div>';
    } else if (down < 25) {
      html += '<div class="sv-note">Débit faible pour la 4K : vérifie si d’autres appareils téléchargent, ou rapproche la TV de la box (ou utilise un câble).</div>';
    }
    $('speed-verdict').innerHTML = html;
  }

  // ---------- Essai YouTube (lecteur officiel intégré) ----------
  // Joue une playlist publique via l'API IFrame de YouTube. Appels directs à youtube.com :
  // N'utilise PAS notre worker, aucun impact sur le plan gratuit Cloudflare. Pas de clé API nécessaire.
  var YT_TRIAL_LIST = 'UU178EmfQAV3OT-UpuO6WUMg';   // vidéos de la chaîne Omar & Hana
  var ytPlayer = null, ytBarTimer = null, ytFocusTimer = null;
  // Taille réelle du lecteur (agrandi à l'écran par CSS). YouTube choisit la qualité d'après
  // cette taille : 720p au lieu de 1080p évite l'erreur 5 (décodage) de la TV.
  // En cas d'erreur 5 on descend d'un cran ; le cran qui marche est mémorisé.
  var YT_SIZES = [[1280, 720], [854, 480], [640, 360]];
  function ytFit() {
    var q = Math.max(0, Math.min(YT_SIZES.length - 1, +load(SK.ytQ, 0) || 0));
    // Divisé par devicePixelRatio : YouTube compte les pixels physiques (écran 2x = lecteur 2x plus grand).
    var dpr = window.devicePixelRatio || 1;
    var w = Math.round(YT_SIZES[q][0] / dpr), h = Math.round(YT_SIZES[q][1] / dpr), f = $('yt').firstElementChild;
    var sx = (window.innerWidth || 1920) / w, sy = (window.innerHeight || 1080) / h;
    f.style.left = '0'; f.style.top = '0'; f.style.right = 'auto'; f.style.bottom = 'auto';
    f.style.width = w + 'px'; f.style.height = h + 'px';
    f.style.webkitTransformOrigin = f.style.transformOrigin = '0 0';
    setTransform(f, 'scale(' + sx + ',' + sy + ')');
    return q;
  }
  function ytRecover(code) {
    var pos = state.ytPos || {}, o = state.ytOpts || {}, ids = o.ids;
    if (!ids) { try { ids = ytPlayer.getPlaylist(); } catch (e) {} }
    if (!ids || !ids.length) { ytMsg('Erreur YouTube (' + code + ')'); return; }
    var idx = typeof pos.i === 'number' && pos.i >= 0 ? pos.i : (o.index || 0);
    var vid = ids[idx], fails = state.ytFail[vid] = (state.ytFail[vid] || 0) + 1;
    var q = +load(SK.ytQ, 0) || 0, start = Math.max(0, (pos.id === vid ? pos.t : 0) - 2);
    if (q < YT_SIZES.length - 1) { q++; save(SK.ytQ, q); }
    if (fails > 3) { idx = (idx + 1) % ids.length; start = 0; ytMsg('Vidéo illisible sur la TV, suivante…'); }
    else { ytMsg('Petit souci de lecture, reprise en ' + YT_SIZES[q][1] + 'p…'); }
    state.ytStat.rec++; state.ytStat.lastAt = pos.id === vid ? pos.t : 0;
    dbg('yt-recover', { code: code, vid: vid, fails: fails, q: q, at: Math.round(start) });
    state.ytOpts = { ids: ids, index: idx, start: start, onClose: o.onClose };
    setTimeout(function () { if (state.layer === 'yt') { ytCreate(); } }, 800);
  }
  function ytMsg(t) { $('yt-title').textContent = t; ytShowBar(); }
  // Diagnostic affiché sous le titre : qualité réelle, avance du tampon, attentes, reprises.
  var YT_QLBL = { tiny: '144p', small: '240p', medium: '360p', large: '480p', hd720: '720p', hd1080: '1080p', hd1440: '1440p', hd2160: '4K' };
  function ytDiag() {
    var p = ytPlayer, d = state.ytStat || {}, parts = [];
    try {
      var q = p.getPlaybackQuality(); if (q && q !== 'unknown') { parts.push('qualité ' + (YT_QLBL[q] || q)); }
      var dur = p.getDuration(), cur = p.getCurrentTime(), fr = p.getVideoLoadedFraction();
      if (dur > 0) { parts.push('tampon ' + Math.max(0, Math.round(fr * dur - cur)) + ' s'); }
    } catch (e) {}
    parts.push('attentes ' + (d.buf || 0));
    parts.push('reprises ' + (d.rec || 0) + (d.lastAt != null ? ' (dernière à ' + fmtClock(d.lastAt) + ')' : ''));
    parts.push('max ' + YT_SIZES[+load(SK.ytQ, 0) || 0][1] + 'p');
    $('yt-diag').textContent = parts.join(' · ');
  }
  function ytShowBar() {
    try { ytDiag(); } catch (e) {}
    removeClass($('yt-bar'), 'hidden');
    clearTimeout(ytBarTimer);
    ytBarTimer = setTimeout(function () { if (ytPlayer && ytPlayer.getPlayerState && ytPlayer.getPlayerState() === 1) { addClass($('yt-bar'), 'hidden'); } }, 4000);
  }
  // opts (facultatif) : { ids: [...], index: n } → joue ces vidéos ; sinon la playlist d'essai.
  function openYt(opts) {
    state.ytOpts = opts || null;
    state.ytFail = {}; state.ytPos = null; state.ytStat = { buf: 0, rec: 0, lastAt: null };
    state.layer = 'yt';
    show($('yt'));
    ytMsg('Chargement de YouTube…');
    // Le lecteur ne doit jamais garder le focus : sinon la télécommande ne nous parvient plus.
    clearInterval(ytFocusTimer);
    ytFocusTimer = setInterval(function () {
      var ae = document.activeElement;
      if (ae && ae.tagName === 'IFRAME') { try { ae.blur(); } catch (e) {} try { window.focus(); } catch (e2) {} dbg('yt-focus-back', {}); }
      if (!hasClass($('yt-bar'), 'hidden')) { try { ytDiag(); } catch (e4) {} }
      // Position courante : pour reprendre au même endroit après une erreur.
      try { if (ytPlayer && ytPlayer.getPlayerState && ytPlayer.getPlayerState() === 1) {
        state.ytPos = { i: ytPlayer.getPlaylistIndex(), t: ytPlayer.getCurrentTime(), id: (ytPlayer.getVideoData() || {}).video_id };
      } } catch (e3) {}
    }, 500);
    if (window.YT && window.YT.Player) { ytCreate(); return; }
    window.onYouTubeIframeAPIReady = function () { if (state.layer === 'yt') { ytCreate(); } };
    if (!$('yt-api')) {
      var s = document.createElement('script');
      s.id = 'yt-api'; s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = function () { ytMsg('Impossible de charger YouTube (réseau ?)'); dbg('yt-api-error', {}); };
      document.head.appendChild(s);
    }
  }
  function ytCreate() {
    if (ytPlayer) { try { ytPlayer.destroy(); } catch (e) {} ytPlayer = null; }
    if (!$('yt-player')) { var d = document.createElement('div'); d.id = 'yt-player'; $('yt').firstElementChild.appendChild(d); }
    var q = ytFit();
    ytPlayer = new YT.Player('yt-player', {
      width: '100%', height: '100%',
      playerVars: ytVars({ autoplay: 1, controls: 0, rel: 0, fs: 0,
        disablekb: 1, iv_load_policy: 3, playsinline: 1, enablejsapi: 1, hl: 'fr', cc_lang_pref: 'fr', origin: location.origin }),
      events: {
        onReady: function (ev) {
          try { ev.target.getIframe().setAttribute('tabindex', '-1'); } catch (e) {}
          var o = state.ytOpts;
          try { if (o && o.ids) { ev.target.loadPlaylist(o.ids.slice(0, 200), o.index || 0, o.start || 0); } else { ev.target.playVideo(); } } catch (e) {}
          dbg('yt-ready', { n: o && o.ids ? o.ids.length : 0, h: YT_SIZES[q][1] });
        },
        onStateChange: function (ev) {
          if (ev.data === 1) {
            var d = {}; try { d = ev.target.getVideoData() || {}; } catch (e) {}
            var i = 0, n = 0; try { i = ev.target.getPlaylistIndex(); n = (ev.target.getPlaylist() || []).length; } catch (e) {}
            ytMsg((d.title || 'Vidéo') + (n ? '  ·  ' + (i + 1) + ' / ' + n : ''));
          } else if (ev.data === 2) { ytMsg('⏸ Pause'); }
          else if (ev.data === 3 && state.ytPos && state.ytPos.id === ((ev.target.getVideoData() || {}).video_id)) { state.ytStat.buf++; }
          dbg('yt-state', { s: ev.data });
        },
        onError: function (ev) {
          // 101/150 : l'auteur interdit la lecture hors de YouTube → on passe à la suivante.
          dbg('yt-error', { code: ev.data });
          if (ev.data === 101 || ev.data === 150 || ev.data === 100) { ytMsg('Vidéo non disponible ici, suivante…'); setTimeout(function () { try { ytPlayer.nextVideo(); } catch (e) {} }, 1500); }
          else if (ev.data === 5) { ytRecover(5); }
          else { ytMsg('Erreur YouTube (' + ev.data + ')'); }
        }
      }
    });
  }
  function ytVars(v) {
    if (!state.ytOpts) { v.listType = 'playlist'; v.list = YT_TRIAL_LIST; }
    return v;
  }
  function closeYt() {
    clearInterval(ytFocusTimer); clearTimeout(ytBarTimer);
    var idx = -1;
    if (ytPlayer) { try { idx = ytPlayer.getPlaylistIndex(); } catch (e) {} try { ytPlayer.destroy(); } catch (e2) {} ytPlayer = null; }
    hide($('yt'));
    state.layer = 'none';
    // Retour à l'onglet Enfants : on se place sur la dernière vidéo regardée.
    var o = state.ytOpts;
    if (o && o.onClose) { o.onClose(idx >= 0 ? idx : (o.index || 0)); }
  }
  function ytKey(k) {
    var p = ytPlayer;
    if (is(k, KEY.BACK)) { closeYt(); return; }
    if (!p || !p.getPlayerState) { return; }
    try {
      if (is(k, KEY.OK) || is(k, KEY.PLAYPAUSE)) { if (p.getPlayerState() === 1) { p.pauseVideo(); } else { p.playVideo(); } }
      else if (is(k, KEY.LEFT) || is(k, KEY.RIGHT)) {
        var t = p.getCurrentTime() + (is(k, KEY.LEFT) ? -10 : 10);
        p.seekTo(Math.max(0, t), true); ytMsg((is(k, KEY.LEFT) ? '⏪ ' : '⏩ ') + fmtClock(t));
      }
      else if (is(k, KEY.CHUP) || is(k, KEY.DOWN)) { p.nextVideo(); ytMsg('Vidéo suivante…'); }
      else if (is(k, KEY.CHDOWN) || is(k, KEY.UP)) { p.previousVideo(); ytMsg('Vidéo précédente…'); }
      else { ytShowBar(); }
    } catch (e) { dbg('yt-key-error', { m: String(e) }); }
  }
  function fmtClock(t) { t = Math.max(0, Math.floor(t)); var m = Math.floor(t / 60), s = t % 60; return m + ':' + (s < 10 ? '0' : '') + s; }

  // ---------- Onglet Enfants (catalogue YouTube choisi par les parents) ----------
  // kids.json est généré sur le Mac (poc/kids/build_kids.py) et publié avec l'app.
  // Chargé depuis le même site (GitHub Pages) : n'utilise PAS le worker Cloudflare.
  var kids = null;
  function loadKids(cb) {
    if (kids) { cb(kids); return; }
    var x = new XMLHttpRequest();
    x.open('GET', 'kids.json?d=' + new Date().toISOString().slice(0, 10), true);
    x.timeout = 15000;
    x.onload = function () {
      try { kids = JSON.parse(x.responseText); } catch (e) { kids = null; }
      dbg('kids', { ok: kids ? 1 : 0, http: x.status });
      cb(kids);
    };
    x.onerror = x.ontimeout = function () { dbg('kids', { ok: 0, http: x.status }); cb(null); };
    x.send();
  }
  function kidsCat() {
    var cs = (kids && kids.categories) || [];
    for (var i = 0; i < cs.length; i++) { if (cs[i].id === state.kidsCat) { return cs[i]; } }
    return cs[0] || null;
  }
  function fmtDur(s) { if (!s) { return ''; } var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + ' h ' + (m < 10 ? '0' : '') + m : m + ' min'; }
  function renderKids(focusIdx) {
    state.screen = 'browse';
    state.tab = 'kids';
    clearAllFocus();
    showOnly('browse');
    renderMenu();
    if (!kids) {
      $('groupbar').innerHTML = ''; $('channels').innerHTML = '';
      show($('empty-channels')); $('empty-channels').textContent = 'Chargement des vidéos…';
      buildBrowseGrid(); focus(0, TABS.indexOf('kids'));
      loadKids(function (k) {
        if (state.tab !== 'kids' || state.screen !== 'browse') { return; }
        if (!k) { $('empty-channels').textContent = 'Impossible de charger la liste des vidéos. Réessaie plus tard.'; return; }
        renderKids();
      });
      return;
    }
    var cs = kids.categories || [], cat = kidsCat();
    if (cat) { state.kidsCat = cat.id; }
    var html = '';
    for (var i = 0; i < cs.length; i++) {
      html += '<div class="group-chip focusable' + (cat && cs[i].id === cat.id ? ' active' : '') + '" data-kcat="' + esc(cs[i].id) + '">' + esc(cs[i].nom) + '</div>';
    }
    $('groupbar').innerHTML = '<div class="group-track" id="group-track">' + html + '</div>';
    state.gbX = 0;
    var items = cat ? cat.items : [], h2 = '';
    for (var j = 0; j < items.length; j++) {
      var v = items[j];
      h2 += '<div class="chan kid focusable" data-k="' + j + '">' +
        '<div class="kid-thumb"><img src="https://i.ytimg.com/vi/' + esc(v.id) + '/mqdefault.jpg" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
        (v.d ? '<span class="kid-dur">' + esc(fmtDur(v.d)) + '</span>' : '') + '</div>' +
        '<div class="kid-title">' + esc(v.t) + '</div><div class="kid-ch">' + esc(v.ch || '') + '</div></div>';
    }
    $('channels').innerHTML = h2;
    setTransform($('channels'), 'translateY(0)');
    if (items.length) { hide($('empty-channels')); } else { show($('empty-channels')); $('empty-channels').textContent = 'Aucune vidéo dans cette catégorie.'; }
    buildBrowseGrid();
    if (typeof focusIdx === 'number' && items.length) { kidsFocusCard(focusIdx); }
    else if (focusIdx === 'chip') { focus(1, Math.max(0, cs.indexOf(cat))); }
    else if (items.length) { focus(state.chanRowStart, 0); }
    else { focus(0, TABS.indexOf('kids')); }
  }
  function kidsFocusCard(idx) {
    for (var r = state.chanRowStart; r < state.grid.length; r++) {
      for (var c = 0; c < state.grid[r].length; c++) {
        if (+state.grid[r][c].getAttribute('data-k') === idx) { focus(r, c); return; }
      }
    }
    focus(state.chanRowStart, 0);
  }
  function activateKids(el) {
    if (el.hasAttribute('data-kcat')) { state.kidsCat = el.getAttribute('data-kcat'); renderKids('chip'); return; }
    if (!el.hasAttribute('data-k')) { return; }
    var cat = kidsCat(); if (!cat) { return; }
    var idx = +el.getAttribute('data-k'), ids = [];
    for (var i = 0; i < cat.items.length; i++) { ids.push(cat.items[i].id); }
    var catId = cat.id;
    dbg('kids-play', { cat: catId, i: idx });
    openYt({ ids: ids, index: idx, onClose: function (last) {
      if (state.tab === 'kids' && state.kidsCat === catId) { renderKids(last); }
    } });
  }

  // ---------- Testeur de touches ----------
  function openKeyTest() {
    state.keyTest = [];
    state.keyTestBack = 0;
    $('modal-title').textContent = 'Test des touches';
    renderKeyTest();
    state.modalReturn = 'none';
    state.layer = 'keytest';
    addClass($('modal'), 'open');
    removeClass($('modal-close'), 'focused');
  }
  function renderKeyTest() {
    var lines = ['Appuie sur une touche de la télécommande : son code s’affiche ici.',
      'Essaie GUIDE, ⏯, CH ∧ et CH ∨.', 'Retour deux fois pour fermer.', ''];
    var list = state.keyTest || [];
    if (!list.length) { lines.push('(aucune touche pour l’instant)'); }
    for (var i = list.length - 1; i >= 0; i--) {
      var it = list[i];
      lines.push('code ' + it.code + (it.key ? '  · ' + it.key : '') + '  →  ' + (KEY_LABEL[it.code] || 'inconnue (envoie-moi ce code)'));
    }
    $('modal-body').textContent = lines.join('\n');
  }
  function keyTestPress(k, e) {
    state.keyTest.push({ code: k, key: (e && e.key) || '' });
    if (state.keyTest.length > 12) { state.keyTest.shift(); }
    dbg('key', { code: k, key: (e && e.key) || '' });
    if (is(k, KEY.BACK)) { state.keyTestBack++; } else { state.keyTestBack = 0; }
    if (state.keyTestBack >= 2) {
      removeClass($('modal'), 'open');
      state.layer = 'none';
      return;
    }
    renderKeyTest();
  }

  // Astuces télécommande (Accueil + Réglages) : pour toute la famille.
  function tipsHtml() {
    var rows = [
      ['◀ ▶ ▲ ▼', 'Se déplacer dans les menus'],
      ['OK', 'Valider / ouvrir'],
      ['Retour ↩', 'Revenir en arrière'],
      ['En lecture : CH ∧ / CH ∨', 'Chaîne suivante / précédente (◀ ▶ aussi)'],
      ['En lecture : ▲', 'Revenir à la chaîne d’avant (quick zap)'],
      ['En lecture : ▼ ou GUIDE', 'Dernières chaînes regardées'],
      ['En lecture : OK', 'Menu : ❤ favori, récents, infos'],
      ['En lecture : ⏯', 'Pause / reprise'],
      ['En lecture : OK → ⏪', 'Revoir l’émission depuis le début (chaînes avec replay)'],
      ['En replay : Retour', 'Revenir au direct'],
      ['Accueil', 'Rangée « Récemment vues » pour reprendre une chaîne'],
      ['Rechercher', 'Choisis les lettres au clavier à l’écran, puis ▼ pour les résultats']
    ];
    var html = '<div class="tips-title">💡 Astuces télécommande</div><div class="tips-grid">';
    for (var i = 0; i < rows.length; i++) {
      html += '<div class="tip-key">' + esc(rows[i][0]) + '</div><div class="tip-txt">' + esc(rows[i][1]) + '</div>';
    }
    html += '</div>';
    return html;
  }

  function renderHomeRecents() {
    var hist = resolveHistory().slice(0, 8), box = $('home-recents');
    state.homeRecents = [];
    for (var i = 0; i < hist.length; i++) { state.homeRecents.push(hist[i].ch); }
    if (!hist.length) { box.innerHTML = ''; hide($('home-recents-title')); return; }
    show($('home-recents-title'));
    var html = '';
    for (var j = 0; j < hist.length; j++) {
      var ch = hist[j].ch;
      html += '<div class="chan focusable" data-h="' + j + '">' + chanCardInner(ch) +
        '<div class="chan-main"><div class="chan-name">' + esc(ch.name) + '</div>' +
        '<div class="chan-group">' + esc(fmtAgo(hist[j].t)) + '</div></div></div>';
    }
    box.innerHTML = html;
  }

  function renderHome() {
    state.screen = 'home';
    state.tab = 'home';
    state.editing = false;
    clearAllFocus();
    showOnly('home');
    renderMenu();
    $('home-name').textContent = welcomeName();
    $('home-date').textContent = homeDateStr();
    renderSubCards($('home-sub'), true);
    renderHomeFav();
    renderHomeRecents();
    $('home-tips').innerHTML = tipsHtml();
    buildHomeGrid();
    if (state.homeCardRows > 0) { focus(1, 0); }
    else { focus(0, TABS.indexOf('home')); }
  }

  function renderHomeFav() {
    var box = $('home-fav');
    if (!favorites.length) {
      box.innerHTML = '';
      show($('home-empty')); hide($('home-fav-title'));
      return;
    }
    hide($('home-empty')); show($('home-fav-title'));
    state.view = favorites.slice();
    var html = '';
    for (var i = 0; i < favorites.length; i++) {
      var ch = favorites[i];
      var initial = (ch.name || '?').replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase() || '#';
      html += '<div class="chan is-fav focusable" data-i="' + i + '">' +
        '<div class="chan-logo">' + (ch.logo ? '<img src="' + esc(logoSrc(ch.logo)) + '" loading="lazy" onerror="this.style.display=\'none\'">' : esc(initial)) + '</div>' +
        '<div class="chan-main"><div class="chan-name">' + esc(ch.name) + '</div>' +
        '<div class="chan-group">' + esc(ch.group || '') + '</div></div>' +
        '<div class="chan-fav">&#9829;</div></div>';
    }
    box.innerHTML = html;
  }

  function buildHomeGrid() {
    var grid = [[].slice.call($('menu').getElementsByClassName('menu-item'))];
    var rows = groupChannelRows([].slice.call($('home-fav').getElementsByClassName('chan')));
    var rec = groupChannelRows([].slice.call($('home-recents').getElementsByClassName('chan')));
    var i;
    for (i = 0; i < rows.length; i++) { grid.push(rows[i]); }
    for (i = 0; i < rec.length; i++) { grid.push(rec[i]); }
    state.homeCardRows = rows.length + rec.length;
    grid.push([$('home-tips')]);                 // astuces (focusable pour pouvoir y défiler)
    state.grid = grid;
    state.homeRowStart = 1;
  }

  function activateHome() {
    var el = currentEl(); if (!el) { return; }
    if (state.r === 0) { selectTab(el.getAttribute('data-tab')); return; }
    if (hasClass(el, 'chan') && el.hasAttribute('data-h')) {
      playFromList((state.homeRecents || []).slice(), +el.getAttribute('data-h'));
      return;
    }
    if (hasClass(el, 'chan')) {
      state.view = favorites.slice();
      openChannel(+el.getAttribute('data-i'));
    }
  }

  function scrollHome(el) {
    if (!el) { return; }
    var box = $('home');
    var er = el.getBoundingClientRect(), br = box.getBoundingClientRect();
    var margin = br.height * 0.18;
    if (er.bottom > br.bottom - margin) { box.scrollTop += (er.bottom - (br.bottom - margin)); }
    else if (er.top < br.top + margin) { box.scrollTop -= ((br.top + margin) - er.top); }
  }

  // ---------- Infos abonnement (Xtream player_api.php) ----------
  // On dérive les identifiants Xtream depuis une source Xtream OU depuis une URL
  // M3U get.php (username/password dans l'URL), puis on interroge player_api.php.
  function xtreamCredsFromM3U(url) {
    var origin = /^(https?:\/\/[^\/]+)/i.exec(url || '');
    var u = /[?&]username=([^&]+)/i.exec(url || '');
    var p = /[?&]password=([^&]+)/i.exec(url || '');
    if (origin && u && p) { return { host: origin[1], user: decodeURIComponent(u[1]), pass: decodeURIComponent(p[1]) }; }
    return null;
  }
  function accountCreds(src) {
    if (!src) { return null; }
    if (src.type === 'xtream') {
      var host = src.host.replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(host)) { host = 'http://' + host; }
      return { host: host, user: src.user, pass: src.pass };
    }
    return xtreamCredsFromM3U(src.url);
  }
  function loadAccountInfo() {
    state.account = null;
    var creds = null;
    for (var i = 0; i < sources.length && !creds; i++) { creds = accountCreds(sources[i]); }
    if (!creds) { return; }
    var api = creds.host + '/player_api.php?username=' + encodeURIComponent(creds.user) + '&password=' + encodeURIComponent(creds.pass);
    xhrText(proxyM3U(api), function (err, text) {
      if (err) { return; }
      var data; try { data = JSON.parse(text); } catch (e) { return; }
      if (data && data.user_info) {
        state.account = data.user_info;
        state.serverInfo = data.server_info || null;
        if (state.screen === 'home') { renderSubCards($('home-sub'), true); }
        if (state.screen === 'setup') { renderSubBox(); }
      }
    });
  }
  function fmtUnixDate(unix) {
    var n = parseInt(unix, 10);
    if (!n || isNaN(n)) { return null; }
    var d = new Date(n * 1000);
    return d.getDate() + ' ' + MOIS[d.getMonth()] + ' ' + d.getFullYear();
  }
  function daysLeft(unix) {
    var n = parseInt(unix, 10); if (!n || isNaN(n)) { return null; }
    return Math.ceil((n * 1000 - Date.now()) / 86400000);
  }
  function subCardHtml(k, v, cls) {
    return '<div class="sub-card' + (cls ? ' ' + cls : '') + '"><div class="sub-k">' + esc(k) + '</div><div class="sub-v">' + esc(v) + '</div></div>';
  }
  function renderSubCards(box, withNote) {
    if (!box) { return; }
    var a = state.account;
    if (!a) {
      box.innerHTML = withNote ? '<div class="home-sub-note">Infos d’abonnement indisponibles pour cette playlist (compte Xtream requis).</div>' : '';
      return;
    }
    var cards = [], active = /active/i.test(a.status || '');
    cards.push(subCardHtml('Statut', active ? 'Actif' : (a.status || 'Inconnu'), active ? 'ok' : 'bad'));
    var exp = fmtUnixDate(a.exp_date), dl = daysLeft(a.exp_date);
    if (exp == null) { cards.push(subCardHtml('Expiration', 'Illimité', 'ok')); }
    else {
      var cls = dl == null ? '' : (dl <= 0 ? 'bad' : (dl <= 7 ? 'warn' : 'ok'));
      cards.push(subCardHtml('Expire le', exp, cls));
      if (dl != null) { cards.push(subCardHtml('Jours restants', dl <= 0 ? 'Expiré' : (dl + ' j'), cls)); }
    }
    if (a.max_connections != null) { cards.push(subCardHtml('Connexions', (a.active_cons != null ? a.active_cons : '0') + ' / ' + a.max_connections, 'ok')); }
    if (a.is_trial === '1' || a.is_trial === 1) { cards.push(subCardHtml('Type', 'Essai', 'warn')); }
    box.innerHTML = cards.join('');
  }
  function renderSubBox() {
    var box = $('sub-box');
    if (!box) { return; }
    if (!state.account) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="sub-box-title">Mon abonnement</div><div class="home-sub" id="sub-box-cards"></div>';
    renderSubCards($('sub-box-cards'), false);
  }

  // ---------- Rendu : groupes ----------
  function renderGroups() {
    if (!isTypeTab(state.tab)) { $('groupbar').innerHTML = ''; return; }
    state.groups = (state.groupsByType && state.groupsByType[typeOfTab(state.tab)]) || [];
    var gs = ['Tous'];
    if (typeOfTab(state.tab) === 'live' && replayCount()) { gs.push(REPLAY_GROUP); }
    gs = gs.concat(state.groups);
    var html = '';
    for (var i = 0; i < gs.length; i++) {
      html += '<div class="group-chip focusable' + (gs[i] === state.group ? ' active' : '') +
        '" data-group="' + esc(gs[i]) + '">' + esc(gs[i]) + '</div>';
    }
    $('groupbar').innerHTML = '<div class="group-track" id="group-track">' + html + '</div>';
    state.gbX = 0;
  }

  // ---------- Rendu : chaînes ----------
  function renderChannels() {
    var list = computeView();
    var wrap = $('channels');
    if (!list.length) {
      wrap.innerHTML = '';
      show($('empty-channels'));
      $('empty-channels').textContent = state.tab === 'fav'
        ? 'Aucun favori. Pendant la lecture, ouvre le menu (OK) et appuie sur ❤.'
        : (sources.length ? 'Aucune chaîne dans ce groupe.' : 'Aucune playlist. Va dans Réglages pour en ajouter une.');
      return;
    }
    hide($('empty-channels'));
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var ch = list[i];
      var fav = isFav(ch.url);
      var initial = (ch.name || '?').replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase() || '#';
      html += '<div class="chan focusable' + (fav ? ' is-fav' : '') + '" data-i="' + i + '">' +
        '<div class="chan-logo">' + (ch.logo ? '<img src="' + esc(logoSrc(ch.logo)) + '" loading="lazy" onerror="this.style.display=\'none\'">' : esc(initial)) + '</div>' +
        '<div class="chan-main"><div class="chan-name">' + esc(ch.name) + '</div>' +
        '<div class="chan-group">' + esc(ch.group || '') + '</div></div>' +
        '<div class="chan-num">' + (ch.num || (i + 1)) + '</div>' +
        '<div class="chan-fav">&#9829;</div></div>';
    }
    wrap.innerHTML = html;
    setTransform(wrap, 'translateY(0)');
  }

  // ---------- Construction de la grille de focus (écran browse) ----------
  function channelEls() { return [].slice.call($('channels').getElementsByClassName('chan')); }

  function groupChannelRows(els) {
    // Regroupe les cartes par ligne visuelle (même offsetTop).
    var rows = [], cur = [], top = null;
    for (var i = 0; i < els.length; i++) {
      var t = els[i].offsetTop;
      if (top === null || Math.abs(t - top) < 2) { cur.push(els[i]); top = (top === null ? t : top); }
      else { rows.push(cur); cur = [els[i]]; top = t; }
    }
    if (cur.length) { rows.push(cur); }
    return rows;
  }

  function buildBrowseGrid() {
    var grid = [[].slice.call($('menu').getElementsByClassName('menu-item'))];
    var hasBar = isTypeTab(state.tab) || state.tab === 'kids';
    if (hasBar) {
      grid.push([].slice.call($('groupbar').getElementsByClassName('group-chip')));
    }
    var rows = groupChannelRows(channelEls());
    for (var i = 0; i < rows.length; i++) { grid.push(rows[i]); }
    state.grid = grid;
    state.chanRowStart = hasBar ? 2 : 1;
  }

  // ---------- Focus ----------
  function currentEl() { var row = state.grid[state.r]; return row ? row[state.c] : null; }

  // Retire tout surlignage résiduel (changement d'écran : l'ancien focus ne fait
  // plus partie de la grille, donc focus() ne peut pas le nettoyer).
  function clearAllFocus() {
    var f = document.getElementsByClassName('focused');
    while (f.length) { removeClass(f[0], 'focused'); }
  }

  function focus(r, c) {
    var prev = currentEl();
    if (prev) { removeClass(prev, 'focused'); }
    if (!state.grid.length) { return; }
    r = Math.max(0, Math.min(state.grid.length - 1, r));
    if (!state.grid[r] || !state.grid[r].length) { return; }
    c = Math.max(0, Math.min(state.grid[r].length - 1, c));
    state.r = r; state.c = c; state.lastCol[r] = c;
    var el = currentEl();
    addClass(el, 'focused');
    scrollIntoView();
  }

  function scrollIntoView() {
    var el = currentEl();
    if (state.screen === 'setup') { scrollSetup(el); return; }
    if (state.screen === 'home') { scrollHome(el); return; }
    if (state.screen === 'search') { scrollSearch(el); return; }
    if (state.screen !== 'browse') { return; }
    if (el && hasClass(el, 'group-chip')) { scrollGroupbar(el); return; }
    if (!el || !hasClass(el, 'chan')) { setTransform($('channels'), 'translateY(0)'); return; }
    var wrap = $('channels');
    var rowStart = state.chanRowStart;
    var visRow = state.r - rowStart;             // index de ligne de cartes
    var rowH = el.offsetHeight + 20;             // hauteur carte + marge (px)
    var off = Math.max(0, (visRow - 1)) * rowH;  // garde une ligne de marge en haut
    setTransform(wrap, 'translateY(' + (-off) + 'px)');
  }

  // Défilement vertical de l'écran Réglages/config pour garder l'élément visible
  // (plusieurs sources => le contenu dépasse l'écran).
  function scrollSetup(el) {
    if (!el) { return; }
    var box = $('setup');
    var er = el.getBoundingClientRect(), br = box.getBoundingClientRect();
    var margin = br.height * 0.15;
    if (er.bottom > br.bottom - margin) { box.scrollTop += (er.bottom - (br.bottom - margin)); }
    else if (er.top < br.top + margin) { box.scrollTop -= ((br.top + margin) - er.top); }
  }

  // Défilement horizontal de la barre de groupes pour garder la puce visible.
  // Basé sur offsetLeft (position de mise en page, stable et insensible au
  // transform/animation), dans le repère du track (position: relative).
  function scrollGroupbar(el) {
    var track = $('group-track'); if (!track) { return; }
    var gb = $('groupbar');
    var cs = window.getComputedStyle ? getComputedStyle(gb) : null;
    var padL = cs ? parseFloat(cs.paddingLeft) || 0 : 0;
    var padR = cs ? parseFloat(cs.paddingRight) || 0 : 0;
    // La zone visible (overflow:hidden) = padding box, largeur clientWidth, et le
    // track démarre à padL à l'intérieur. On raisonne dans ce repère (clip coords).
    var clipW = gb.clientWidth;
    var gutter = clipW * 0.06;
    var left = padL + el.offsetLeft, right = left + el.offsetWidth;
    var o = state.gbX || 0;                         // translateX(-o)
    if (right > o + clipW - gutter) { o = right - clipW + gutter; }
    if (left < o + gutter) { o = left - gutter; }
    var maxO = Math.max(0, padL + track.scrollWidth + padR - clipW);
    o = Math.max(0, Math.min(o, maxO));
    state.gbX = o;
    setTransform(track, 'translateX(' + (-o) + 'px)');
  }

  function move(dr, dc) {
    if (state.editing) { return; }
    if (dr !== 0) {
      var nr = state.r + dr;
      if (nr < 0 || nr >= state.grid.length) { return; }
      var col = state.lastCol[nr];
      if (nr === 0) {
        col = TABS.indexOf(state.tab);
      } else if (col === undefined) { col = Math.min(state.c, (state.grid[nr].length - 1)); }
      col = Math.min(col, state.grid[nr].length - 1);
      focus(nr, col);
    } else {
      var nc = state.c + dc;
      if (nc < 0 || nc >= state.grid[state.r].length) { return; }
      focus(state.r, nc);
    }
  }

  // ---------- Changement d'onglet / groupe ----------
  function selectTab(tab) {
    var changedType = isTypeTab(tab) && typeOfTab(tab) !== typeOfTab(state.tab);
    state.editing = false;
    state.tab = tab;
    if (tab === 'home') { renderHome(); return; }
    if (tab === 'search') { renderSearch(); return; }
    if (tab === 'settings') { openSetup('manage'); return; }
    if (tab === 'kids') { renderKids(); return; }
    // Les catégories diffèrent par type : on repart sur « Tous » en changeant de type.
    if (changedType) { state.group = 'Tous'; }
    state.screen = 'browse';
    clearAllFocus();
    showOnly('browse');
    renderMenu(); renderGroups(); renderChannels(); buildBrowseGrid();
    // focus : première carte si possible, sinon menu
    if (state.grid.length > state.chanRowStart && state.grid[state.chanRowStart].length) {
      focus(state.chanRowStart, 0);
    } else { focus(0, TABS.indexOf(tab)); }
  }

  function selectGroup(g) {
    state.group = g; save(SK.lastGroup, g);
    renderGroups(); renderChannels(); buildBrowseGrid();
    focus(1, ['Tous'].concat(state.groups).indexOf(g));
  }

  // ---------- Activation (OK) sur browse ----------
  function activateBrowse() {
    var el = currentEl();
    if (!el) { return; }
    if (state.r === 0) { selectTab(el.getAttribute('data-tab')); return; }
    if (state.tab === 'kids') { activateKids(el); return; }
    if (state.tab === 'live' && state.r === 1) { selectGroup(el.getAttribute('data-group')); return; }
    if (hasClass(el, 'chan')) {
      var i = +el.getAttribute('data-i');
      state.playIndex = i;
      openChannel(i);
    }
  }

  function backBrowse() {
    if (state.r !== 0) { focus(0, TABS.indexOf(state.tab)); return; }
    try { window.close(); } catch (e) {}
  }

  // ---------- Lecteur ----------
  var video, uiTimer, statsTimer;

  function hlsNative() {
    return !!(video.canPlayType && (video.canPlayType('application/vnd.apple.mpegurl') || video.canPlayType('application/x-mpegURL')));
  }
  function setPlayerState(text, isErr) {
    var el = $('player-state'); el.textContent = text;
    if (isErr) { addClass(el, 'error'); } else { removeClass(el, 'error'); }
  }
  function showPlayerUi() {
    removeClass($('player-ui'), 'hidden');
    clearTimeout(uiTimer);
    uiTimer = setTimeout(function () { if (state.layer === 'player' && !video.paused) { addClass($('player-ui'), 'hidden'); } }, 4500);
  }
  function fmt(t) {
    if (!isFinite(t)) { return 'Direct'; }
    t = Math.floor(t); var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function quality() {
    var dropped = 0, total = 0;
    if (video && video.getVideoPlaybackQuality) { var q = video.getVideoPlaybackQuality(); dropped = q.droppedVideoFrames; total = q.totalVideoFrames; }
    else if (video && 'webkitDroppedFrameCount' in video) { dropped = video.webkitDroppedFrameCount; total = video.webkitDecodedFrameCount; }
    return { dropped: dropped, total: total, width: video ? video.videoWidth : 0, height: video ? video.videoHeight : 0 };
  }
  var lastStatLog = 0;
  function updateStats() {
    renderEpg();
    var q = quality();
    $('player-time').textContent = fmt(video.currentTime) + (isFinite(video.duration) ? ' / ' + fmt(video.duration) : '');
    $('player-stats').textContent = (q.width ? q.width + '×' + q.height + ' · ' : '') + 'img perdues ' + q.dropped + '/' + q.total;
    var now = Date.now();
    if (now - lastStatLog >= 5000) {
      lastStatLog = now;
      var buf = 0; try { if (video.buffered && video.buffered.length) { buf = Math.round(video.buffered.end(video.buffered.length - 1) - video.currentTime); } } catch (e) {}
      dbg('stat', { w: q.width, h: q.height, dropped: q.dropped, total: q.total, bufS: buf, rec: reconnecting ? 1 : 0 });
    }
  }

  function currentChannel() { return state.view[state.playIndex] || null; }

  /* ---------- Moteur de lecture résilient ----------
     Objectif : garder un buffer profond (plusieurs dizaines de secondes) pour
     continuer à lire de façon fluide si la connexion hoquette, et reprendre
     automatiquement sans fermer le lecteur. hls.js (HLS) et mpegts.js (TS) sont
     utilisés s'ils sont embarqués ; sinon lecture native + watchdog. */
  var BUFFER_TARGET = 30;       // secondes de buffer visé (réduit : évite la saturation mémoire TV)
  var engine = null;            // { destroy: fn }
  var watchdog = null;          // intervalle de surveillance
  var lastT = 0, stalledFor = 0, reconnecting = false, reconnectTries = 0;

  function teardownEngine() {
    if (engine && engine.destroy) { try { engine.destroy(); } catch (e) {} }
    engine = null;
    try { video.removeAttribute('src'); video.load(); } catch (e) {}
  }

  function streamKind(rawUrl) {
    var u = rawUrl.split('?')[0].toLowerCase();
    if (u.indexOf('.m3u8') !== -1) { return 'hls'; }   // HLS explicite
    // Xtream en direct = `host:port/user/pass/ID` (sans extension) ou `.ts` =>
    // flux MPEG-TS continu, à lire avec mpegts.js (hls.js ne sait pas).
    return 'ts';
  }

  function qualityPref() { return load(SK.quality, 'auto'); }  // 'auto' | 'max'
  // Variante HLS d'un flux Xtream (`.../user/pass/ID` → `.../user/pass/ID.m3u8`).
  // Parfois lisible par le lecteur natif là où le TS brut est refusé (codec/format).
  function hlsVariant(u) {
    if (!u || /\.m3u8(\?|$)/i.test(u)) { return null; }  // déjà du HLS
    return u.split('?')[0].replace(/\/$/, '').replace(/\.ts$/i, '') + '.m3u8';
  }

  function playProxied(proxied, rawUrl, forceKind) {
    teardownEngine();
    reconnecting = false; stalledFor = 0; lastT = 0;  // NB: reconnectTries remis à 0 seulement dans openChannel (sinon la limite d'essais ne s'atteint jamais)
    var kind = forceKind || streamKind(rawUrl);
    state.playProxied = proxied; state.playRaw = rawUrl; state.playKind = kind;
    dbg('play', { url: redact(rawUrl), kind: kind, mode: qualityPref(), forced: !!forceKind });

    // Mode « Qualité max » : lecteur natif de la TV = décodage MATÉRIEL (4K/HEVC).
    // Si le natif échoue, le gestionnaire d'erreur bascule vers un moteur MSE.
    // Page https + flux http : les moteurs JS (mpegts.js/hls.js) TÉLÉCHARGENT le flux
    // par requête → bloqué par le « contenu mixte » (NetworkError). Le lecteur NATIF
    // lit le http directement en MATÉRIEL = pleine résolution + stable (comme les autres
    // applis IPTV). => natif EN PRIORITÉ ; les moteurs MSE ne servent que de repli explicite.
    if (!forceKind) { dbg('engine', { e: 'native', kind: kind }); engine = engineNative(proxied, rawUrl, kind); return; }
    if (forceKind === 'ts' && window.mpegts && window.mpegts.isSupported()) { dbg('engine', { e: 'mpegts', fb: 1 }); engine = engineTs(proxied, rawUrl); return; }
    if (forceKind === 'hls' && window.Hls && window.Hls.isSupported()) { dbg('engine', { e: 'hls.js', fb: 1 }); engine = engineHls(proxied, rawUrl); return; }
    dbg('engine', { e: 'native', fb: 1 }); engine = engineNative(proxied, rawUrl, kind);
  }

  // Bascule automatique vers l'autre moteur si le format a été mal deviné
  // (ex. un flux sans extension qui est en fait du HLS, ou l'inverse).
  function switchEngine(proxied, rawUrl, fromKind) {
    if (state.altTried) { return false; }
    state.altTried = true;
    var other = fromKind === 'hls' ? 'ts' : 'hls';
    var ok = (other === 'ts' && window.mpegts && window.mpegts.isSupported()) ||
             (other === 'hls' && window.Hls && window.Hls.isSupported());
    if (!ok) { return false; }
    setBusy(true, 'Changement de lecteur…');
    playProxied(proxied, rawUrl, other);
    return true;
  }

  function engineHls(proxied, rawUrl) {
    var hls = new window.Hls({
      lowLatencyMode: false,
      capLevelToPlayerSize: false,             // ne bride PAS la qualité à la taille du lecteur (plein écran) => 4K possible
      startLevel: -1, autoLevelCapping: -1,    // aucune limite de niveau (meilleure qualité dispo)
      maxBufferLength: BUFFER_TARGET,          // buffer avant visé (s)
      maxMaxBufferLength: 60,                  // plafond dur (réduit)
      backBufferLength: 30,
      liveSyncDurationCount: 6,                // reste un peu en retrait du direct = marge
      liveMaxLatencyDurationCount: 30,
      manifestLoadingMaxRetry: 10, manifestLoadingRetryDelay: 800, manifestLoadingMaxRetryTimeout: 16000,
      levelLoadingMaxRetry: 10, levelLoadingRetryDelay: 800,
      fragLoadingMaxRetry: 15, fragLoadingRetryDelay: 600, fragLoadingMaxRetryTimeout: 20000,
      nudgeMaxRetry: 15, appendErrorMaxRetry: 10
    });
    try {
      hls.on(window.Hls.Events.LEVEL_SWITCHED, function (ev, d) {
        var lv = hls.levels && hls.levels[d.level]; if (!lv) { return; }
        dbg('hls-level', { idx: d.level, w: lv.width, h: lv.height, kbps: Math.round((lv.bitrate || 0) / 1000), n: hls.levels.length });
      });
    } catch (e) {}
    hls.on(window.Hls.Events.ERROR, function (ev, data) {
      if (data) { lastError = 'hls ' + data.type + '/' + data.details + (data.response && data.response.code ? ' (' + data.response.code + ')' : ''); }
      if (data) { dbg('err', { e: 'hls', type: data.type, det: data.details, fatal: !!data.fatal, code: data.response && data.response.code }); }
      if (!data || !data.fatal) { return; }  // non-fatale : hls.js gère/réessaie seul
      var d = (data.details || '') + '';
      // Format non-HLS (on lui a donné du TS brut) => bascule vers mpegts.js.
      if (/ParsingError|IncompatibleCodecs/i.test(d) && switchEngine(proxied, rawUrl, 'hls')) { return; }
      showReconnect();
      if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) { try { hls.startLoad(); } catch (e) {} }
      else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) { try { hls.recoverMediaError(); } catch (e) {} }
      else { hardReconnect(proxied, rawUrl, 'hls'); }
    });
    hls.loadSource(proxied);
    hls.attachMedia(video);
    hls.on(window.Hls.Events.MANIFEST_PARSED, function () { tryPlay(); });
    return { destroy: function () { try { hls.destroy(); } catch (e) {} } };
  }

  function engineTs(proxied, rawUrl) {
    var player = window.mpegts.createPlayer(
      { type: 'mpegts', isLive: true, url: proxied },
      { enableStashBuffer: true, stashInitialSize: 256 * 1024,       // stash modéré = marge réseau sans gonfler la mémoire
        liveBufferLatencyChasing: true, liveBufferLatencyMaxLatency: 6, liveBufferLatencyMinRemain: 0.8,
        autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 12, autoCleanupMinBackwardDuration: 6,
        lazyLoad: false, reuseRedirectedURL: true }
    );
    try {
      player.on(window.mpegts.Events.MEDIA_INFO, function (mi) {
        dbg('mediainfo', { w: mi.width, h: mi.height, vcodec: mi.videoCodec, acodec: mi.audioCodec,
          vkbps: mi.videoDataRate, akbps: mi.audioDataRate, fps: mi.fps, mime: mi.mimeType });
      });
      var lastStat = 0;
      player.on(window.mpegts.Events.STATISTICS_INFO, function (s) {
        var now = Date.now(); if (now - lastStat < 5000) { return; } lastStat = now;
        dbg('mpegts-stat', { speedKbps: Math.round(s.speed), dropped: s.droppedFrames, decoded: s.decodedFrames });
      });
    } catch (e) {}
    player.on(window.mpegts.Events.ERROR, function (type, detail) {
      lastError = 'mpegts ' + type + '/' + detail;
      dbg('err', { e: 'mpegts', type: type, detail: detail });
      // Erreur de média (démux/codec) => le flux est peut-être du HLS : bascule.
      if (type === window.mpegts.ErrorTypes.MEDIA_ERROR && switchEngine(proxied, rawUrl, 'ts')) { return; }
      showReconnect(); hardReconnect(proxied, rawUrl, 'ts');
    });
    player.attachMediaElement(video);
    player.load();
    tryPlay();
    return { destroy: function () { try { player.unload(); player.detachMediaElement(); player.destroy(); } catch (e) {} } };
  }

  function engineNative(proxied, rawUrl, kind) {
    try { video.pause(); } catch (e) {}
    video.src = proxied;
    try { video.load(); } catch (e) {}
    tryPlay(function (e) {
      setPlayerState('Lecture refusée : ' + (e && e.name || e), true);
    });
    return { destroy: function () {}, native: true };
  }

  function tryPlay(onErr) {
    var p = video.play();
    if (p && p['catch']) { p['catch'](function (e) { if (onErr) { onErr(e); } }); }
  }

  var lastError = '';
  function setBusy(on, text) {
    if (on) { addClass($('player'), 'busy'); if (text) { $('player-spin-text').textContent = text; } }
    else { removeClass($('player'), 'busy'); }
  }
  function showReconnect() {
    reconnecting = true;
    setPlayerState('Reconnexion…');
    setBusy(true, 'Reconnexion…');
    removeClass($('player-ui'), 'hidden');
  }
  function clearReconnect() {
    if (reconnecting) { reconnecting = false; reconnectTries = 0; setPlayerState('Lecture'); }
    setBusy(false);
  }

  function hardReconnect(proxied, rawUrl, kind) {
    reconnectTries++;
    if (state.replay && reconnectTries > 2) { nextReplayVariant('bloqué'); return; }
    dbg('reconnect', { kind: kind, tries: reconnectTries, last: lastError });
    // Codec non supporté (code 4) = inutile d'insister (abandon rapide, message clair).
    // Erreur réseau = on reste RÉSILIENT (beaucoup d'essais, pas de régression sur un flux qui marche).
    var unplayable = /code 4|NotSupported/i.test(lastError);
    var cap = unplayable ? 5 : 20;
    if (reconnectTries > cap) {
      setPlayerState(unplayable
        ? 'Chaîne non lisible sur cette TV (format non supporté)'
        : 'Flux interrompu — vérifie la connexion', true);
      setBusy(false);
      return;
    }
    var delay = Math.min(8000, 600 * reconnectTries);
    setTimeout(function () {
      if (state.layer !== 'player' || !hasClass($('player'), 'open')) { return; }
      playProxied(proxied, rawUrl, null);  // relance en natif (prioritaire)
    }, delay);
  }

  // Surveillance : si le temps n'avance plus (cale) alors que le lecteur est ouvert,
  // on affiche « Reconnexion… » et on relance le flux au bout de quelques secondes.
  function startWatchdog(proxied, rawUrl, kind) {
    clearInterval(watchdog);
    lastT = -1; stalledFor = 0;
    watchdog = setInterval(function () {
      if (state.layer !== 'player' && !reconnecting) { return; }
      if (!video || video.paused) { return; }
      var t = video.currentTime;
      if (lastT >= 0 && Math.abs(t - lastT) < 0.02) {
        stalledFor += 1;
        if (stalledFor === 2) { dbg('stall', { kind: kind, at: Math.round(t) }); if (state.replay && !state.replay.started) { setBusy(true, 'Démarrage du replay…'); } else { showReconnect(); } }
        // Un replay met souvent 10-20 s à démarrer côté serveur : on patiente plus avant de relancer.
        var limit = (state.replay && !state.replay.started) ? 30 : 8;
        if (stalledFor >= limit) { stalledFor = 0; hardReconnect(proxied, rawUrl, kind); }
      } else {
        stalledFor = 0; clearReconnect();
      }
      lastT = t;
    }, 1000);
  }

  function openChannel(i, direct) {
    var ch = state.view[i];
    if (!ch) { return; }
    // Chaîne précédente (touche bleue) + historique (enregistré après 5 s de vraie lecture).
    if (state.nowCh && state.nowCh.url !== ch.url) { state.prevCh = state.nowCh; }
    state.nowCh = ch;
    state.histPending = ch;
    clearTimeout(histTimer);
    state.playIndex = i;
    state.layer = 'player';
    state.direct = !!direct;
    state.replay = null;
    removeClass($('player'), 'replay');
    state.epgPend = null;
    epgForChannel(ch);
    closeCtx(true);
    $('player-title').textContent = ch.name + (direct ? '  · TEST DIRECT (sans proxy)' : '');
    updateFavLabel();
    lastError = '';
    state.altTried = false;
    state.hlsTried = false;
    reconnectTries = 0;              // compteur d'essais repart à zéro à chaque chaîne choisie
    setPlayerState('Chargement…');
    setBusy(true, direct ? 'Test direct (sans Mac)…' : 'Chargement du flux…');
    addClass($('player'), 'open');
    $('player').setAttribute('aria-hidden', 'false');
    showPlayerUi();
    // Test « sans Mac » : on vise l'URL brute du flux (http), sans le proxy du Mac.
    var proxied = direct ? ch.url : proxyStream(ch.url);
    playProxied(proxied, ch.url, null);
    clearInterval(statsTimer); statsTimer = setInterval(updateStats, 1000);
    startWatchdog(proxied, ch.url, streamKind(ch.url));
  }

  function zap(delta) {
    if (!state.view.length) { return; }
    var i = (state.playIndex + delta + state.view.length) % state.view.length;
    openChannel(i);
    toast(state.view[i].name);
  }

  function closePlayer() {
    hide($('recents'));
    state.replay = null; removeClass($('player'), 'replay');
    clearInterval(statsTimer); clearTimeout(uiTimer); clearInterval(watchdog);
    reconnecting = false;
    teardownEngine();
    setBusy(false);
    try { video.pause(); } catch (e) {}
    removeClass($('player'), 'open');
    $('player').setAttribute('aria-hidden', 'true');
    closeCtx(true);
    state.layer = 'none';
    // refléter un éventuel changement de favori dans l'écran d'où on vient
    if (state.screen === 'home') { renderHome(); return; }
    if (state.screen === 'search') { renderSearch(); return; }
    renderChannels(); buildBrowseGrid();
    var el = currentEl(); if (el) { addClass(el, 'focused'); }
  }

  // ---------- Menu contextuel ----------
  function openCtx() {
    state.layer = 'ctx';
    updateFavLabel();
    show($('ctx'));
    if (canRestart()) { show($('ctx-restart')); } else { hide($('ctx-restart')); }
    var all = $('ctx-row').getElementsByClassName('ctx-btn'), els = [];
    for (var k = 0; k < all.length; k++) { if (!all[k].hidden) { els.push(all[k]); } }
    state.ctxEls = els;
    state.ctxI = 0;
    focusCtx(0);
    showPlayerUi();
  }
  function closeCtx(silent) {
    hide($('ctx'));
    var els = state.ctxEls || [];
    for (var i = 0; i < els.length; i++) { removeClass(els[i], 'focused'); }
    if (!silent && state.layer === 'ctx') { state.layer = 'player'; showPlayerUi(); }
  }
  function focusCtx(i) {
    var els = state.ctxEls || []; if (!els.length) { return; }
    removeClass(els[state.ctxI], 'focused');
    state.ctxI = Math.max(0, Math.min(els.length - 1, i));
    addClass(els[state.ctxI], 'focused');
  }
  function activateCtx() {
    var el = (state.ctxEls || [])[state.ctxI]; if (!el) { return; }
    var act = el.getAttribute('data-act');
    if (act === 'prev') { closeCtx(true); state.layer = 'player'; zap(-1); }
    else if (act === 'next') { closeCtx(true); state.layer = 'player'; zap(1); }
    else if (act === 'fav') { toggleFav(); }
    else if (act === 'info') { openInfo(); }
    else if (act === 'recents') { closeCtx(true); state.layer = 'player'; openRecents(); }
    else if (act === 'restart') { closeCtx(true); state.layer = 'player'; playFromStart(); }
    else if (act === 'live') { closeCtx(true); state.layer = 'player'; backToLive(); }
  }

  function toggleFav() {
    var ch = currentChannel(); if (!ch) { return; }
    var idx = favIndex(ch.url);
    if (idx === -1) {
      favorites.push({ name: ch.name, url: ch.url, logo: ch.logo, group: ch.group, id: ch.id, num: ch.num });
      toast('Ajouté aux favoris ❤');
    } else {
      favorites.splice(idx, 1);
      toast('Retiré des favoris');
    }
    save(SK.favorites, favorites);
    updateFavLabel();
  }
  function updateFavLabel() {
    var ch = currentChannel(); var on = ch && isFav(ch.url);
    var btn = $('ctx-fav');
    if (on) { addClass(btn, 'is-on'); } else { removeClass(btn, 'is-on'); }
    $('ctx-fav-label').textContent = on ? 'Favori ✓' : 'Favori';
    $('ctx-fav').getElementsByClassName('heart')[0].innerHTML = on ? '&#9829;' : '&#9825;';
    $('player-nowfav').innerHTML = on ? '&#9829; Dans vos favoris' : '';
  }

  // ---------- Infos / diagnostic ----------
  function hisense(fn) { try { return typeof window[fn] === 'function' ? String(window[fn]()) : 'n/a'; } catch (e) { return 'err'; } }
  function diagnostics() {
    var ch = currentChannel();
    return {
      version: VERSION,
      chaine: ch ? ch.name : '—',
      flux: ch ? redact(ch.url) : '—',
      groupe: ch ? ch.group : '—',
      derniereErreur: lastError || '—',
      etatLecteur: $('player-state') ? $('player-state').textContent : '—',
      playlists: sources.length, chaines: state.channels.length, favoris: favorites.length,
      moteur: (window.Hls && window.Hls.isSupported() ? 'hls.js' : '') +
              (window.mpegts && window.mpegts.isSupported() ? (window.Hls ? '+' : '') + 'mpegts.js' : '') ||
              (video && hlsNative() ? 'HLS natif' : 'natif'),
      bufferAvance: (function () {
        try { if (video && video.buffered && video.buffered.length) { return Math.max(0, (video.buffered.end(video.buffered.length - 1) - video.currentTime)).toFixed(1) + ' s'; } } catch (e) {}
        return '—';
      })(),
      hlsNatif: video ? hlsNative() : '?',
      resolution: (function () { var q = quality(); return q.width ? q.width + '×' + q.height : '—'; })(),
      userAgent: navigator.userAgent,
      modele: hisense('Hisense_GetModelName'), firmware: hisense('Hisense_GetFirmWareVersion')
    };
  }
  function fmtLog(e) {
    var d = new Date(e.t), p = function (n) { return (n < 10 ? '0' : '') + n; };
    var s = p(d.getMinutes()) + ':' + p(d.getSeconds()) + ' ' + e.tag;
    for (var k in e) { if (e.hasOwnProperty(k) && k !== 't' && k !== 'tag') { s += ' ' + k + '=' + e[k]; } }
    return s;
  }
  function openInfo() {
    var d = diagnostics(), lines = [];
    // Résumé compact (visible en une photo), puis le journal, puis le reste.
    lines.push('v' + d.version + ' · ' + d.chaine);
    lines.push('moteur : ' + d.moteur + ' · ' + d.resolution + ' · buffer ' + d.bufferAvance);
    lines.push('état : ' + d.etatLecteur + ' · err : ' + d.derniereErreur);
    lines.push('firmware : ' + d.firmware);
    if (state.account) { lines.push('connexions : ' + (state.account.active_cons || '?') + ' / ' + (state.account.max_connections || '?') + ' autorisée(s)'); }
    if (state.replay) {
      var rp = state.replay, off = serverOffsetSec(), cv = rp.variants[rp.vi];
      lines.push('replay : ' + (rp.probing ? 'sondage en cours' : cv ? 'format ' + cv.f + ' ' + cv.tag : 'aucun format') + ' · début ' + rp.at + ' · fuseau ' + ((state.serverInfo && state.serverInfo.timezone) || '?') + ' · décalage ' + (off === null ? '?' : (off / 3600) + ' h'));
      if (rp.probe && rp.probe.length) { lines.push('sondage : ' + rp.probe.join(' | ')); }
    }
    lines.push('');
    lines.push('—— JOURNAL (' + DBG.length + ' evts) ——');
    var important = [], stats = [];
    for (var i = 0; i < DBG.length; i++) { (DBG[i].tag === 'stat' ? stats : important).push(DBG[i]); }
    var show = important.slice(-14).concat(stats.slice(-2));
    show.sort(function (a, b) { return a.t - b.t; });
    for (var j = 0; j < show.length; j++) { lines.push(fmtLog(show[j])); }
    $('modal-title').textContent = 'Infos & journal';
    $('modal-body').textContent = lines.join('\n');
    state.modalReturn = state.layer;
    state.layer = 'modal';
    addClass($('modal'), 'open');
    addClass($('modal-close'), 'focused');
  }
  function closeModal() {
    removeClass($('modal'), 'open'); removeClass($('modal-close'), 'focused');
    state.layer = state.modalReturn === 'ctx' ? 'ctx' : (hasClass($('player'), 'open') ? 'player' : 'none');
    if (state.layer === 'ctx') { show($('ctx')); }
  }

  // ---------- Setup / réglages ----------
  function openSetup(mode) {
    clearAllFocus();
    state.screen = 'setup';
    state.editing = false;
    state.setupMode = 'xtream';
    showOnly('setup');
    var manage = (mode === 'manage');
    $('setup-title').textContent = manage ? 'Playlists & réglages' : 'Ajouter une playlist';
    if (sources.length) { show($('setup-cancel')); } else { hide($('setup-cancel')); }
    setSetupMode('xtream');
    renderSources();
    renderQuality();
    renderSubBox();
    if ($('setup-tips')) { $('setup-tips').innerHTML = tipsHtml(); }
    if ($('home-name-input')) { $('home-name-input').value = load(SK.welcome, '') || ''; }
    $('setup-msg').textContent = '';
    buildSetupGrid();
    // focus premier segment
    focus(0, 0);
  }

  function setSetupMode(mode) {
    state.setupMode = mode;
    var segs = $('setup-mode').getElementsByClassName('seg-item');
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].getAttribute('data-mode') === mode) { addClass(segs[i], 'active'); } else { removeClass(segs[i], 'active'); }
    }
    if (mode === 'xtream') { show($('fields-xtream')); hide($('fields-m3u')); }
    else { hide($('fields-xtream')); show($('fields-m3u')); }
  }

  function renderSources() {
    var box = $('sources-list');
    if (!sources.length) { box.innerHTML = ''; return; }
    var html = '<div style="font-size:2rem;color:#9a9aa2;margin:1rem 0 1.4rem">Playlists enregistrées</div>';
    for (var i = 0; i < sources.length; i++) {
      var s = sources[i];
      // Sécurité : jamais d'identifiants en clair à l'écran (URL m3u et user Xtream masqués).
      var detail = s.type === 'm3u' ? redact(s.url) : (s.host + ' · ••••');
      html += '<div class="source-item"><div><div class="src-name">' + esc(s.name || ('Playlist ' + (i + 1))) +
        '</div><div class="src-detail">' + esc(detail) + '</div></div>' +
        '<div class="src-del focusable" data-del="' + i + '">Supprimer</div></div>';
    }
    box.innerHTML = html;
  }

  function buildSetupGrid() {
    var grid = [];
    grid.push([].slice.call($('setup-mode').getElementsByClassName('seg-item')));
    var fields = state.setupMode === 'xtream' ? $('fields-xtream') : $('fields-m3u');
    var inputs = fields.getElementsByClassName('inp');
    for (var i = 0; i < inputs.length; i++) { grid.push([inputs[i]]); }
    var actions = [$('setup-save')];
    if (!$('setup-cancel').hidden) { actions.push($('setup-cancel')); }
    grid.push(actions);
    grid.push([].slice.call($('quality-mode').getElementsByClassName('seg-item')));
    if ($('home-name-input')) { grid.push([$('home-name-input')]); }
    var dels = [].slice.call($('sources-list').getElementsByClassName('src-del'));
    for (var k = 0; k < dels.length; k++) { grid.push([dels[k]]); }
    if ($('key-test')) { grid.push([$('speed-test'), $('key-test'), $('epg-test'), $('yt-test')]); }
    if ($('setup-tips')) { grid.push([$('setup-tips')]); }   // astuces : focusable pour pouvoir y défiler
    state.grid = grid;
  }

  function startEdit(input) {
    state.editing = true;
    addClass(input, 'editing');
    try { input.focus(); var v = input.value; input.value = ''; input.value = v; } catch (e) {}
  }
  function stopEdit(input) {
    state.editing = false;
    removeClass(input, 'editing');
    try { input.blur(); } catch (e) {}
    if (input && input.id === 'home-name-input') {
      save(SK.welcome, (input.value || '').replace(/^\s+|\s+$/g, ''));
      toast('Nom d’accueil enregistré');
    }
  }

  function testNoMac() {
    var ch = null;
    for (var i = 0; i < state.channels.length; i++) { if ((state.channels[i].ptype || 'live') === 'live') { ch = state.channels[i]; break; } }
    if (!ch) { ch = state.channels[0]; }
    if (!ch) { setMsg('Ajoute d’abord une playlist pour tester.', 'error'); return; }
    state.screen = 'browse';           // pour que le lecteur se referme proprement sur browse
    showOnly('browse');
    renderMenu(); renderGroups(); renderChannels(); buildBrowseGrid();
    state.view = [ch];
    openChannel(0, true);
  }
  function setConn(c) {
    save(SK.conn, c);
    var segs = $('conn-mode').getElementsByClassName('seg-item');
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].getAttribute('data-c') === c) { addClass(segs[i], 'active'); } else { removeClass(segs[i], 'active'); }
    }
    toast(c === 'direct' ? 'Connexion directe (sans Mac)' : 'Connexion via le Mac');
  }
  function renderConn() {
    var c = load(SK.conn, 'direct');
    var segs = $('conn-mode').getElementsByClassName('seg-item');
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].getAttribute('data-c') === c) { addClass(segs[i], 'active'); } else { removeClass(segs[i], 'active'); }
    }
  }
  function setQuality(q) {
    save(SK.quality, q);
    var segs = $('quality-mode').getElementsByClassName('seg-item');
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].getAttribute('data-q') === q) { addClass(segs[i], 'active'); } else { removeClass(segs[i], 'active'); }
    }
    toast(q === 'max' ? 'Qualité max (lecteur natif)' : 'Lecture fluide (auto)');
  }
  function renderQuality() { setQualityActiveOnly(load(SK.quality, 'auto')); }
  function setQualityActiveOnly(q) {
    var segs = $('quality-mode').getElementsByClassName('seg-item');
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].getAttribute('data-q') === q) { addClass(segs[i], 'active'); } else { removeClass(segs[i], 'active'); }
    }
  }

  function activateSetup() {
    var el = currentEl(); if (!el) { return; }
    if (el.hasAttribute('data-q')) {
      setQuality(el.getAttribute('data-q'));
    } else if (el.hasAttribute('data-c')) {
      setConn(el.getAttribute('data-c'));
    } else if (hasClass(el, 'seg-item')) {
      setSetupMode(el.getAttribute('data-mode')); buildSetupGrid(); focus(0, state.c);
    } else if (hasClass(el, 'inp')) {
      startEdit(el);
    } else if (el.id === 'speed-test') {
      openSpeed();
    } else if (el.id === 'epg-test') {
      checkProvider();
    } else if (el.id === 'yt-test') {
      openYt();
    } else if (el.id === 'key-test') {
      openKeyTest();
    } else if (el.id === 'test-nomac') {
      testNoMac();
    } else if (el.id === 'setup-save') {
      saveSource();
    } else if (el.id === 'setup-cancel') {
      cancelSetup();
    } else if (hasClass(el, 'src-del')) {
      deleteSource(+el.getAttribute('data-del'));
    }
  }

  function val(id) { var e = $(id); return e ? e.value.replace(/^\s+|\s+$/g, '') : ''; }

  function saveSource() {
    var src;
    if (state.setupMode === 'xtream') {
      var host = val('x-host'), user = val('x-user'), pass = val('x-pass');
      if (!host || !user || !pass) { return setMsg('Renseigne serveur, identifiant et mot de passe.', 'error'); }
      src = { type: 'xtream', name: val('x-name') || host, host: host, user: user, pass: pass };
    } else {
      var url = val('m-url');
      if (!url) { return setMsg('Renseigne l’URL M3U.', 'error'); }
      if (!/^https?:\/\//i.test(url)) { url = 'http://' + url; }
      src = { type: 'm3u', name: val('m-name') || 'Playlist M3U', url: url };
    }
    setMsg('Vérification de la playlist…', '');
    xhrText(proxyM3U(sourceToUrl(src)), function (err, text) {
      if (err) { return setMsg('Échec : ' + err.message, 'error'); }
      var chans = parseM3U(text);
      if (!chans.length) { return setMsg('Playlist vide ou invalide (aucune chaîne trouvée).', 'error'); }
      sources.push(src); save(SK.sources, sources);
      // vider les champs
      var ids = ['x-name', 'x-host', 'x-user', 'x-pass', 'm-name', 'm-url'];
      for (var i = 0; i < ids.length; i++) { if ($(ids[i])) { $(ids[i]).value = ''; } }
      setMsg(chans.length + ' chaînes trouvées. Playlist ajoutée ✓', 'ok');
      loadAccountInfo();
      loadAllChannels(function () { state.group = 'Tous'; selectTab('home'); });
    });
  }

  function cancelSetup() {
    if (!sources.length) { return; }
    state.tab = 'live'; selectTab('live');
  }

  function deleteSource(i) {
    if (i < 0 || i >= sources.length) { return; }
    sources.splice(i, 1); save(SK.sources, sources);
    renderSources(); buildSetupGrid();
    setMsg('Playlist supprimée.', 'ok');
    loadAllChannels(function () { if (!sources.length) { openSetup('add'); } else { buildSetupGrid(); focus(0, 0); } });
  }

  function setMsg(text, kind) {
    var el = $('setup-msg'); el.textContent = text;
    el.className = 'setup-msg' + (kind ? ' ' + kind : '');
  }

  // ---------- Toast / loading ----------
  var toastTimer;
  function toast(text) {
    var el = $('toast'); el.textContent = text; show(el);
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { hide(el); }, 2200);
  }
  function showLoading(text) { $('loading-text').textContent = text || 'Chargement…'; show($('loading')); }
  function hideLoading() { hide($('loading')); }

  // ---------- Clavier / télécommande ----------
  function keyCode(e) { return e.keyCode || e.which || KEY_NAMES[e.key] || 0; }

  function onKey(e) {
    var k = keyCode(e), handled = true;

    // Édition d'un champ : on laisse le clavier natif, on n'intercepte que Entrée/Retour.
    if (state.editing) {
      var input = currentEl();
      if (is(k, KEY.OK)) { stopEdit(input); }
      else if (is(k, KEY.BACK)) { stopEdit(input); }
      else { handled = false; }
      if (handled) { e.preventDefault(); e.stopPropagation(); }
      return;
    }

    // Testeur de touches (Réglages) : affiche le code de chaque touche ; Retour ×2 pour fermer.
    if (state.layer === 'keytest') { keyTestPress(k, e); e.preventDefault(); e.stopPropagation(); return; }
    if (state.layer === 'yt') { ytKey(k); e.preventDefault(); e.stopPropagation(); return; }
    if (state.layer === 'speed') {
      if (is(k, KEY.LEFT) || is(k, KEY.RIGHT)) { focusSpeedBtn(is(k, KEY.LEFT) ? 0 : 1); }
      else if (is(k, KEY.OK)) { if (state.speedBtn === 0) { runSpeed(); } else { closeSpeed(); } }
      else if (is(k, KEY.BACK)) { closeSpeed(); }
      e.preventDefault(); e.stopPropagation(); return;
    }

    // Raccourcis globaux (hors modale) : verte = dernières chaînes, bleue / 0 = chaîne précédente.
    if (state.layer !== 'modal') {
      if (is(k, KEY.GREEN) || is(k, KEY.GUIDE)) {
        if (state.layer === 'recents') { closeRecents(false); }
        else { if (state.layer === 'ctx') { closeCtx(true); state.layer = 'player'; } openRecents(); }
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (is(k, KEY.BLUE) || (is(k, KEY.ZERO) && state.screen !== 'search')) {
        goPrevious(); e.preventDefault(); e.stopPropagation(); return;
      }
    }

    if (state.layer === 'modal') {
      if (is(k, KEY.BACK) || is(k, KEY.OK)) { closeModal(); } else { handled = false; }
    } else if (state.layer === 'recents') {
      if (is(k, KEY.LEFT)) { focusRecents(state.recentsI - 1); }
      else if (is(k, KEY.RIGHT)) { focusRecents(state.recentsI + 1); }
      else if (is(k, KEY.OK)) { activateRecents(); }
      else if (is(k, KEY.BACK) || is(k, KEY.UP)) { closeRecents(false); }
      else if (is(k, KEY.CHUP) || is(k, KEY.CHDOWN)) { closeRecents(false); if (state.layer === 'player') { zap(is(k, KEY.CHUP) ? 1 : -1); } }
      else { handled = false; }
    } else if (state.layer === 'ctx') {
      if (is(k, KEY.LEFT)) { focusCtx(state.ctxI - 1); }
      else if (is(k, KEY.RIGHT)) { focusCtx(state.ctxI + 1); }
      else if (is(k, KEY.OK)) { activateCtx(); }
      else if (is(k, KEY.BACK) || is(k, KEY.DOWN) || is(k, KEY.MENU)) { closeCtx(false); }
      else if (is(k, KEY.FAV)) { toggleFav(); }
      else if (is(k, KEY.CHUP) || is(k, KEY.CHDOWN)) { closeCtx(true); state.layer = 'player'; zap(is(k, KEY.CHUP) ? 1 : -1); }
      else { handled = false; }
    } else if (state.layer === 'player') {
      if ((is(k, KEY.BACK) || is(k, KEY.STOP)) && state.replay) { backToLive(); }
      else if (is(k, KEY.BACK) || is(k, KEY.STOP)) { closePlayer(); }
      else if (is(k, KEY.OK) || is(k, KEY.MENU)) { openCtx(); }
      else if (is(k, KEY.FAV)) { toggleFav(); showPlayerUi(); }
      else if (is(k, KEY.UP)) { goPrevious(); }
      else if (is(k, KEY.DOWN)) { openRecents(); }
      else if (is(k, KEY.LEFT) || is(k, KEY.RW) || is(k, KEY.CHDOWN)) { zap(-1); }
      else if (is(k, KEY.RIGHT) || is(k, KEY.FF) || is(k, KEY.CHUP)) { zap(1); }
      else if (is(k, KEY.RED)) { toggleFav(); }
      else if (is(k, KEY.PLAYPAUSE)) { if (video.paused) { video.play(); } else { video.pause(); } showPlayerUi(); }
      else { handled = false; }
    } else if (state.screen === 'setup') {
      if (is(k, KEY.LEFT)) { move(0, -1); }
      else if (is(k, KEY.RIGHT)) { move(0, 1); }
      else if (is(k, KEY.UP)) { move(-1, 0); }
      else if (is(k, KEY.DOWN)) { move(1, 0); }
      else if (is(k, KEY.OK)) { activateSetup(); }
      else if (is(k, KEY.BACK)) { if (!$('setup-cancel').hidden) { cancelSetup(); } }
      else { handled = false; }
    } else if (state.screen === 'home') {
      if (is(k, KEY.LEFT)) { move(0, -1); }
      else if (is(k, KEY.RIGHT)) { move(0, 1); }
      else if (is(k, KEY.UP)) { move(-1, 0); }
      else if (is(k, KEY.DOWN)) { move(1, 0); }
      else if (is(k, KEY.OK)) { activateHome(); }
      else if (is(k, KEY.BACK)) { try { window.close(); } catch (e) {} }
      else { handled = false; }
    } else if (state.screen === 'search') {
      if (is(k, KEY.LEFT)) { move(0, -1); }
      else if (is(k, KEY.RIGHT)) { move(0, 1); }
      else if (is(k, KEY.UP)) { move(-1, 0); }
      else if (is(k, KEY.DOWN)) { move(1, 0); }
      else if (is(k, KEY.OK)) { activateSearch(); }
      else if (is(k, KEY.BACK)) { if (state.r === 0) { selectTab('home'); } else { focus(0, TABS.indexOf('search')); } }
      else { handled = false; }
    } else { // browse
      if (is(k, KEY.LEFT)) { move(0, -1); }
      else if (is(k, KEY.RIGHT)) { move(0, 1); }
      else if (is(k, KEY.UP)) { move(-1, 0); }
      else if (is(k, KEY.DOWN)) { move(1, 0); }
      else if (is(k, KEY.OK)) { activateBrowse(); }
      else if (is(k, KEY.BACK)) { backBrowse(); }
      else { handled = false; }
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
    else { dbg('key', { code: k, key: e.key || '' }); }
  }

  // Pointeur (mode curseur de certaines télécommandes VIDAA).
  function onClick(e) {
    var el = e.target;
    while (el && el !== document.body && !hasClass(el, 'focusable')) { el = el.parentNode; }
    if (!el || el === document.body) { return; }
    if (state.layer === 'modal') { closeModal(); return; }
    if (state.layer === 'recents') {
      var rc = $('recents-row').getElementsByClassName('rec-card');
      for (var ri = 0; ri < rc.length; ri++) { if (rc[ri] === el) { focusRecents(ri); activateRecents(); return; } }
      return;
    }
    if (state.layer === 'ctx') {
      var cs = state.ctxEls || [];
      for (var i = 0; i < cs.length; i++) { if (cs[i] === el) { focusCtx(i); activateCtx(); return; } }
    }
    for (var r = 0; r < state.grid.length; r++) {
      var c = state.grid[r].indexOf(el);
      if (c !== -1) {
        focus(r, c);
        if (state.screen === 'setup') { activateSetup(); } else { activateBrowse(); }
        return;
      }
    }
  }

  // ---------- Horloge ----------
  function tick() { var d = new Date(), h = d.getHours(), m = d.getMinutes(); $('clock').textContent = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }

  // ---------- Démarrage ----------
  function init() {
    $('version').textContent = 'v' + VERSION;
    // Demande un stockage persistant (empêche l'éviction du localStorage sur certaines TV).
    try { if (navigator.storage && navigator.storage.persist) { navigator.storage.persist(); } } catch (e) {}
    video = $('video');
    video.addEventListener('playing', function () {
      clearReconnect(); setBusy(false); setPlayerState('Lecture');
      if (state.layer === 'player') { showPlayerUi(); }
      if (state.replay && state.replay.variants.length && !state.replay.started) {
        var rv = state.replay.variants[state.replay.vi];
        state.replay.started = true;
        save(SK.replayFmt, rv.f + '|' + rv.tag);              // la prochaine fois, ce format d'abord
        dbg('replay-ok', { f: rv.f, cas: rv.tag });
        markReplay(state.replay.sid, true);
        setPlayerState('Replay depuis ' + hm(state.replay.prog.start));
      }
      if (state.histPending) {
        var c = state.histPending; state.histPending = null;
        clearTimeout(histTimer);
        histTimer = setTimeout(function () { if (state.nowCh === c && hasClass($('player'), 'open')) { recordHistory(c); } }, 5000);
      }
    });
    video.addEventListener('pause', function () { if (state.layer === 'player' && !reconnecting) { setPlayerState('Pause'); showPlayerUi(); } });
    video.addEventListener('waiting', function () { if (!reconnecting) { setBusy(true, 'Mise en mémoire tampon…'); setPlayerState('Mise en mémoire tampon…'); } });
    video.addEventListener('canplay', function () { if (!reconnecting) { setBusy(false); } });
    video.addEventListener('error', function () {
      if (!hasClass($('player'), 'open')) { return; }
      var er = video.error;
      lastError = 'video code ' + (er ? er.code : '?');
      // En lecture native : si un moteur MSE peut prendre le relais (ex. mode Max
      // où le natif ne décode pas ce flux), on bascule une fois ; sinon on relance.
      dbg('err', { e: 'native', code: er ? er.code : '?' });
      if (state.replay) { nextReplayVariant('code ' + (er ? er.code : '?')); return; }
      var ch = currentChannel();
      if (!ch) { setPlayerState('Erreur vidéo' + (er ? ' (code ' + er.code + ')' : ''), true); return; }
      // Code 4 = format/codec refusé par le lecteur natif. Secours : tenter la variante
      // HLS (.m3u8), parfois lisible là où le TS brut échoue. Une seule fois par chaîne.
      if (er && er.code === 4 && !state.hlsTried) {
        var h = hlsVariant(state.replay ? state.replay.url : ch.url);
        if (h) { state.hlsTried = true; dbg('rescue-hls', {}); showReconnect(); setBusy(true, 'Essai qualité HLS…'); playProxied(h, h, null); return; }
      }
      // Sinon : on relance en natif (les moteurs MSE ne peuvent pas récupérer un flux http sur page https).
      var base = state.replay ? state.replay.url : ch.url;
      showReconnect(); hardReconnect(proxyStream(base), base, null);
    });
    video.addEventListener('ended', function () {
      if (state.replay && hasClass($('player'), 'open')) { toast('Fin du replay : retour au direct'); backToLive(); }
    });

    renderMenu();
    state.group = load(SK.lastGroup, 'Tous');
    tick(); setInterval(tick, 5000);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('click', onClick, false);

    if (!sources.length) {
      openSetup('add');
    } else {
      loadAllChannels(function () { selectTab('home'); });
      loadAccountInfo();
    }
  }

  // Accès lecture seule pour les tests.
  window.MyIPTV = {
    version: VERSION,
    logs: function () { return DBG.slice(); },
    ytErr: function (c) { ytRecover(c || 5); },   // test : simule une erreur du lecteur YouTube
    state: function () {
      var el = currentEl();
      return {
        screen: state.screen, layer: state.layer, tab: state.tab, group: state.group,
        row: state.r, col: state.c, editing: state.editing,
        channels: state.channels.length, view: state.view.length, favorites: favorites.length,
        sources: sources.length, playIndex: state.playIndex,
        focusedText: el ? (el.textContent || el.value || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '').slice(0, 60) : null,
        current: currentChannel() ? currentChannel().name : null,
        video: video ? { paused: video.paused, time: video.currentTime, readyState: video.readyState, quality: quality() } : null
      };
    },
    diagnostics: diagnostics,
    account: function () { return state.account; },
    _parse: parseM3U,
    _credsFromM3U: xtreamCredsFromM3U,
    _setAccount: function (u) { state.account = u; if (state.screen === 'home') { renderSubCards($('home-sub'), true); } if (state.screen === 'setup') { renderSubBox(); } }
  };

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', init); } else { init(); }
})();
