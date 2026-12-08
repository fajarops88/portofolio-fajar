/*
 * admin-sertbaca.js — v2.4.1 (nama berawalan admin- agar tidak disimpan service worker situs publik)
 * Membaca nomor sertifikat, tanggal kegiatan (mulai–berakhir), durasi (JP), dan tanggal terbit
 * dari TEKS sebuah PDF sertifikat. Berjalan di browser admin, tanpa server.
 * v2.4.1: hasil berkas ini menjadi CADANGAN. admin-rekam.js mengirim teks PDF (hasil rapikan) ke sertifikat.baca agar
 *   dibaca AI (server menyamarkan NIP/NIK, tanggal lahir, email, telepon, tautan dulu); PDF pindaian dikirim sebagai gambar.
 *   urai() dipakai bila AI mati/gagal/kuota habis, dan untuk mengisi kolom yang tidak ditemukan AI.
 *
 * API (window.SertBaca):
 *   susunTeks(halaman)  halaman = [ [item pdf.js getTextContent()], ... ] → teks per baris
 *   rapikan(teks)       huruf berjarak & kata kembar dirapikan (teks yang dikirim ke AI)
 *   urai(teks)          → { nomor, mulai, akhir, jp, satuan, terbit, kata, cukup, catatan[] }
 *                         nilai yang tidak tertulis dikosongkan (tidak ditebak)
 * Aturan dibuat dari format 154 sertifikat nyata (LAN/SIBANGKOM, BKN, BPSDM Kaltim, Kemenkeu, KPK, Microsoft, dll.).
 */
