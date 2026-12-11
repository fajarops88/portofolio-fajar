/*
 * api.js — klien REST untuk backend Google Apps Script (dipakai index, bayar, admin)
 * - POST dengan Content-Type text/plain → tidak memicu preflight CORS
 * - permintaan baca yang identik digabung (dedupe in-flight)
 * - bila respons membawa nq > 0, antrean notifikasi dikosongkan lewat pub.drain (sekali, ditunda 1,2 dtk)
 * - swr(): tampilkan data tersimpan dulu, lalu perbarui dari server (stale-while-revalidate)
 * v2.0.0 (gas-scale-turbo2) — khusus panggilan ber-token (dashboard admin):
 * - PENGGABUNG: aksi BACA yang dipanggil pada tik yang sama dikirim sebagai 1 'batch' (maks. 10)
 * - ULANG OTOMATIS: aksi BACA diulang 2× bila jaringan putus / batas waktu / server SIBUK. Aksi TULIS tidak pernah diulang.
 * - CACHE BACA: jawaban disimpan di memori tab (+ sessionStorage, hilang saat tab ditutup / keluar)
 *     ≤ 30 dtk  → dipakai langsung tanpa server
 *     ≤ 15 mnt  → ditampilkan dulu lalu disegarkan diam-diam, HANYA bila pemanggil memberi opsi.segar(fn) atau datanya
 *                 hanya berubah lewat dashboard ini (konten, profil, pengaturan, SKP)
 *     setelah ada aksi TULIS → semua cache wajib diambil ulang (kecuali hasil opsi.sesudah)
 * - opsi.sesudah = [[aksi, data], …] pada aksi tulis: server menjalankan bacaan itu di eksekusi yang sama
 */
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var URL_API = CFG.API_URL || '';
  var inflight = {};
  var drainTimer = null;

  /* ---------- v2.0.0: daftar aksi ---------- */
  var BACA = {};      // boleh digabung dalam 'batch' & diulang otomatis (sama dengan BOLEH_BATCH di server)
  ('adm.beranda profil.get konten.list pesan.list pengaturan.get keamanan.info klien.list tagihan.list tagihan.menunggu notif.config ' +
   'wa.blastDaftar crm.stats crm.list sistem.status auth.me testimoni.masuk skp.list ai.status auth.gerbang konten.detail ekin.rekap ' +
   'stat.laporan notif.antrean tagihan.riwayat crm.detail ai.list ai.katalog dok.info dok.riwayat dok.susun cv.info dok.webinar').split(' ').forEach(function (a) { BACA[a] = 1; });
  // jawaban yang disimpan di browser. 2 = data hanya berubah lewat dashboard ini → boleh ditampilkan basi sambil disegarkan
  var SIMPAN = { 'adm.beranda': 1, 'pesan.list': 1, 'testimoni.masuk': 1, 'klien.list': 1, 'tagihan.list': 1, 'tagihan.menunggu': 1,
    'tagihan.riwayat': 1, 'crm.stats': 1, 'crm.list': 1, 'crm.detail': 1, 'ekin.rekap': 1, 'stat.laporan': 1,
    'profil.get': 2, 'konten.list': 2, 'konten.detail': 2, 'pengaturan.get': 2, 'skp.list': 2, 'dok.info': 2, 'dok.riwayat': 2, 'dok.webinar': 2 };
  // aksi yang tidak mengubah data (tidak membuat cache wajib diambil ulang)
  var NETRAL = { batch: 1, 'pub.track': 1, 'pub.drain': 1, 'pub.content': 1, 'pub.artikel': 1, 'pub.testiInfo': 1, 'ai.bantu': 1, 'ai.tes': 1, 'ai.model': 1, 'ai.uji': 1,
    'wa.perangkat': 1, 'wa.tes': 1, 'email.tes': 1, 'wa.validasi': 1, 'wa.sasaran': 1, 'sertifikat.pdf': 1, 'tagihan.kwitansi': 1, 'tagihan.calon': 1,
    'reminder.pratinjau': 1, 'crm.ekspor': 1, 'migrasi.pindai': 1, 'klien.tagihanSaya': 1, 'klien.kwitansi': 1, 'kwitansi.verify': 1,
    'dok.unduh': 1, 'dok.rapikan': 1, 'dok.draf': 1, 'cv.unduh': 1, 'sertifikat.baca': 1, 'dok.materi.lihat': 1, 'dok.muat': 1 };   // v2.6.0: + dok.muat
  var TOLAK_BATCH = {};                 // server lama menolak aksi ini di batch → kirim sendiri
  var SEGAR = 30000, MAKS = 15 * 60000, ULANG = [600, 1300];
  var C = {}, epoch = 0, antre = null;
  var hitung = { post: 0, batch: 0, cacheKlien: 0 };

  function simpan(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function baca(k) { try { var s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function hapus(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function devId() {
    var d = null;
    try { d = localStorage.getItem('pf_dev'); } catch (e) {}
    if (!d) {
      d = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { localStorage.setItem('pf_dev', d); } catch (e) {}
    }
    return d;
  }
  function perangkat() {
    var w = Math.min(window.innerWidth || 1024, screen.width || 1024);
    return w < 640 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop';
  }
  function siap() { return URL_API && URL_API.indexOf('GANTI_') === -1; }
  function jeda(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function hashTeks(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h; }
  /** kunci cache = aksi + data (tanpa _fresh). Urutan properti data harus sama dengan pemanggilnya. */
  function kunciC(aksi, data) {
    var d = {};
    Object.keys(data || {}).forEach(function (k) { if (k !== '_fresh' && k !== '_sesudah') d[k] = data[k]; });
    return aksi + '|' + JSON.stringify(d);
  }

  function jadwalDrain() {
    if (drainTimer) return;
    drainTimer = setTimeout(function () { drainTimer = null; post('pub.drain', {}, { senyap: true }); }, 1200);
  }

  /* ---------- kirim 1 permintaan (tanpa cache), dengan ulang otomatis untuk aksi BACA ---------- */
  function kirimLangsung(action, data, opsi, coba) {
    coba = coba || 0;
    var body = JSON.stringify({ action: action, data: data || {}, token: opsi.token || undefined });
    var kunci = opsi.tanpaDedupe ? null : action + '|' + body;
    if (!coba && kunci && inflight[kunci]) return inflight[kunci];
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, opsi.timeout || 45000) : null;
    var bolehUlang = (BACA[action] || action === 'batch') && !opsi.tanpaUlang;
    hitung.post++;
    var p = fetch(URL_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body, redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.nq > 0 && action !== 'pub.drain') jadwalDrain(); return j || { ok: false, message: 'Respons kosong.' }; })
      .catch(function (e) {
        var batal = e && e.name === 'AbortError';
        return { ok: false, code: batal ? 'TIMEOUT' : 'JARINGAN', message: batal ? 'Server terlalu lama merespons. Coba lagi.' : 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.' };
      })
      .then(function (j) {
        if (t) clearTimeout(t);
        if (bolehUlang && coba < ULANG.length && !j.ok && /^(JARINGAN|TIMEOUT|SIBUK)$/.test(j.code || '')) {
          return jeda(ULANG[coba]).then(function () { return kirimLangsung(action, data, opsi, coba + 1); });
        }
        return j;
      });
    if (!coba && kunci) { inflight[kunci] = p; p.then(function () { delete inflight[kunci]; }); }
    return p;
  }

  /* ---------- penggabung: semua BACA ber-token pada tik yang sama → 1 'batch' ---------- */
  function lewatAntrean(action, data, opsi) {
    return new Promise(function (ok) {
      if (!antre) { antre = []; setTimeout(kirimAntrean, 0); }
      antre.push({ a: action, d: data, o: opsi, ok: ok });
    });
  }
  function kirimAntrean() {
    var q = antre; antre = null;
    var grup = {};
    q.forEach(function (j) { (grup[j.o.token] = grup[j.o.token] || []).push(j); });
    Object.keys(grup).forEach(function (tk) {
      var semua = grup[tk], unik = {}, daftar = [];
      semua.forEach(function (j) { var k = j.a + '|' + JSON.stringify(j.d); if (!unik[k]) { unik[k] = []; daftar.push({ k: k, j: j }); } unik[k].push(j); });
      while (daftar.length) {
        var paket = daftar.splice(0, 10);
        (function (paket) {
          var selesai = function (x, i) { unik[paket[i].k].forEach(function (j) { j.ok(x); }); };
          if (paket.length === 1) { var j0 = paket[0].j; kirimLangsung(j0.a, j0.d, j0.o).then(function (x) { selesai(x, 0); }); return; }
          hitung.batch++;
          kirimLangsung('batch', { calls: paket.map(function (p) { return { action: p.j.a, data: p.j.d }; }) }, { token: paket[0].j.o.token, timeout: 60000 }).then(function (r) {
            var hasil = r && r.ok && r.data && r.data.hasil;
            paket.forEach(function (p, i) {
              var x = hasil ? hasil[i] : r;
              if (x && x.code === 'NO_BATCH') { TOLAK_BATCH[p.j.a] = 1; return kirimLangsung(p.j.a, p.j.d, p.j.o).then(function (y) { selesai(y, i); }); }
              if (x && r.nq && !x.nq) x.nq = r.nq;
              selesai(x || { ok: false, code: 'SERVER', message: 'Respons batch tidak lengkap.' }, i);
            });
          });
        })(paket);
      }
    });
  }
  function kirim(action, data, opsi) {
    if (opsi.token && BACA[action] && !TOLAK_BATCH[action] && !opsi.tanpaGabung) return lewatAntrean(action, data, opsi);
    return kirimLangsung(action, data, opsi);
  }

  /* ---------- cache baca ---------- */
  function taruh(k, j, tulis) {
    var s = JSON.stringify(j);
    C[k] = { s: s, h: hashTeks(s), t: Date.now(), tulis: !!tulis };
    simpanSesi();
  }
  function ambilC(e) { var j = JSON.parse(e.s); j.cached = 'klien'; return j; }
  function revalidasi(action, data, opsi, k) {
    var ep = epoch, ik = 'rv|' + k;
    if (inflight[ik]) return;
    inflight[ik] = kirim(action, data, { token: opsi.token, senyap: true }).then(function (j) {
      delete inflight[ik];
      if (!j || !j.ok || ep !== epoch) return;
      var lama = C[k], s = JSON.stringify(j);
      taruh(k, j, false);
      if (lama && lama.h !== hashTeks(s) && typeof opsi.segar === 'function') { try { opsi.segar(JSON.parse(s)); } catch (e) { console.error(e); } }
    });
  }
  function setelahTulis(opsi, j) {
    epoch++;
    Object.keys(C).forEach(function (k) { C[k].tulis = true; });
    (opsi.sesudah || []).forEach(function (q, i) {
      var x = j && j.sesudah && j.sesudah[i];
      if (x && x.ok && SIMPAN[q[0]]) taruh(kunciC(q[0], q[1] || {}), x, false);
    });
    simpanSesi();
  }
  var tSesi = null, sesiAktif = false;
  /** tulis cache ke sessionStorage tab ini (maks. 40 entri / 1,5 MB; entri yang wajib diambil ulang tidak disimpan) */
  function tulisSesi() {
    clearTimeout(tSesi); tSesi = null;
    if (!sesiAktif) return;
    try {
      var o = {}, total = 0, n = 0;
      Object.keys(C).sort(function (a, b) { return C[b].t - C[a].t; }).forEach(function (k) {
        var e = C[k]; if (e.tulis || e.s.length > 400000 || total + e.s.length > 1500000 || n >= 40) return;
        o[k] = e; total += e.s.length; n++;
      });
      sessionStorage.setItem('pf_swr', JSON.stringify(o));
    } catch (e) {}
  }
  function simpanSesi() { sesiAktif = true; if (!tSesi) tSesi = setTimeout(tulisSesi, 800); }   // throttle: paling lambat 0,8 dtk
  window.addEventListener('pagehide', tulisSesi);                                              // F5 / tutup tab: simpan seketika
  /** dipanggil admin.js saat sesi tersimpan dipakai (F5): isi cache dari sessionStorage tab ini */
  function pulihkan() { try { var o = JSON.parse(sessionStorage.getItem('pf_swr') || '{}'); Object.keys(o).forEach(function (k) { if (!C[k]) C[k] = o[k]; }); } catch (e) {} }
  /** keluar / ganti akun: buang semua cache data */
  function bersihkan() { C = {}; epoch++; clearTimeout(tSesi); tSesi = null; sesiAktif = false; try { sessionStorage.removeItem('pf_swr'); } catch (e) {} }

  /** post(action, data, {token, timeout, senyap, tanpaDedupe, segar(fn), sesudah, paksa}) → Promise<{ok,data,message,code}> (tidak pernah reject) */
  function post(action, data, opsi) {
    opsi = opsi || {};
    if (!siap()) return Promise.resolve({ ok: false, code: 'CONFIG', message: 'URL API belum diisi di config.js.' });
    data = data || {};
    var jenis = opsi.token ? SIMPAN[action] : 0, k = jenis ? kunciC(action, data) : null;
    if (jenis) {
      var e = C[k], paksa = opsi.paksa || data._fresh;
      if (e && !paksa && !e.tulis) {
        var umur = Date.now() - e.t;
        if (umur <= SEGAR) { hitung.cacheKlien++; return Promise.resolve(ambilC(e)); }
        if (umur <= MAKS && (opsi.segar || jenis === 2)) { hitung.cacheKlien++; revalidasi(action, data, opsi, k); return Promise.resolve(ambilC(e)); }
      }
    }
    var kirimData = data;
    if (opsi.sesudah && opsi.sesudah.length) { kirimData = {}; Object.keys(data).forEach(function (x) { kirimData[x] = data[x]; }); kirimData._sesudah = opsi.sesudah; }
    var ep = epoch;
    return kirim(action, kirimData, opsi).then(function (j) {
      if (jenis && j && j.ok) taruh(k, j, ep !== epoch);       // jawaban yang dimulai sebelum ada tulis → tetap wajib diambil ulang
      else if (!BACA[action] && !NETRAL[action] && opsi.token !== undefined) setelahTulis(opsi, j);
      else if (!BACA[action] && !NETRAL[action] && /^auth\.(google|darurat)$/.test(action)) setelahTulis(opsi, j);
      return j;
    });
  }

  /** ambil lebih dulu (jawaban masuk cache, tidak ditampilkan). daftar = [[aksi, data], …] */
  function prefetch(daftar, token) {
    (daftar || []).forEach(function (x) {
      var k = kunciC(x[0], x[1] || {}), e = C[k];
      if (!SIMPAN[x[0]] || (e && !e.tulis && Date.now() - e.t <= SEGAR)) return;
      post(x[0], x[1] || {}, { token: token, senyap: true });
    });
  }
  /** bangunkan Apps Script lebih awal (tanpa data, maks. 1×/4 menit per lingkup) */
  function hangatkan(lingkup) {
    if (!siap()) return;
    try {
      var k = 'warm_' + lingkup, t = +sessionStorage.getItem(k) || 0;
      if (Date.now() - t < 240000) return;
      sessionStorage.setItem(k, String(Date.now()));
      fetch(URL_API + '?w=' + encodeURIComponent(lingkup), { mode: 'no-cors' }).catch(function () {});
    } catch (e) {}
  }

  /** GET sederhana (tanpa preflight) — dipakai untuk konten publik & verifikasi kwitansi */
  function get(params) {
    if (!siap()) return Promise.resolve({ ok: false, code: 'CONFIG', message: 'URL API belum diisi di config.js.' });
    var q = Object.keys(params || {}).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    var kunci = 'GET|' + q;
    if (inflight[kunci]) return inflight[kunci];
    var ambil = function (coba) {
      coba = coba || 0;
      return fetch(URL_API + (q ? '?' + q : ''), { method: 'GET', redirect: 'follow' })
        .then(function (r) { return r.json(); })
        .catch(function () { return { ok: false, code: 'JARINGAN', message: 'Tidak dapat terhubung ke server.' }; })
        .then(function (j) { return j && !j.ok && j.code === 'JARINGAN' && coba < ULANG.length ? jeda(ULANG[coba]).then(function () { return ambil(coba + 1); }) : j; });   // v2.0.0
    };
    // v1.11: permintaan yang sudah dimulai lebih awal di <head> (index.html) dipakai sekali; gagal → ambil biasa
    var awal = window.__AWAL && window.__AWAL[kunci];
    if (awal) delete window.__AWAL[kunci];
    var p = (awal ? awal.then(function (j) { return j || ambil(); }) : ambil(0))
      .then(function (j) { delete inflight[kunci]; return j; });
    inflight[kunci] = p;
    return p;
  }

  /** kirim tanpa menunggu (statistik saat halaman ditutup) */
  function beacon(action, data) {
    if (!siap()) return false;
    var body = JSON.stringify({ action: action, data: data || {} });
    try {
      if (navigator.sendBeacon) return navigator.sendBeacon(URL_API, new Blob([body], { type: 'text/plain;charset=utf-8' }));
    } catch (e) {}
    try { fetch(URL_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body, keepalive: true }); } catch (e) {}
    return true;
  }

  /** stale-while-revalidate: onData(data, dariCache) bisa dipanggil 2× */
  function swr(kunciCache, pengambil, onData, maksUmurMs) {
    var c = baca('swr_' + kunciCache);
    if (c && c.d !== undefined && (!maksUmurMs || Date.now() - c.t < maksUmurMs)) { try { onData(c.d, true); } catch (e) { console.error(e); } }
    return pengambil().then(function (r) {
      if (r && r.ok) { simpan('swr_' + kunciCache, { t: Date.now(), d: r.data }); onData(r.data, false); }
      return r;
    });
  }

  /** escape teks untuk disisipkan ke HTML */
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /** hanya izinkan tautan aman */
  function urlAman(u, izinkanMailto) {
    u = String(u || '').trim();
    if (/^https:\/\//i.test(u)) return u;
    if (izinkanMailto && /^(mailto:|tel:)/i.test(u)) return u;
    return '';
  }
  function rupiah(n) { return 'Rp ' + Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  var BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  function tgl(s, panjang) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return String(s || '');
    return +m[3] + ' ' + (panjang ? BULAN_PANJANG : BULAN)[+m[2] - 1] + ' ' + m[1] + (m[4] ? ', ' + m[4] + ':' + m[5] : '');
  }
  function relatif(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return tgl(s);
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5], +(m[6] || 0)), d = (Date.now() - t) / 1000;   // server WITA (UTC+8)
    if (d < 60) return 'baru saja';
    if (d < 3600) return Math.floor(d / 60) + ' mnt lalu';
    if (d < 86400) return Math.floor(d / 3600) + ' jam lalu';
    if (d < 172800) return 'Kemarin';
    if (d < 604800) return Math.floor(d / 86400) + ' hari lalu';
    return tgl(s);
  }
  /** muat skrip CDN sekali saja */
  var dimuat = {};
  function muatSkrip(src) {
    if (dimuat[src]) return dimuat[src];
    dimuat[src] = new Promise(function (ok, gagal) {
      var s = document.createElement('script');
      // JANGAN set crossOrigin: mode CORS memblokir skrip pihak ketiga yang tidak mengirim header
      // Access-Control-Allow-Origin (termasuk accounts.google.com/gsi/client → login Google gagal dimuat).
      s.src = src; s.async = true;
      s.onload = ok; s.onerror = function () { delete dimuat[src]; gagal(new Error('Gagal memuat ' + src)); };
      document.head.appendChild(s);
    });
    return dimuat[src];
  }
  var LIB = {
    chart: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js',
    xlsx: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
    jspdf: 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
    autotable: 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js',
    qr: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js',
    // pdf.js 3.x (build UMD → window.pdfjsLib); dipakai dashboard untuk membuat gambar dari halaman 1 PDF sertifikat
    pdfjs: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
    pdfjsWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js'
  };

  /* ---------- tanggal & agenda (dipakai landing page dan dashboard) ---------- */
  var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function hariIniYmd() { return ymd(new Date()); }
  function geserTgl(s, n) { var d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  function selisihHari(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5); }
  function hariDari(s) { return new Date(s + 'T12:00:00').getDay(); }
  function indeksHari(nama) {
    var s = String(nama || '').toLowerCase().replace(/[^a-z]/g, '');
    for (var i = 0; i < 7; i++) if (HARI[i].toLowerCase() === s) return i;
    return s === 'ahad' ? 0 : -1;
  }
  /** 'Sen, 2 Nov 2026' */
  function tglHari(s, panjang) { return /^\d{4}-\d{2}-\d{2}/.test(s || '') ? (panjang ? HARI[hariDari(s.slice(0, 10))] : HARI[hariDari(s.slice(0, 10))].slice(0, 3)) + ', ' + tgl(s.slice(0, 10)) : String(s || ''); }
  /** agenda + aturan mingguan → daftar kejadian { …agenda, tgl } dalam rentang [dari, sampai], urut waktu */
  function jabarkanAgenda(rows, dari, sampai) {
    var out = [];
    (rows || []).forEach(function (a) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(a.tanggal || '')) return;
      var h = a.ulang_hari ? indeksHari(a.ulang_hari) : -1, salin = function (t) { var o = {}; for (var k in a) o[k] = a[k]; o.tgl = t; return o; };
      if (h < 0) { if (a.tanggal >= dari && a.tanggal <= sampai) out.push(salin(a.tanggal)); return; }
      var akhir = a.ulang_sampai && a.ulang_sampai < sampai ? a.ulang_sampai : sampai, kecuali = String(a.kecuali || '').split(/[\s,;]+/);
      var t = geserTgl(a.tanggal, (h - hariDari(a.tanggal) + 7) % 7);
      if (t < dari) t = geserTgl(t, Math.floor(selisihHari(t, dari) / 7) * 7);
      while (t < dari) t = geserTgl(t, 7);
      for (var n = 0; t <= akhir && n < 400; n++, t = geserTgl(t, 7)) if (kecuali.indexOf(t) < 0) out.push(salin(t));
    });
    return out.sort(function (x, y) { return x.tgl < y.tgl ? -1 : x.tgl > y.tgl ? 1 : String(x.jam_mulai || '99') < String(y.jam_mulai || '99') ? -1 : 1; });
  }
  /** jumlah pertemuan agenda berulang (untuk keterangan di dashboard) */
  function hitungPertemuan(a) { return a.ulang_hari ? jabarkanAgenda([a], a.tanggal, a.ulang_sampai || a.tanggal).length : 1; }

  /** kompres gambar di browser (sisi terpanjang maks. 1600 px) → {nama, mime, b64, ukuran} */
  function kompresGambar(file, maks, kualitas) {
    maks = maks || 1600; kualitas = kualitas || 0.82;
    return new Promise(function (ok, gagal) {
      if (!file) return gagal(new Error('Berkas belum dipilih.'));
      var jenis = file.type;
      var bacaB64 = function (blob, mime) {
        var fr = new FileReader();
        fr.onload = function () { var b64 = String(fr.result).split(',')[1] || ''; ok({ nama: file.name, mime: mime, b64: b64, ukuran: Math.round(b64.length * 0.75) }); };
        fr.onerror = function () { gagal(new Error('Gagal membaca berkas.')); };
        fr.readAsDataURL(blob);
      };
      if (jenis === 'application/pdf') return bacaB64(file, jenis);
      if (!/^image\/(jpeg|png|webp)$/.test(jenis)) return gagal(new Error('Format tidak didukung. Gunakan JPG, PNG, atau WEBP.'));
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, maks / Math.max(w, h));
        var cv = document.createElement('canvas');
        cv.width = Math.round(w * s); cv.height = Math.round(h * s);
        var cx = cv.getContext('2d');
        var keluar = jenis === 'image/png' && file.size < 600 * 1024 ? 'image/png' : 'image/jpeg';
        if (keluar === 'image/jpeg') { cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); }
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(function (b) { if (!b) return gagal(new Error('Gagal mengompres gambar.')); bacaB64(b, keluar); }, keluar, kualitas);
      };
      img.onerror = function () { URL.revokeObjectURL(url); gagal(new Error('Gambar rusak atau tidak bisa dibaca.')); };
      img.src = url;
    });
  }

  window.API = { post: post, get: get, beacon: beacon, swr: swr, devId: devId, perangkat: perangkat, siap: siap,
    prefetch: prefetch, hangatkan: hangatkan, pulihkan: pulihkan, bersihkan: bersihkan, hitung: hitung, versi: '2.6.0',
    esc: esc, urlAman: urlAman, rupiah: rupiah, tgl: tgl, relatif: relatif, muatSkrip: muatSkrip, LIB: LIB,
    kompresGambar: kompresGambar, simpan: simpan, baca: baca, hapus: hapus, BULAN_PANJANG: BULAN_PANJANG,
    HARI: HARI, ymd: ymd, hariIniYmd: hariIniYmd, geserTgl: geserTgl, selisihHari: selisihHari, tglHari: tglHari,
    jabarkanAgenda: jabarkanAgenda, hitungPertemuan: hitungPertemuan };
})();