(function (akar, buat) {
  if (typeof module === 'object' && module.exports) module.exports = buat();
  else akar.SertBaca = buat();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------ 1. TEKS PDF ------------------------------ */
  /** item pdf.js → baris teks. Banyak sertifikat menulis satu item per huruf, jadi spasi ditentukan dari jarak antarhuruf. */
  function susunTeks(halaman) {
    var semua = [];
    (halaman || []).forEach(function (items) {
      var baris = [], kini = '', y0 = null, akhirX = null, tinggi = 10, jedaSpasi = false;
      var tutup = function () { if (kini.trim()) baris.push(kini.replace(/\s+/g, ' ').trim()); kini = ''; akhirX = null; jedaSpasi = false; };
      (items || []).forEach(function (it) {
        if (!it || typeof it.str !== 'string') return;
        var tr = it.transform || [1, 0, 0, 1, 0, 0], x = tr[4], y = tr[5];
        var h = Math.abs(it.height || tr[3] || tr[0] || 10) || 10;
        if (y0 === null || Math.abs(y - y0) > Math.max(2, Math.min(h, tinggi) * 0.5)) { tutup(); y0 = y; }
        tinggi = h;
        if (!it.str.trim()) {                      // item spasi: hanya dihitung bila memang lebar
          if ((it.width || 0) > h * 0.2) jedaSpasi = true;
          if (it.hasEOL) { tutup(); y0 = null; }
          return;
        }
        if (akhirX !== null && (jedaSpasi || x - akhirX > h * 0.25)) kini += ' ';
        else if (akhirX === null && kini) kini += ' ';
        kini += it.str;
        akhirX = x + (it.width || 0); jedaSpasi = false;
        if (it.hasEOL) { tutup(); y0 = null; }
      });
      tutup();
      semua = semua.concat(baris);
    });
    return semua.join('\n');
  }

  /** rapikan teks: huruf berjarak ("S E R T I F I K A T"), kata kembar dari lapisan teks ganda, tanda pisah */
  function normal(teks) {
    var t = String(teks || '').replace(/\r/g, '').replace(/[‐-―−]/g, '-').replace(/[   ]/g, ' ');
    t = t.replace(/[ \t]+/g, ' ');
    // 5+ karakter tunggal berjarak satu spasi → satu kata (hanya di dalam baris)
    t = t.split('\n').map(function (b) {
      var tok = b.split(' '), out = [], run = [];
      var lepas = function () { if (run.length >= 5) out.push(run.join('')); else out = out.concat(run); run = []; };
      tok.forEach(function (w) { if (w.length === 1) run.push(w); else { lepas(); out.push(w); } });
      lepas();
      return out.join(' ');
    }).join('\n');
    // kata kembar beruntun ("selama selama 3 3 Jam Jam") — hanya bila polanya dominan
    var kata = t.split(/\s+/).filter(Boolean), kembar = 0;
    for (var i = 1; i < kata.length; i++) if (kata[i] === kata[i - 1]) kembar++;
    if (kata.length > 10 && kembar / kata.length > 0.2) t = t.replace(/(^|\s)(\S+)(?: \2)+(?=\s|$)/g, '$1$2');
    return t;
  }

  /* ------------------------------ 2. TANGGAL ------------------------------- */
  var BULAN = { jan: 1, januari: 1, january: 1, feb: 2, februari: 2, pebruari: 2, february: 2, mar: 3, maret: 3, march: 3, apr: 4, april: 4,
    mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, agu: 8, agt: 8, ags: 8, agustus: 8, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, okt: 10, oct: 10, oktober: 10, october: 10, nov: 11, nop: 11, november: 11, nopember: 11,
    des: 12, dec: 12, desember: 12, december: 12 };
  var NB = Object.keys(BULAN).sort(function (a, b) { return b.length - a.length; }).join('|');
  var R_DMY = '(\\d{1,2})\\s+(' + NB + ')\\.?\\s+((?:19|20)\\d{2})';
  var R_MDY = '(' + NB + ')\\.?\\s+(\\d{1,2}),?\\s+((?:19|20)\\d{2})';
  var SAMPAI = '\\s*(?:s\\s*\\.?\\s*/\\s*d\\.?|s\\.\\s*d\\.?|sd|sampai(?:\\s+dengan)?|hingga|-|to|until)\\s*';
  var HARI = '(?:senin|selasa|rabu|kamis|jum\'?at|sabtu|minggu|monday|tuesday|wednesday|thursday|friday|saturday|sunday)';

  function ymd(y, m, d) {
    y = +y; m = +m; d = +d;
    if (!(y >= 1990 && y <= 2040 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return '';
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
  }
  function bln(s) { return BULAN[String(s || '').toLowerCase().replace(/\.$/, '')] || 0; }

  /** semua tanggal tunggal: { i, j, tgl, jenis:'dmy'|'mdy'|'angka' } */
  function cariTanggal(t) {
    var out = [], m, re;
    re = new RegExp('\\b' + R_DMY + '(?!\\d)', 'gi');                 // tanpa \\b penutup: "16 Juli 2026Jakarta" (tata letak PDF)
    while ((m = re.exec(t))) { var a = ymd(m[3], bln(m[2]), m[1]); if (a) out.push({ i: m.index, j: m.index + m[0].length, tgl: a, jenis: 'dmy' }); }
    re = new RegExp('\\b' + R_MDY + '(?!\\d)', 'gi');
    while ((m = re.exec(t))) { var b = ymd(m[3], bln(m[1]), m[2]); if (b) out.push({ i: m.index, j: m.index + m[0].length, tgl: b, jenis: 'mdy' }); }
    re = /\b(\d{1,2})\/(\d{1,2})\/((?:19|20)\d{2})\b/g;
    while ((m = re.exec(t))) {
      var p = +m[1], q = +m[2], c = p > 12 ? ymd(m[3], q, p) : q > 12 ? ymd(m[3], p, q) : ymd(m[3], q, p);   // dd/mm kecuali jelas mm/dd
      if (c) out.push({ i: m.index, j: m.index + m[0].length, tgl: c, jenis: 'angka' });
    }
    return out.sort(function (x, y) { return x.i - y.i; });
  }

  /** rentang tanggal kegiatan → [{ i, mulai, akhir }] */
  function cariRentang(t) {
    var out = [], m, re;
    // 17 Juni 2019 s/d 15 Agustus 2019 · 25 Mei 2026 sampai dengan 25 Mei 2026 · 9 November 2026 - 31 Desember 2026
    re = new RegExp('\\b' + R_DMY + SAMPAI + R_DMY, 'gi');
    while ((m = re.exec(t))) out.push({ i: m.index, mulai: ymd(m[3], bln(m[2]), m[1]), akhir: ymd(m[6], bln(m[5]), m[4]) });
    // 17 JUNI S/D 15 AGUSTUS 2019 · 29 Mei - 01 Juni 2026
    re = new RegExp('\\b(\\d{1,2})\\s+(' + NB + ')\\.?' + SAMPAI + R_DMY, 'gi');
    while ((m = re.exec(t))) out.push({ i: m.index, mulai: ymd(m[5], bln(m[2]), m[1]), akhir: ymd(m[5], bln(m[4]), m[3]) });
    // 1 s/d 30 Mei 2013 · 7-9 Desember 2023 · 25 - 26 MARET 2022 · 27 s.d 30 November 2025 · 03-04 Agustus 2026
    re = new RegExp('\\b(\\d{1,2})' + SAMPAI + R_DMY, 'gi');
    while ((m = re.exec(t))) out.push({ i: m.index, mulai: ymd(m[4], bln(m[3]), m[1]), akhir: ymd(m[4], bln(m[3]), m[2]) });
    // on July 2, 2026 with demonstration of learning July 7, 2026
    re = new RegExp('\\bon\\s+' + R_MDY + '[^\\n]{0,40}?demonstration of learning\\s+' + R_MDY, 'gi');
    while ((m = re.exec(t))) out.push({ i: m.index, mulai: ymd(m[3], bln(m[1]), m[2]), akhir: ymd(m[6], bln(m[4]), m[5]) });
    return out.filter(function (r) { return r.mulai && r.akhir && r.akhir >= r.mulai; }).sort(function (a, b) { return a.i - b.i; });
  }

  /** jenis tanggal dari kata di depannya: 'kegiatan' | 'terbit' | '' */
  function konteksTanggal(t, d) {
    var depan = t.substring(Math.max(0, d.i - 40), d.i), dekat = depan.slice(-22);
    if (/issued\s+on\s*$/i.test(depan)) return 'terbit';
    if (/(pada\s+tanggal|tanggal|pelaksanaan|pada(\s+hari)?|\bon|\bhari)\s*[:,]?\s*$/i.test(dekat)) return 'kegiatan';
    if (new RegExp(HARI + '\\s*,?\\s*$', 'i').test(dekat)) {
      // "SAMARINDA SELASA, 21 FEBRUARI 2023" = hari pelaksanaan; "Jakarta, Senin 3 Juni" jarang
      return 'kegiatan';
    }
    if (/(?:^|[\n\s(])[A-Z][A-Za-z.'\- ]{2,40},\s*$/.test(depan)) return 'terbit';    // "Samarinda, 08 Mei 2025"
    return '';
  }

  /* ------------------------------- 3. JP ----------------------------------- */
  var R_JP = /(\d{1,4})\s*(?:\(\s*[A-Za-z][A-Za-z ]{1,30}\)\s*)?(J\.?P\.?(?![A-Za-z])|jam\s+pelajaran|jam\s+pembelajaran|jam\s+pelatihan|jam\s+kegiatan|hours?\b|jam\b)/gi;
  function cariJp(t) {
    var c = [], m;
    R_JP.lastIndex = 0;
    while ((m = R_JP.exec(t))) {
      var n = +m[1], u = m[2].toLowerCase().replace(/\s+/g, ' ');
      if (!(n >= 1 && n <= 2000)) continue;
      var depan = t.substring(Math.max(0, m.index - 30), m.index).toLowerCase();
      c.push({ n: n, i: m.index, satuan: /pelajaran|pembelajaran|^j\.?p/.test(u) ? 'JP' : 'jam',
        total: /(jumlah|total|keseluruhan)[^\d]{0,25}$/.test(depan), sebut: /(selama|meliputi|sebanyak|durasi|completed|successfully completed)[^\d]{0,25}$/.test(depan) });
    }
    if (!c.length) return null;
    var pilih = c.filter(function (x) { return x.total; })[0] || c.filter(function (x) { return x.sebut; })[0] ||
      c.slice().sort(function (a, b) { return b.n - a.n; })[0];
    return pilih;
  }

  /* ------------------------------ 4. NOMOR --------------------------------- */
  var BUKAN_NOMOR = /(undang|peraturan|keputusan|perkap|kepmen|permen|\bsk\b|s\.k\.|ahu|skt|menteri|polpum|akreditasi|nip|nrp|npwp|telp|telepon|hp)\W{0,30}$/i;
  /** kode bergaris miring (≥2 '/'), boleh berisi kata kapital di tengah: "00508/KGT.29/GURU JUARA/VIII/2026" */
  function cariKode(t) {
    var re = /[A-Za-z0-9][A-Za-z0-9.\-]*(?:\s?\/\s?[A-Za-z0-9.\-]+)+/g, mentah = [], m;
    while ((m = re.exec(t))) mentah.push({ i: m.index, j: m.index + m[0].length, s: m[0] });
    var gabung = [];
    mentah.forEach(function (k) {
      var akhir = gabung[gabung.length - 1];
      if (akhir && /^ $/.test(t.substring(akhir.j, k.i)) && /^[A-Z][A-Z0-9.\-]*$/.test(k.s.split('/')[0].trim())) {
        akhir.s += ' ' + k.s; akhir.j = k.j;                  // "24 /ANDALALIN" + "XIV/STTD-2013"
      } else gabung.push({ i: k.i, j: k.j, s: k.s });
    });
    return gabung.map(function (k) {
      // "362/VII/2019/DIKLAT RESERSE" — kata kapital penutup baris ikut, bila segmen terakhir bukan angka
      var seg = k.s.split('/'), sisa = t.substring(k.j).match(/^((?: [A-Z]{3,})+)\s*(?:\n|$)/);
      if (sisa && /[A-Z]{3,}$/.test(seg[seg.length - 1])) { k.s += sisa[1]; k.j += sisa[1].length; }
      return k;
    }).filter(function (k) {
      var miring = (k.s.match(/\//g) || []).length;
      if (miring < 2 || !/\d/.test(k.s)) return false;
      if (/^\d{1,2}\s?\/\s?\d{1,2}\s?\/\s?\d{4}$/.test(k.s)) return false;           // tanggal 03/08/2026
      if (/\bs\s?\/\s?d\b/i.test(k.s)) return false;
      return !BUKAN_NOMOR.test(t.substring(Math.max(0, k.i - 45), k.i));
    });
  }
  function cariNomor(t) {
    var m;
    // a) label khusus nomor sertifikat
    var re1 = /(no\.?\s*sertifikat|nomor\s*sertifikat|cert(?:ificate)?\.?\s*no\.?|certi\s*f?i?\s*cate\s*no\.?|(?:valid\s+)?certificate\s+number|\bnumber)\s*[:.]?\s*([A-Za-z0-9][A-Za-z0-9.\-\/]{3,80})/gi;
    while ((m = re1.exec(t))) if (/\d/.test(m[2]) && !BUKAN_NOMOR.test(t.substring(Math.max(0, m.index - 45), m.index))) return { nomor: m[2].replace(/[.\-]+$/, ''), cara: 'label' };
    // b) kode bergaris miring; yang berlabel Nomor/No didahulukan
    var kode = cariKode(t);
    var berlabel = kode.filter(function (k) { return /(nomor|no|number)\s*\.?\s*:?\s*$/i.test(t.substring(Math.max(0, k.i - 12), k.i)); })[0];
    if (berlabel || kode[0]) return { nomor: (berlabel || kode[0]).s.replace(/\s+/g, ' ').trim(), cara: 'kode' };
    // c) "Nomor: 01KSHG…", "No. CRT-2611-53MAUX" — token berangka setelah label umum
    var re2 = /(?:^|[^A-Za-z])(nomor|no)\s*\.?\s*:?\s*([A-Za-z0-9][A-Za-z0-9.\-]{4,60})/gi;
    while ((m = re2.exec(t))) {
      if (!/\d/.test(m[2]) || /^\d{1,3}$/.test(m[2])) continue;
      if (BUKAN_NOMOR.test(t.substring(Math.max(0, m.index - 45), m.index + 1))) continue;
      if (/^(19|20)\d{2}$/.test(m[2])) continue;
      return { nomor: m[2].replace(/[.\-]+$/, ''), cara: 'label' };
    }
    return null;
  }

  /* ------------------------------ 5. URAI ---------------------------------- */
  function urai(teksMentah) {
    var t = normal(teksMentah), hasil = { nomor: '', mulai: '', akhir: '', jp: '', satuan: '', terbit: '', kata: 0, cukup: false, catatan: [] };
    hasil.kata = (t.match(/[A-Za-zÀ-ɏ]{2,}/g) || []).length;
    hasil.cukup = hasil.kata >= 25;
    var no = cariNomor(t); if (no) hasil.nomor = no.nomor;
    var rentang = cariRentang(t), tgl = cariTanggal(t);
    if (rentang.length) { hasil.mulai = rentang[0].mulai; hasil.akhir = rentang[0].akhir; }
    var keg = [], terbit = [], lain = [];
    tgl.forEach(function (d) {
      var di = rentang.some(function (r) { return d.i >= r.i && d.i <= r.i + 80 && (d.tgl === r.mulai || d.tgl === r.akhir); });
      var k = konteksTanggal(t, d);
      if (k === 'kegiatan' && !di) keg.push(d); else if (k === 'terbit') terbit.push(d); else if (!di) lain.push(d);
    });
    if (!hasil.mulai && keg.length) {
      hasil.mulai = hasil.akhir = keg[0].tgl;
      // Microsoft Elevate: "on July 2, 2026 with demonstration of learning July 7, 2026" (urutan teks PDF bisa teracak)
      if (/demonstration of learning/i.test(t)) tgl.forEach(function (d) {
        if (d.jenis === 'mdy' && d.tgl > hasil.akhir && (Date.parse(d.tgl) - Date.parse(hasil.mulai)) <= 31 * 864e5) hasil.akhir = d.tgl;
      });
    }
    var tb = terbit.length ? terbit[terbit.length - 1] : (!hasil.mulai && lain.length ? lain[0] : null);
    if (tb) hasil.terbit = tb.tgl;
    var jp = cariJp(t);
    if (jp) { hasil.jp = jp.n; hasil.satuan = jp.satuan; if (jp.satuan === 'jam') hasil.catatan.push('Tertulis ' + jp.n + ' jam (bukan JP)'); }
    if (!hasil.mulai && hasil.terbit) hasil.catatan.push('Hanya tanggal terbit yang tertulis');
    return hasil;
  }

  return { susunTeks: susunTeks, rapikan: normal, urai: urai, _normal: normal, _cariTanggal: cariTanggal, _cariRentang: cariRentang, _cariNomor: cariNomor, _cariJp: cariJp };
});
