/*
 * admin-dokumen.js — DOKUMEN DINAS (v2.2.0; v2.2.1 alur mengikuti Kinerio): tab ke-5 di menu Kinerja Harian.
 *   Alur: pilih jenis → isi formulir (poin bisa diambil dari catatan harian, dikelompokkan per SKP/RHK) → Susun →
 *         pratinjau yang bisa diedit → salin / unduh Word / unduh PDF → tersimpan di riwayat.
 *   - Isian kosong ditulis [isi sendiri]; peringatan muncul sebelum unduh bila penanda ini masih ada.
 *   - NIP diketik setiap kali dan TIDAK disimpan (tidak di server, tidak di browser).
 *   - v2.2.1:
 *       · Notula: "Ambil dari catatan (opsional)" di paling atas; tanggal, nama rapat, dan poin langsung terisi.
 *       · Nota: "Atau ambil poin dari catatan" tepat di bawah Isi pokok.
 *       · Dikte suara (mikrofon, bahasa Indonesia) di setiap kolom uraian — memakai pengenal suara bawaan browser.
 *       · Asisten AI di SEMUA jenis dokumen: "Susun dengan asisten AI" / "Asisten AI: tulis uraian" (usulan per bagian,
 *         dibandingkan dulu sebelum dipakai) dan "Rapikan (AI)" di setiap kolom uraian.
 *       · Mode template: Susun dokumen selalu memakai isi apa adanya. AI mati / kuota habis → teks tetap apa adanya.
 *   - v2.5.0: jenis "Laporan Hasil Webinar" — pilih sertifikat (identitas kegiatan diambil dari data Sertifikat), unggah materi
 *       (PDF/Word/PowerPoint/teks; teksnya diambil di browser lewat admin-materi.js), pilih landasan hukum dari daftar yang
 *       disimpan sendiri, lalu asisten AI menulis uraian HANYA dari materi. Dasar hukum yang disebut materi hanya usulan.
 *   - v2.6.0: semua dokumen bisa diedit dari Riwayat (tombol Edit → pratinjau berisi isian tersimpan → Simpan perubahan membuat
 *       ulang PDF & Word di riwayat yang sama; dokumen lama: isian disusun ulang + uraian diambil dari berkas Word lamanya).
 *       Laporan webinar: tanda "Belum/Sudah ada laporan" per sertifikat (dihitung server), satu sertifikat satu laporan,
 *       landasan dipilih/diketik per laporan (yang baru masuk daftar bertanda "belum diverifikasi"), catatan Kinerja Harian
 *       + SKP opsional, kolase foto dokumentasi catatan dilampirkan di halaman terakhir.
 *   - Semua isi dari server ditampilkan lewat esc() / .value / .textContent (tidak pernah sebagai HTML).
 * Dipanggil admin-ekinerja.js lewat A.dokumen.render(wadah, opsi).
 */
(function () {
  'use strict';
  var A = window.ADM; if (!A) return;
  var $ = A.$, $$ = A.$$, e = A.e, api = A.api, toast = A.toast;
  var IKON = { nota: 'mail', notula: 'groups', laporan: 'summarize', webinar: 'co_present', narasi: 'insights' };
  var IKON_SUMBER = { pdf: 'picture_as_pdf', docx: 'description', pptx: 'slideshow', txt: 'notes', tempel: 'content_paste' };
  var KET = {
    nota: 'Pesan resmi ke atasan atau unit lain. Isi pokok diketik, didikte, atau diambil dari catatan harian.',
    notula: 'Ketik atau dikte poin rapatnya, atau ambil dari satu catatan harian, jadi notula yang rapi.',
    laporan: 'Pilih catatan, jadi laporan kegiatan lengkap dengan hasil dan tautan bukti.',
    webinar: 'Pilih sertifikat webinar, unggah materinya, lalu asisten AI menulis laporannya dari materi.',
    narasi: 'Ringkasan capaian per RHK dari SKP untuk sebulan, satu triwulan, atau setahun.'
  };
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var KOSONG = '[isi sendiri]';
  var D = { info: null, riwayat: null, ai: null, web: null };
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var dikte = { rec: null };

  /* ---------------- gaya (disuntik sekali; memakai token warna aplikasi) ---------------- */
  function pasangGaya() {
    if (document.getElementById('dk-css')) return;
    var s = document.createElement('style'); s.id = 'dk-css';
    s.textContent = [
      '.dk-peringatan{margin-bottom:16px}',
      '.dk-jenis-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}',
      '.dk-jenis{display:flex;flex-direction:column;align-items:flex-start;gap:8px;text-align:left;padding:16px;border:1px solid var(--garis);border-radius:14px;background:var(--putih);cursor:pointer;font:inherit;color:inherit;transition:border-color .15s,box-shadow .15s,transform .15s}',
      '.dk-jenis:hover,.dk-jenis:focus-visible{border-color:var(--utama);box-shadow:0 4px 14px rgba(11,31,58,.08);transform:translateY(-1px)}',
      '.dk-jenis .ms{font-size:26px;color:var(--utama)} .dk-jenis b{font-size:15px;color:var(--navy)} .dk-jenis small{font-size:12.5px;color:var(--abu);line-height:1.45}',
      '.dk-langkah{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:16px}',
      '.dk-langkah .judul{font-size:18px;font-weight:700;color:var(--navy);display:flex;align-items:center;gap:8px}',
      '.dk-langkah .ujung{margin-left:auto}',
      '.dk-sub{font-size:14px;font-weight:700;color:var(--navy);margin:18px 0 10px;display:flex;align-items:center;gap:6px} .dk-sub:first-child{margin-top:0}',
      '.dk-pemilih .alat{margin-bottom:10px}',
      '.dk-grup{border:1px solid var(--garis);border-radius:12px;margin-bottom:10px;overflow:hidden}',
      '.dk-grup-kepala{display:flex;align-items:center;gap:8px;padding:9px 12px;background:var(--permukaan-rendah);font-size:13px;font-weight:700;color:var(--navy)}',
      '.dk-grup-kepala span{flex:1;min-width:0;overflow-wrap:anywhere} .dk-grup-kepala button{flex-shrink:0}',
      '.dk-cat{display:flex;gap:10px;align-items:flex-start;padding:9px 12px;border-top:1px solid var(--garis);font-size:13px;cursor:pointer}',
      '.dk-cat input{margin-top:3px;flex-shrink:0;width:18px;height:18px} .dk-cat b{display:block;color:var(--navy);font-weight:600;overflow-wrap:anywhere} .dk-cat small{color:var(--abu);display:block;overflow-wrap:anywhere}',
      '.dk-cat:has(input:checked){background:var(--biru-muda)}',
      '.dk-daftar{max-height:420px;overflow:auto;padding-right:2px}',
      '.dk-kertas{background:#fff;color:#111;max-width:780px;margin:0 auto;padding:36px 40px;border-radius:6px;box-shadow:0 2px 14px rgba(11,31,58,.12);font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5}',
      '.dk-kertas h3{text-align:center;font-size:15px;letter-spacing:.5px;margin:0 0 18px;font-weight:700}',
      '.dk-baris{display:grid;grid-template-columns:170px 12px 1fr;gap:4px;align-items:start;margin-bottom:4px}',
      '.dk-baris label{padding-top:6px;font-size:13.5px;color:#333}',
      '.dk-blok{margin:14px 0 6px}',
      '.dk-blok-kepala{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px} .dk-blok-kepala label{font-weight:700;font-size:13.5px;color:#222}',
      '.dk-tbl{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;font-family:var(--font,inherit)}',
      '.dk-f{width:100%;border:1px dashed transparent;background:transparent;font:inherit;color:inherit;padding:5px 6px;border-radius:6px;resize:none;overflow:hidden;min-height:32px;box-sizing:border-box}',
      '.dk-f:hover{border-color:#C9D3E6} .dk-f:focus{outline:none;border-color:var(--utama);background:#F7F9FF}',
      '.dk-f.dk-kosong{background:#FFF4D6;border-color:#F3C55B;text-align:left}',
      '.dk-cek{display:flex;gap:8px;align-items:flex-start;font-size:13.5px;line-height:1.45;cursor:pointer} .dk-cek input{margin-top:2px;width:18px;height:18px;flex-shrink:0} .dk-cek b{display:inline}',
      '.dk-kaki{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:flex-end;margin-top:16px}',
      '.dk-kaki .kiri{margin-right:auto;display:flex;gap:8px;flex-wrap:wrap}',
      '.dk-status{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:12px auto 0;max-width:780px;font-size:13px}',
      '.dk-banding{display:grid;grid-template-columns:1fr;gap:12px} @media(min-width:760px){.dk-banding{grid-template-columns:1fr 1fr}}',
      '.dk-banding textarea{width:100%;min-height:200px;font-size:14px;line-height:1.55}',
      '.dk-pl{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:var(--abu-2);overflow-wrap:anywhere;line-height:1.7}',
      '.dk-tpl{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--garis)} .dk-tpl:first-of-type{border-top:0}',
      '.dk-tpl .nama{flex:1;min-width:180px} .dk-tpl .nama b{display:block;color:var(--navy)} .dk-tpl .nama small{color:var(--abu)}',
      'details.dk-atur>summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:8px;font-weight:700;color:var(--navy)} details.dk-atur>summary::-webkit-details-marker{display:none}',
      'details.dk-atur[open]>summary{margin-bottom:14px}',
      /* v2.2.1: dikte, asisten AI, mode template */
      '.dk-alat{display:flex;gap:6px;align-items:center;justify-content:flex-end;flex-wrap:wrap;margin-top:6px}',
      '.dk-dengar{margin-right:auto;font-size:12.5px;color:var(--abu);font-style:italic;min-width:0;overflow-wrap:anywhere}',
      '.dk-dengar:empty{display:none}',
      '.dk-mic.dk-rekam{background:#FDECEC;border-color:#E5484D;color:#B42318}',
      '.dk-mic.dk-rekam .ms{animation:dkdenyut 1.2s ease-in-out infinite}',
      '@keyframes dkdenyut{0%,100%{opacity:1}50%{opacity:.3}}',
      '@media (prefers-reduced-motion:reduce){.dk-mic.dk-rekam .ms{animation:none}}',
      '.dk-ai-status{margin-bottom:14px} .dk-ai-status:empty{display:none} .dk-ai-status .info-kotak{margin:0;align-items:flex-start} .dk-ai-status .btn{margin-top:6px}',
      '.dk-draf{border:1px solid var(--garis);border-radius:12px;padding:12px;margin-bottom:12px}',
      '.dk-draf-kepala{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px}',
      '.dk-draf-kepala .lencana{font-weight:600}',
      '.dk-draf .dk-banding textarea{min-height:120px}',
      '.dk-pemilih-tunggal{margin-bottom:4px}',
      /* v2.5.0: laporan webinar */
      '.dk-sert{display:grid;grid-template-columns:170px 1fr;gap:6px 12px;font-size:13.5px;margin-top:12px;padding:12px 14px;border:1px solid var(--garis);border-radius:12px;background:var(--permukaan-rendah)}',
      '.dk-sert dt{color:var(--abu);font-weight:600} .dk-sert dd{margin:0;color:var(--navy);overflow-wrap:anywhere} .dk-sert .kosong-isi{color:#8A6300;font-weight:600}',
      '.dk-sert-status{margin-top:10px} .dk-sert-status .info-kotak{margin:0}',
      '.dk-mat{display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--garis)} .dk-mat:first-child{border-top:0}',
      '.dk-mat>.ms{font-size:24px;color:var(--utama);flex-shrink:0} .dk-mat .badan{flex:1;min-width:0} .dk-mat b{display:block;color:var(--navy);overflow-wrap:anywhere;font-size:14px} .dk-mat small{color:var(--abu);font-size:12.5px}',
      '.dk-mat .ujung{display:flex;gap:6px;flex-shrink:0}',
      '.dk-unggah{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px}',
      '.dk-unggah input[type=file]{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none} .dk-unggah .btn.nonaktif{opacity:.5;pointer-events:none}',
      '.dk-unggah-status{margin-top:10px;font-size:13px} .dk-unggah-status:empty{display:none} .dk-unggah-status p{margin:4px 0;overflow-wrap:anywhere}',
      '.dk-lh{display:flex;flex-direction:column;gap:8px}',
      '.dk-lh-materi{border-top:1px dashed var(--garis);padding-top:10px;margin-top:4px}',
      /* v2.6.0: edit dari riwayat, status laporan webinar, landasan per laporan, foto dokumentasi */
      '.dk-edit{margin-bottom:14px;align-items:flex-start} .dk-edit .btn{margin-top:6px}',
      '.dk-lh-item{display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap} .dk-lh-item .dk-cek{flex:1 1 260px;min-width:0} .dk-lh-item .dk-cek span{overflow-wrap:anywhere}',
      '.dk-lh-item .lencana{flex-shrink:0} .dk-lh-item .btn{flex-shrink:0}',
      '.dk-lh-baru{display:flex;flex-direction:column;gap:6px;margin-top:8px} .dk-lh-baru:empty{display:none} .dk-lh-baru p{margin:0;font-size:13px;overflow-wrap:anywhere}',
      '.dk-foto{display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-top:12px} .dk-foto img{max-width:220px;max-height:160px;width:auto;height:auto;border-radius:8px;border:1px solid var(--garis);background:#fff;object-fit:contain}',
      '.dk-foto .dk-cek{flex:1 1 240px}',
      '.dk-lampiran{margin-top:22px;padding-top:14px;border-top:1px dashed #C9D3E6;text-align:center} .dk-lampiran b{display:block;margin-bottom:8px;font-size:13.5px}',
      '.dk-lampiran img{max-width:100%;max-height:420px;border-radius:4px;border:1px solid #E3E8F2}',
      '.dk-ringkas-lap{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 0}',
      '@media(max-width:639px){.dk-sert{grid-template-columns:1fr;gap:2px}.dk-sert dd{margin-bottom:6px}.dk-mat{flex-wrap:wrap}.dk-mat .ujung{width:100%;justify-content:flex-end}.dk-unggah .btn{flex:1 1 auto}}',
      '@media(max-width:639px){.dk-kertas{padding:18px 14px}.dk-baris{grid-template-columns:1fr;gap:0}.dk-baris .titik{display:none}.dk-baris label{padding-top:0;font-weight:600}.dk-kaki{justify-content:stretch}.dk-kaki .btn{flex:1 1 auto}.dk-langkah .ujung{margin-left:0;width:100%}.dk-langkah .ujung .btn{width:100%}}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ---------------- bantuan ---------------- */
  function hariIni() { return API.hariIniYmd(); }
  function tglPendek(t) { return API.tgl(t); }
  function parseKaitan(v) {
    return String(v || '').split(',').map(function (b) { var p = b.split('|'); return { skp: String(p[0] || '').trim(), iki: String(p[1] || '').trim() }; }).filter(function (p) { return p.skp; });
  }
  function unduhB64(o) {
    var bin = atob(o.b64), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    var url = URL.createObjectURL(new Blob([arr], { type: o.mime })), a = document.createElement('a');
    a.href = url; a.download = o.nama; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }
  function salinTeks(t, pesan) {
    var ok = function () { toast(pesan || 'Disalin.'); };
    var cadangan = function () {
      var x = document.createElement('textarea'); x.value = t; x.setAttribute('readonly', ''); x.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(x); x.select();
      try { document.execCommand('copy'); ok(); } catch (z) { toast('Gagal menyalin. Salin manual dari pratinjau.', 'galat'); }
      x.remove();
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(ok, cadangan); else cadangan();
  }
  function tinggiOtomatis(t) { t.style.height = 'auto'; t.style.height = Math.max(32, t.scrollHeight + 2) + 'px'; }
  function berisi(v) { return String(v || '').split(KOSONG).join('').replace(/\s/g, '').length > 0; }
  /** selalu lewat api(): cache browser api.js otomatis dibuang setelah ada perubahan (mis. AI dinyalakan) */
  function muatInfo(paksa) {
    return api('dok.info', paksa ? { _fresh: true } : {}).then(function (r) {
      if (!r.ok) { var g = new Error(r.message); g.kode = r.code; throw g; }
      D.info = r.data; return r.data;
    });
  }
  function muatRiwayat(paksa) {
    var j = api('dok.riwayat', paksa ? { _fresh: true } : {}).then(function (r) { if (r.ok) D.riwayat = r.data.riwayat; if (D.riwayatJanji === j) D.riwayatJanji = null; return D.riwayat || []; });
    D.riwayatJanji = j;                                                // v2.6.0: beranda menunggu muat ulang yang sedang berjalan
    return j;
  }
  /** v2.5.0: daftar sertifikat + materi webinar */
  function muatWeb(paksa) {
    return api('dok.webinar', paksa ? { _fresh: true } : {}).then(function (r) {
      if (!r.ok) { var g = new Error(r.message); g.kode = r.code; throw g; }
      D.web = r.data; return r.data;
    });
  }
  function ribuan(n) { return String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function bacaB64(fl) {
    return new Promise(function (ok, gagal) {
      var fr = new FileReader();
      fr.onload = function () { ok(String(fr.result).split(',')[1] || ''); };
      fr.onerror = function () { gagal(new Error('Berkas tidak bisa dibaca.')); };
      fr.readAsDataURL(fl);
    });
  }
  /** baris dasar hukum → tanpa nomor/poin di depan, tanpa [isi sendiri] */
  function barisLandasan(t) {
    return String(t || '').split('\n').map(function (b) { return b.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, '').trim(); }).filter(function (b) { return b && b !== KOSONG; });
  }
  function nomori(l) { return l.map(function (b, i) { return (i + 1) + '. ' + b; }).join('\n'); }
  /** status asisten AI + kuota hari ini (ai.status tidak di-cache, jadi kuota selalu terbaru) */
  function muatAi() {
    return api('ai.status').then(function (r) {
      if (r.ok && r.data) { D.ai = { aktif: !!r.data.aktif, siap: !!r.data.siap, pakai: +r.data.pakai || 0, batas: +r.data.batas || 0, penyedia: r.data.penyedia || '' }; if (A.S && A.S.cache) A.S.cache.ai = r.data; }
      return D.ai;
    }, function () { return D.ai; });
  }
  /** 'siap' | 'habis' | 'mati' | 'kunci' — mode template berlaku untuk semua selain 'siap' */
  function keadaanAi() {
    var x = D.ai;
    if (!x) return D.info && D.info.ai ? 'siap' : 'mati';     // ai.status belum termuat / gagal → pakai tanda dari dok.info
    if (!x.aktif) return 'mati';
    if (!x.siap) return 'kunci';
    if (x.batas && x.pakai >= x.batas) return 'habis';
    return 'siap';
  }
  function perbaruiKuota(d) { if (d && D.ai && d.batas) { D.ai.pakai = +d.pakai || D.ai.pakai; D.ai.batas = +d.batas; } }
  function petaRhk(skpList) {
    var iki = {}, skp = {};
    (skpList || []).forEach(function (s) { skp[s.id] = s; s.rhk.forEach(function (r) { r.indikator.forEach(function (k) { iki[k.id] = { rhk: r, skp: s }; }); }); });
    return { iki: iki, skp: skp };
  }
  /** kelompok pemilih catatan: RHK → SKP tanpa indikator → Tanpa SKP (sama dengan susunan di server) */
  function kelompokkan(rows, peta) {
    var grup = [], idx = {};
    var ambil = function (k, judul, urut) { if (!idx[k]) { idx[k] = { k: k, judul: judul, urut: urut, items: [] }; grup.push(idx[k]); } return idx[k]; };
    rows.forEach(function (r) {
      var ps = parseKaitan(r.kaitan_skp), g = null;
      ps.some(function (p) { var x = peta.iki[p.iki]; if (x) { g = ambil('R' + x.rhk.id, 'RHK ' + (x.rhk.jenis || 'Utama') + ': ' + x.rhk.rhk, 1); return true; } return false; });
      if (!g && ps.length) { var s = peta.skp[ps[0].skp]; g = ambil('S' + ps[0].skp, (s ? 'SKP ' + (s.jabatan || s.nama) : 'SKP terhapus') + ' (indikator belum dipilih)', 2); }
      if (!g) g = ambil('_', 'Tanpa SKP', 3);
      g.items.push(r);
    });
    return grup.sort(function (a, b) { return a.urut - b.urut; });
  }

  /* ---------------- dikte suara (Web Speech API, bahasa Indonesia) ---------------- */
  var GALAT_DIKTE = {
    'not-allowed': 'Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini di pengaturan browser, lalu coba lagi.',
    'service-not-allowed': 'Browser tidak mengizinkan dikte suara di halaman ini.',
    'audio-capture': 'Mikrofon tidak ditemukan. Periksa perangkat mikrofon.',
    'network': 'Dikte suara butuh koneksi internet.',
    'no-speech': 'Tidak terdengar suara. Coba lagi dan bicara lebih dekat ke mikrofon.',
    'language-not-supported': 'Bahasa Indonesia tidak didukung pengenal suara browser ini.'
  };
  function hentikanDikte() { if (dikte.rec) { try { dikte.rec.stop(); } catch (z) { } } }
  /** sisipkan teks di posisi kursor (atau di akhir); penanda [isi sendiri] yang berdiri sendiri diganti */
  function sisip(el, teks) {
    if (el.value.trim() === KOSONG) el.value = '';
    var v = el.value, fokus = document.activeElement === el && typeof el.selectionStart === 'number';
    var a = fokus ? el.selectionStart : v.length, b = fokus ? el.selectionEnd : v.length;
    var kiri = v.slice(0, a), kanan = v.slice(b), tambah = (kiri && !/\s$/.test(kiri) ? ' ' : '') + teks;
    el.value = kiri + tambah + kanan;
    var pos = (kiri + tambah).length;
    try { if (fokus) el.setSelectionRange(pos, pos); } catch (z) { }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function mulaiDikte(el, btn, dengar, masihAktif) {
    if (dikte.rec && dikte.el === el) { hentikanDikte(); return; }
    hentikanDikte();
    var r;
    try { r = new SR(); } catch (z) { toast('Dikte suara tidak tersedia di browser ini.', 'galat'); return; }
    r.lang = 'id-ID'; r.continuous = true; r.interimResults = true;
    dikte = { rec: r, el: el };
    var tunggu = 'Mendengarkan… klik Dikte lagi untuk berhenti.';
    btn.classList.add('dk-rekam'); btn.setAttribute('aria-pressed', 'true'); dengar.textContent = tunggu;
    r.onresult = function (ev) {
      if (!document.body.contains(el) || !masihAktif()) { hentikanDikte(); return; }
      var akhir = '', sementara = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var t = ev.results[i][0] ? ev.results[i][0].transcript : '';
        if (ev.results[i].isFinal) akhir += t; else sementara += t;
      }
      if (akhir.trim()) sisip(el, akhir.trim());
      dengar.textContent = sementara.trim() ? '… ' + sementara.trim() : tunggu;
    };
    r.onerror = function (ev) { var m = GALAT_DIKTE[ev.error]; if (m) toast(m, ev.error === 'no-speech' ? 'info' : 'galat'); };
    r.onend = function () {
      btn.classList.remove('dk-rekam'); btn.setAttribute('aria-pressed', 'false'); dengar.textContent = '';
      if (dikte.rec === r) dikte = { rec: null };
    };
    try { r.start(); } catch (z2) { toast('Dikte suara tidak bisa dimulai. Coba lagi.', 'galat'); r.onend(); }
  }
  function tombolMic() {
    return SR ? '<button class="btn btn-garis btn-kecil dk-mic" type="button" data-mic aria-pressed="false" title="Dikte suara bahasa Indonesia (pengenal suara bawaan browser). Klik lagi untuk berhenti."><span class="ms">mic</span>Dikte</button>' : '';
  }
  function tombolRapikan(attr) {
    return '<button class="btn btn-garis btn-kecil dk-ai" type="button" ' + attr + ' data-judul="Rapikan kalimat kolom ini dengan AI (dibandingkan dulu sebelum dipakai)"><span class="ms">auto_awesome</span>Rapikan (AI)</button>';
  }

  /* =====================================================================
   * RENDER — opsi: { aktif(), skp:[], catatan:[], awal:{jenis, catatan_ids, skp_id, dari, sampai}, segarCatatan(), bukaAsistenAi() }
   * ===================================================================== */
  function render(w, opsi) {
    pasangGaya();
    opsi = opsi || {};
    var aktif = opsi.aktif || function () { return true; };
    var st = { jenis: '', isian: {}, pilih: {}, sumber: undefined, oto: {}, susun: null, nilai: null, dibuat: null, awal: opsi.awal || null,
      webSert: '', webSemua: false,                                             // v2.5.0: sertifikat, saringan
      webLhPilih: {}, edit: null, sisa: null, isianTerakhir: null };            // v2.6.0: landasan dicentang (teks → true), dokumen yang diedit, nilai pratinjau sebelumnya
    w.innerHTML = '<div class="skeleton" style="height:140px;margin-bottom:16px"></div><div class="skeleton" style="height:240px"></div>';

    Promise.all([muatInfo(), muatRiwayat()]).then(function () {
      if (!aktif()) return;
      var a = st.awal;
      if (a && a.catatan_ids) a.catatan_ids.forEach(function (id) { st.pilih[id] = 1; });
      if (a && a.sertifikat_id) st.webSert = String(a.sertifikat_id);         // v2.5.0: dari tombol di menu Sertifikat
      if (a && a.jenis && D.info.jenis[a.jenis]) bukaForm(a.jenis); else beranda();
      muatAi().then(function () { if (aktif()) gambarStatusAi(); });
    }).catch(function (x) {
      if (!aktif()) return;
      w.innerHTML = x.kode === 'SETUP'
        ? '<div class="info-kotak kuning"><span class="ms">build</span><span>Fitur Dokumen Dinas perlu satu langkah lagi: buka <b>editor Apps Script</b> → pilih fungsi <b>setupAppEnvironment</b> → <b>Jalankan</b>, lalu setujui izin Google Docs bila diminta. Setelah selesai, muat ulang halaman ini.</span></div>'
        : x.kode === 'NOT_FOUND'
          ? '<div class="info-kotak kuning"><span class="ms">update</span><span>Apps Script belum diperbarui ke versi 2.2.1. Tempel berkas Apps Script terbaru, jalankan <b>setupAppEnvironment</b>, lalu buat versi deployment baru.</span></div>'
          : A.kosong('error', x.message);
    });

    /* ---------------- status asisten AI & mode template ---------------- */
    function htmlStatusAi() {
      var k = keadaanAi(), x = D.ai || {}, ke = opsi.bukaAsistenAi;
      var mic = SR ? '' : ' Dikte suara tidak didukung browser ini; pakai Chrome atau Edge terbaru.';
      var tombol = function (t) { return ke ? '<br><button class="btn btn-garis btn-kecil" type="button" data-ke-ai><span class="ms">settings</span>' + t + '</button>' : ''; };
      var bahan = st.jenis === 'webinar' ? 'materi webinar yang Anda unggah' : 'catatan & isian Anda';
      if (k === 'siap') return '<div class="info-kotak"><span class="ms">auto_awesome</span><span><b>Asisten AI siap</b>' +
        (x.batas ? ' · kuota hari ini ' + x.pakai + ' dari ' + x.batas : '') + (x.penyedia ? ' · ' + e(x.penyedia) : '') +
        '. AI hanya mengusulkan kalimat dari ' + bahan + '; bandingkan dulu sebelum dipakai.' + mic + '</span></div>';
      if (k === 'habis') return '<div class="info-kotak kuning"><span class="ms">hourglass_empty</span><span><b>Kuota AI hari ini habis</b> (' + x.pakai + ' dari ' + x.batas + '). ' +
        '<b>Mode template:</b> dokumen tetap disusun dari catatan & isian apa adanya. Kuota pulih besok, atau naikkan batasnya di tab Asisten AI.' + mic + tombol('Atur batas AI') + '</span></div>';
      if (k === 'kunci') return '<div class="info-kotak kuning"><span class="ms">key</span><span><b>Asisten AI belum punya penyedia dengan kunci API.</b> ' +
        '<b>Mode template:</b> dokumen disusun dari catatan & isian apa adanya.' + mic + tombol('Atur penyedia AI') + '</span></div>';
      return '<div class="info-kotak kuning"><span class="ms">smart_toy</span><span><b>Asisten AI mati.</b> <b>Mode template:</b> dokumen disusun dari catatan & isian apa adanya. ' +
        'Nyalakan asisten AI untuk memakai Susun dengan asisten AI dan Rapikan (AI).' + mic + tombol('Nyalakan asisten AI') + '</span></div>';
    }
    function alasanAi() {
      return { habis: 'Kuota AI hari ini habis — mode template', kunci: 'Belum ada penyedia AI dengan kunci API — mode template', mati: 'Asisten AI mati — mode template' }[keadaanAi()] || '';
    }
    function aturTombolAi() {
      var siap = keadaanAi() === 'siap', alasan = alasanAi();
      $$('[data-ai],[data-aif],[data-draf],[data-susun-ai]', w).forEach(function (b) {
        if ($('.putar', b)) return;                                  // sedang memproses (A.sibuk)
        b.disabled = !siap; b.title = siap ? (b.getAttribute('data-judul') || '') : alasan;
      });
    }
    function gambarStatusAi() {
      $$('[data-ai-status]', w).forEach(function (box) {
        box.innerHTML = htmlStatusAi();
        var b = $('[data-ke-ai]', box); if (b) b.onclick = function () { hentikanDikte(); opsi.bukaAsistenAi(); };
      });
      aturTombolAi();
    }
    /** galat dari rute AI → mode template (teks tidak berubah) */
    function gagalAi(r) {
      D.ai = D.ai || { aktif: true, siap: true, pakai: 0, batas: 0, penyedia: '' };
      if (r.code === 'KUOTA') { D.ai.pakai = Math.max(D.ai.pakai, D.ai.batas || 1); if (!D.ai.batas) D.ai.batas = D.ai.pakai; toast('Kuota AI hari ini habis. Mode template: teks tetap apa adanya.', 'info'); }
      else if (r.code === 'AI_MATI') { D.ai.aktif = false; toast(r.message, 'info'); }
      else if (r.code === 'AI_KUNCI') { D.ai.siap = false; toast(r.message, 'info'); }
      else if (r.code === 'KOSONG' || r.code === 'VALIDASI') toast(r.message, 'info');
      else toast(r.message + ' Teks tetap seperti semula.', 'galat');
      gambarStatusAi();
    }
    /** tombol Dikte + Rapikan (AI) di bawah setiap kolom uraian formulir (kecuali daftar tautan bukti) */
    function pasangAlatForm(akar) {
      $$('textarea', akar).forEach(function (ta) {
        if (ta.name === 'bukti' || ta.readOnly) return;
        var lb = ta.closest('.bidang') ? $('label', ta.closest('.bidang')) : null, label = lb ? lb.textContent.replace('*', '').trim() : ta.name;
        var bar = document.createElement('div'); bar.className = 'dk-alat';
        bar.innerHTML = '<span class="dk-dengar" aria-live="polite"></span>' + tombolMic() + tombolRapikan('data-aif="' + e(ta.name) + '"');
        var setelah = ta.nextElementSibling && ta.nextElementSibling.classList.contains('bantu') ? ta.nextElementSibling : ta;   // petunjuk kolom tetap tepat di bawah kolom
        setelah.insertAdjacentElement('afterend', bar);
        var mic = $('[data-mic]', bar); if (mic) mic.onclick = function () { mulaiDikte(ta, mic, $('.dk-dengar', bar), aktif); };
        $('[data-aif]', bar).onclick = function () {
          rapikan(ta.value, label, function (v) { ta.value = v; ta.dispatchEvent(new Event('input', { bubbles: true })); }, this);
        };
      });
    }

    /* ---------------- 1. BERANDA: pilih jenis + riwayat + pengaturan ---------------- */
    /** keluar mode edit. Edit yang dibuka dari Riwayat membawa isiannya sendiri → dibuang agar dokumen baru tidak ikut terisi.
     *  Mode edit otomatis sesudah dokumen baru disimpan (baru: true) → isian & catatan pilihan Anda tetap. */
    function keluarEdit() {
      if (!st.edit) return;
      if (!st.edit.baru) { delete st.isian[st.edit.jenis]; st.pilih = {}; st.pemilih = null; st.sumber = undefined; st.webLhPilih = {}; }
      st.edit = null; st.sisa = null;
    }
    function beranda() {
      hentikanDikte();
      keluarEdit();
      var I = D.info, nPilih = Object.keys(st.pilih).length;
      w.innerHTML = '<div class="info-kotak kuning dk-peringatan"><span class="ms">shield</span><span><b>Jangan memasukkan isi dokumen rahasia.</b> Teks dokumen disimpan sebagai berkas PDF & Word privat di Google Drive Anda. Bila Anda memakai asisten AI, kalimatnya dikirim ke penyedia AI pihak ketiga (tautan, email, NIP, dan nomor telepon disamarkan dulu). Dikte suara memakai pengenal suara bawaan browser. NIP tidak disimpan.</span></div>' +
        '<div data-ai-status class="dk-ai-status"></div>' +
        (nPilih ? '<div class="info-kotak" style="margin-bottom:16px"><span class="ms">checklist</span><span><b>' + nPilih + ' catatan</b> dari Catatan Harian sudah dipilih. Pilih jenis dokumennya.</span></div>' : '') +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">edit_document</span>Dokumen dari catatan</h2><p>Isinya hanya dari catatan & isian Anda, tidak dikarang. Bagian yang belum ada ditandai <b>' + e(KOSONG) + '</b>. Hasilnya bisa disalin, diunduh Word, atau disimpan PDF.</p></div></div><div class="dk-jenis-grid">' +
        I.urut.map(function (j) {
          return '<button type="button" class="dk-jenis" data-jenis="' + e(j) + '"><span class="ms">' + IKON[j] + '</span><b>' + e(I.jenis[j].label) + '</b><small>' + e(KET[j]) + '</small>' +
            (I.jenis[j].sementara ? '<span class="lencana kuning">Susunan sementara</span>' : '') + (!I.template[j] ? '<span class="lencana merah">Template belum ada</span>' : '') +
            (j === 'webinar' && I.webinar_belum ? '<span class="lencana kuning">' + I.webinar_belum + ' sertifikat belum ada laporan</span>' : '') + '</button>';
        }).join('') + '</div></section>' +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">history</span>Riwayat dokumen</h2><p>PDF dan Word tersimpan privat di folder Google Drive "Dokumen-Dinas". Tekan <b>Edit</b> untuk mengubah isi dokumen; PDF dan Word-nya dibuat ulang.</p></div></div>' +
        (I.edit_siap === false ? '<div class="info-kotak kuning" style="margin-bottom:12px"><span class="ms">build</span><span>Fitur edit dokumen butuh satu langkah lagi: buka <b>editor Apps Script</b> → jalankan <b>setupAppEnvironment</b> sekali (versi 2.6.0), lalu muat ulang halaman ini.</span></div>' : '') +
        '<div id="dk-riwayat"></div></section>' +
        '<section class="panel"><details class="dk-atur" id="dk-atur"><summary><span class="ms">tune</span>Pengaturan dokumen: profil, template, bukti otomatis, dasar hukum webinar</summary><div id="dk-atur-isi"></div></details></section>';
      $$('[data-jenis]', w).forEach(function (b) { b.onclick = function () { bukaForm(b.getAttribute('data-jenis')); }; });
      var boxR = $('#dk-riwayat', w);
      if (D.riwayat) gambarRiwayat(boxR); else boxR.innerHTML = A.kosong('hourglass_empty', 'Memuat riwayat…');
      if (D.riwayatJanji || !D.riwayat) (D.riwayatJanji || muatRiwayat()).then(function () { if (aktif() && document.body.contains(boxR)) gambarRiwayat(boxR); });
      $('#dk-atur', w).addEventListener('toggle', function () { if (this.open && !$('#dk-atur-isi', w).childElementCount) gambarPengaturan($('#dk-atur-isi', w)); });
      gambarStatusAi();
    }

    function gambarRiwayat(box) {
      var l = D.riwayat || [];
      if (!l.length) { box.innerHTML = A.kosong('description', 'Belum ada dokumen.'); return; }
      box.innerHTML = '<div class="daftar-item">' + l.slice(0, 60).map(function (r) {
        return '<div class="item" data-rid="' + e(r.id) + '"><span class="gambar" style="width:44px;height:44px"><span class="ms">' + (IKON[r.jenis] || 'description') + '</span></span>' +
          '<span class="badan"><b>' + e(r.judul || r.label) + '</b><small>' + e(r.label + ' · ' + tglPendek(r.tanggal) + (r.nomor ? ' · No. ' + r.nomor : '') + (r.jumlah_catatan ? ' · ' + r.jumlah_catatan + ' catatan' : '')) + '</small>' +
          ((r.jumlah_bukti || r.diubah || r.foto) ? '<span class="ek-lencana">' + (r.jumlah_bukti ? '<span class="lencana hijau">Bukti ' + r.jumlah_bukti + ' catatan</span>' : '') +
            (r.diubah ? '<span class="lencana biru">Diubah ' + e(tglPendek(String(r.diubah).slice(0, 10))) + '</span>' : '') + (r.foto ? '<span class="lencana abu">Foto</span>' : '') + '</span>' : '') + '</span>' +
          '<span class="ujung"><button class="btn btn-garis btn-kecil" type="button" data-edit title="Ubah isi dokumen; PDF dan Word dibuat ulang"><span class="ms">edit</span>Edit</button>' +
          '<button class="btn btn-garis btn-kecil" type="button" data-unduh="pdf"><span class="ms">picture_as_pdf</span>PDF</button><button class="btn btn-garis btn-kecil" type="button" data-unduh="docx"><span class="ms">description</span>Word</button>' +
          '<button class="btn btn-ikon mini merah" type="button" data-hapus aria-label="Hapus dokumen" title="Hapus dokumen"><span class="ms">delete</span></button></span></div>';
      }).join('') + '</div>' + (l.length > 60 ? '<p style="font-size:13px;color:var(--abu);margin-top:10px">Menampilkan 60 dari ' + l.length + ' dokumen.</p>' : '');
      box.onclick = function (ev) {
        var it = ev.target.closest('[data-rid]'); if (!it) return;
        var id = it.getAttribute('data-rid'), r = l.filter(function (z) { return z.id === id; })[0];
        var ed = ev.target.closest('[data-edit]');
        if (ed) return bukaEdit(id, ed);                                   // v2.6.0
        var u = ev.target.closest('[data-unduh]');
        if (u) {
          A.sibuk(u, true);
          api('dok.unduh', { id: id, format: u.getAttribute('data-unduh') }, { timeout: 90000 }).then(function (x) {
            A.sibuk(u, false);
            if (!x.ok) return toast(x.message, 'galat');
            unduhB64(x.data); toast('Berkas diunduh.');
          });
        }
        if (ev.target.closest('[data-hapus]') && r) {
          A.konfirmasi('Hapus dokumen?', '"' + (r.judul || r.label) + '" dihapus dari riwayat dan berkasnya dipindah ke sampah Google Drive.' + (r.jumlah_bukti ? ' Tautan bukti di ' + r.jumlah_bukti + ' catatan tetap ada, tetapi tidak bisa dibuka setelah sampah dikosongkan.' : ''), 'Hapus', true).then(function (ya) {
            if (!ya) return;
            api('dok.hapus', { id: id }).then(function (x) {
              toast(x.message, x.ok ? '' : 'galat');
              if (x.ok) muatRiwayat(true).then(function () { if (aktif()) gambarRiwayat(box); });
            });
          });
        }
      };
    }

    function gambarPengaturan(box) {
      var I = D.info, P = I.profil;
      box.innerHTML = '<div class="dk-sub"><span class="ms">badge</span>Profil penanda tangan</div>' +
        '<form id="dk-profil" class="grid-form" novalidate>' +
        A.bidang({ k: 'nama', label: 'Nama', nilai: P.nama, maks: 120 }) + A.bidang({ k: 'jabatan', label: 'Jabatan', nilai: P.jabatan, maks: 200 }) +
        A.bidang({ k: 'pangkat_golongan', label: 'Pangkat/golongan', nilai: P.pangkat_golongan, maks: 80, placeholder: 'mis. Penata, III/c' }) + A.bidang({ k: 'kota', label: 'Kota', nilai: P.kota, maks: 60 }) +
        '<div class="penuh" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn btn-utama btn-kecil" type="submit"><span class="ms">save</span>Simpan profil</button><small style="color:var(--abu)">Terisi otomatis di setiap dokumen dan tetap bisa diubah per dokumen. NIP sengaja tidak disimpan.</small></div></form>' +
        '<div class="dk-sub"><span class="ms">fact_check</span>Bukti otomatis</div>' +
        A.bidang({ k: 'bukti_otomatis', tipe: 'saklar', label: 'Jadikan PDF dokumen sebagai bukti catatan sumber', bantu: 'Hanya untuk catatan yang belum punya bukti. Bukti yang sudah ada tidak pernah ditimpa. Bisa diubah per dokumen.', nilai: I.bukti_otomatis, penuh: true }) +
        '<div class="dk-sub"><span class="ms">gavel</span>Dasar hukum laporan webinar</div>' + htmlLandasanForm() +
        '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px"><button class="btn btn-utama btn-kecil" type="button" data-lh-simpan><span class="ms">save</span>Simpan daftar</button></div>' +
        '<div class="dk-sub"><span class="ms">article</span>Template Google Docs</div>' +
        '<p style="font-size:13px;color:var(--abu-2);margin-bottom:6px">Template bawaan mengikuti contoh resmi (Arial 12, margin 2,54 cm; nota dinas folio, lainnya A4). Ubah tampilannya langsung di Google Docs, tetapi biarkan placeholder seperti <code>{{hal}}</code> tetap ada. Untuk memakai dokumen Anda sendiri, tempel tautannya.</p>' +
        I.urut.map(function (j) {
          var t = I.template[j];
          return '<div class="dk-tpl" data-tj="' + e(j) + '"><span class="nama"><b>' + e(I.jenis[j].label) + '</b><small>' + (t ? e(t.judul + ' · versi ' + t.versi) : 'Belum ada template') + '</small>' +
            (t && t.usang ? '<span class="lencana kuning">Tata letak lama: tekan Buat ulang bawaan</span>' : '') + '</span>' +
            (t ? '<a class="btn btn-garis btn-kecil" href="' + e(t.url) + '" target="_blank" rel="noopener"><span class="ms">open_in_new</span>Buka di Google Docs</a>' : '') +
            '<button class="btn btn-garis btn-kecil" type="button" data-tganti><span class="ms">swap_horiz</span>Pakai dokumen saya</button>' +
            '<button class="btn btn-garis btn-kecil" type="button" data-tbawaan><span class="ms">restart_alt</span>Buat ulang bawaan</button></div>' +
            '<details style="margin:-4px 0 6px"><summary style="font-size:12.5px;color:var(--abu);cursor:pointer">Placeholder ' + e(I.jenis[j].label) + '</summary><div class="dk-pl">' +
            I.kolom[j].concat((I.khusus || {})[j] || []).map(function (k) { return e('{{' + k[0] + '}}') + ' = ' + e(k[1]) + (k[2] ? ' (multi-baris)' : ''); }).join('<br>') + '</div></details>';
        }).join('');
      $('#dk-profil', box).onsubmit = function (ev) {
        ev.preventDefault();
        var f = this, b = $('[type=submit]', f); A.sibuk(b, true);
        api('dok.profil', A.ambil(f)).then(function (r) {
          A.sibuk(b, false);
          if (!r.ok) { if (r.data && r.data.galat) A.tandaiGalat(f, r.data.galat); return toast(r.message, 'galat'); }
          D.info.profil = r.data; toast(r.message);
        });
      };
      $('[data-lh-simpan]', box).onclick = function () {
        var b = this; A.sibuk(b, true);
        simpanLandasan($('[name=lh_daftar]', box)).then(function (ok) { A.sibuk(b, false); if (ok && aktif()) $('[name=lh_daftar]', box).value = teksDaftarLh(); });
      };
      $('[name=bukti_otomatis]', box).onchange = function () {
        var cb = this, on = cb.checked;
        api('dok.setelan', { bukti_otomatis: on }).then(function (r) {
          if (!r.ok) { cb.checked = !on; return toast(r.message, 'galat'); }
          D.info.bukti_otomatis = on; toast(r.message);
        });
      };
      $$('[data-tj]', box).forEach(function (row) {
        var j = row.getAttribute('data-tj');
        var selesai = function (r) {
          if (!r.ok) return toast((r.data && r.data.galat && r.data.galat.doc) || r.message, 'galat');
          D.info = r.data; toast(r.message, /tidak dikenal/.test(r.message) ? 'info' : '');
          if (aktif()) gambarPengaturan(box);
        };
        $('[data-tbawaan]', row).onclick = function () {
          var b = this;
          A.konfirmasi('Buat ulang template bawaan?', 'Template ' + D.info.jenis[j].label + ' baru dibuat di folder Dokumen-Dinas/Template dan langsung dipakai. Template lama tidak dihapus.', 'Buat ulang').then(function (ya) {
            if (!ya) return;
            A.sibuk(b, true);
            api('dok.template', { jenis: j, bawaan: true }, { timeout: 90000 }).then(function (r) { A.sibuk(b, false); selesai(r); });
          });
        };
        $('[data-tganti]', row).onclick = function () {
          A.modal({ judul: 'Pakai Google Docs saya: ' + D.info.jenis[j].label,
            isi: '<p style="font-size:13.5px;color:var(--abu-2);margin-bottom:12px">Tempel tautan Google Docs milik akun pemilik aplikasi. Dokumen harus memuat placeholder (mis. <code>{{' + e(D.info.kolom[j][0][0]) + '}}</code>). Berkas Word (.docx) buka dulu di Google Docs lalu <b>File → Simpan sebagai Google Dokumen</b>.</p>' +
              A.bidang({ k: 'doc', label: 'Tautan atau ID Google Docs', placeholder: 'https://docs.google.com/document/d/…/edit' }),
            tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">check</span>Pakai', kelas: 'btn-utama', aksi: function (m) {
              return api('dok.template', { jenis: j, doc: $('[name=doc]', m.isi).value }, { timeout: 60000 }).then(function (r) {
                if (!r.ok && r.data && r.data.galat) { A.tandaiGalat(m.isi, r.data.galat); return false; }
                selesai(r); return r.ok;
              });
            } }] });
        };
      });
    }

    /* ---------------- 2. FORMULIR ---------------- */
    /* ---------------- v2.6.0: EDIT DARI RIWAYAT ---------------- */
    function htmlEdit() {
      if (!st.edit) return '';
      return '<div class="info-kotak dk-edit"><span class="ms">edit_document</span><span><b>Mode edit: ' + e(st.edit.judul || '') + '</b><br>' +
        'Menyimpan membuat ulang PDF dan Word dokumen ini di riwayat yang sama; berkas versi sebelumnya dipindah ke sampah Google Drive. Perubahan yang dibuat langsung di Google Docs tidak ikut.' +
        '<br><button class="btn btn-garis btn-kecil" type="button" data-batal-edit><span class="ms">close</span>Selesai / batalkan edit</button></span></div>';
    }
    function pasangEditBar() { var b = $('[data-batal-edit]', w); if (b) b.onclick = function () { simpanIsian(); beranda(); }; }
    /** buka dokumen dari riwayat untuk diedit: isian tersimpan → pratinjau; dokumen lama → disusun ulang (+ uraian dari Word lama) */
    function bukaEdit(id, b) {
      if (!id) return;
      hentikanDikte();
      if (b) A.sibuk(b, true);
      api('dok.muat', { id: id }, { timeout: 120000 }).then(function (r) {
        if (b) A.sibuk(b, false);
        if (!aktif()) return;
        if (!r.ok) {
          if (r.code === 'SETUP') return toast('Fitur edit butuh satu langkah lagi: jalankan setupAppEnvironment (versi 2.6.0) di editor Apps Script.', 'galat');
          if (r.code === 'NOT_FOUND' && /Aksi tidak dikenal/.test(r.message || '')) return toast('Apps Script belum diperbarui ke versi 2.6.0. Tempel berkas Apps Script terbaru lalu buat versi deployment baru.', 'galat');
          return toast(r.message, 'galat');
        }
        var x = r.data, j = x.riwayat.jenis, R = x.susun, cat = (R && R.catatan_ids) || [];
        keluarEdit();
        st.edit = { id: x.riwayat.id, jenis: j, judul: x.riwayat.judul || x.riwayat.label, sertifikat_id: String(x.riwayat.sertifikat_id || ''), lama: x.mode === 'lama' };
        st.jenis = j; st.isian[j] = x.isian || {}; st.isianTerakhir = x.isian || {};
        st.pilih = {}; cat.forEach(function (c) { st.pilih[c] = 1; });
        var xi = st.isian[j];
        st.pemilih = xi.rentang_dari && xi.rentang_sampai ? { dari: xi.rentang_dari, sampai: xi.rentang_sampai, skp: '' } : null;
        st.sumber = j === 'notula' ? (cat[0] || '') : undefined; st.oto = {}; st.sisa = null;
        if (j === 'webinar') {
          st.webSert = String(xi.sertifikat_id || (R && R.sertifikat_id) || st.edit.sertifikat_id); st.webSemua = false; st.webLhPilih = {};
          (xi.landasan_pilih || []).forEach(function (t) { st.webLhPilih[kunciLh(t)] = 1; });
        }
        if (R) { st.susun = R; st.nilai = JSON.parse(JSON.stringify(R.nilai)); st.dibuat = null; st.bukti = !!D.info.bukti_otomatis; pratinjau(); window.scrollTo(0, 0); }
        else { toast((x.info || []).join(' '), 'info'); bukaForm(j); }
      });
    }
    /** isian formulir yang disimpan bersama dokumen (untuk edit berikutnya). NIP tidak pernah ikut. */
    function isianSimpan(jenis) {
      var o = {}, src = st.isianTerakhir || st.isian[jenis] || {};
      Object.keys(src).forEach(function (k) { if (k !== 'nip' && k.indexOf('dk_') !== 0 && k.indexOf('p_') !== 0) o[k] = src[k]; });
      return o;
    }

    function bukaForm(jenis) {
      hentikanDikte();
      if (jenis === 'webinar') return bukaWebinar();                     // v2.5.0
      if (st.nilai && st.jenis === jenis) st.sisa = { jenis: jenis, nilai: st.nilai };   // v2.6.0: uraian pratinjau dipertahankan bila isian kosong
      st.jenis = jenis; st.susun = null; st.nilai = null; st.dibuat = null;
      var I = D.info, P = I.profil, x = st.isian[jenis] || {}, hari = hariIni(), skpList = opsi.skp || [];
      var nilai = function (k, def) { return x[k] !== undefined ? x[k] : def; };
      var B = function (o) { o.nilai = nilai(o.k, o.nilai === undefined ? '' : o.nilai); return A.bidang(o); };
      var ttd = function (pakaiJabatan, pakaiKota) {
        return '<div class="dk-sub penuh"><span class="ms">draw</span>Penanda tangan</div>' +
          (pakaiKota ? B({ k: 'kota', label: 'Kota', nilai: P.kota, maks: 60 }) + B({ k: 'tanggal_ttd', label: 'Tanggal tanda tangan', tipe: 'date', nilai: jenis === 'notula' ? '' : hari, bantu: jenis === 'notula' ? 'Kosong = tanggal rapat' : '' }) : '') +
          (pakaiJabatan ? B({ k: 'jabatan_ttd', label: 'Jabatan', nilai: P.jabatan, maks: 200 }) : '') +
          B({ k: 'nama', label: jenis === 'notula' ? 'Nama notulis' : 'Nama', nilai: P.nama, maks: 120 }) + B({ k: 'pangkat', label: 'Pangkat/golongan', nilai: P.pangkat_golongan, maks: 80 }) +
          '<div class="bidang"><label for="dk-nip">NIP</label><input id="dk-nip" name="nip" inputmode="numeric" autocomplete="off" maxlength="30" value=""><span class="bantu">Diketik setiap kali, tidak disimpan.</span><span class="galat"></span></div>';
      };
      var form = '', tandaTangan = '';
      if (jenis === 'nota') {
        form = B({ k: 'yth', label: 'Yth.', wajib: true, maks: 300, placeholder: 'mis. Kepala Dinas Perhubungan' }) + B({ k: 'dari', label: 'Dari', nilai: P.jabatan, maks: 300 }) +
          B({ k: 'tanggal', label: 'Tanggal', tipe: 'date', nilai: hari, wajib: true }) + B({ k: 'nomor', label: 'Nomor', maks: 120, bantu: 'Belum ada acuan format nomor. Ketik sesuai buku agenda kantor.' }) +
          B({ k: 'sifat', label: 'Sifat', maks: 60 }) + B({ k: 'lampiran', label: 'Lampiran', maks: 120 }) +
          B({ k: 'hal', label: 'Hal', wajib: true, maks: 300, penuh: true }) +
          B({ k: 'tembusan', label: 'Tembusan', tipe: 'textarea', baris: 2, penuh: true, bantu: 'Satu penerima per baris. Ketik "-" bila tidak ada.' }) +
          B({ k: 'isi', label: 'Isi pokok', tipe: 'textarea', baris: 5, penuh: true, bantu: 'Ketik atau dikte poinnya, atau ambil poin dari catatan di bawah. Poin catatan ditambahkan setelah isi pokok, dikelompokkan per RHK.' });
        tandaTangan = ttd(true, false);
      } else if (jenis === 'notula') {
        var semua = (opsi.catatan || []).slice().sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : 0; });
        if (st.sumber === undefined) {                                   // pertama kali: catatan yang dipilih dari Catatan Harian (paling awal)
          var dipilih = semua.filter(function (r) { return st.pilih[r.id]; });
          st.sumber = dipilih.length ? dipilih[dipilih.length - 1].id : '';
        }
        var daftar = semua.slice(0, 150);
        if (st.sumber && !daftar.some(function (r) { return r.id === st.sumber; })) daftar = semua.filter(function (r) { return r.id === st.sumber; }).concat(daftar);
        form = B({ k: 'dk_sumber', label: 'Ambil dari catatan (opsional)', tipe: 'select', penuh: true, nilai: st.sumber || '',
            opsi: [['', 'Tidak usah']].concat(daftar.map(function (r) { return [r.id, tglPendek(r.tanggal) + ' · ' + String(r.kegiatan || '').slice(0, 90)]; })),
            bantu: 'Nama rapat, tanggal, dan poin pembahasan langsung terisi dari catatan (bisa diubah). Catatan pribadi tidak pernah ikut.' +
              (Object.keys(st.pilih).length > 1 ? ' Notula memakai satu catatan.' : '') }) +
          B({ k: 'rapat', label: 'Sidang/rapat', wajib: true, maks: 300, penuh: true }) +
          B({ k: 'tanggal', label: 'Tanggal rapat', tipe: 'date', wajib: true }) + B({ k: 'tempat', label: 'Tempat', maks: 200 }) +
          B({ k: 'jam_mulai', label: 'Jam mulai', tipe: 'time' }) + B({ k: 'jam_selesai', label: 'Jam selesai', tipe: 'time' }) +
          B({ k: 'undangan', label: 'Surat undangan', maks: 200, penuh: true, placeholder: 'Nomor dan tanggal surat undangan' }) +
          B({ k: 'acara', label: 'Acara', tipe: 'textarea', baris: 3, penuh: true, bantu: 'Satu acara per baris; diberi nomor otomatis.' }) +
          B({ k: 'ketua', label: 'Ketua (pimpinan rapat)', maks: 200 }) + B({ k: 'sekretaris', label: 'Sekretaris', maks: 200 }) +
          B({ k: 'pencatat', label: 'Pencatat', maks: 200, bantu: 'Kosong = nama notulis.' }) +
          B({ k: 'peserta', label: 'Peserta', tipe: 'textarea', baris: 4, penuh: true, bantu: 'Satu peserta per baris; diberi nomor otomatis.' }) +
          B({ k: 'pembahasan', label: 'Poin pembahasan', tipe: 'textarea', baris: 5, penuh: true, bantu: 'Ketik atau dikte poin rapatnya. Asisten AI bisa merapikannya jadi daftar bernomor.' }) +
          B({ k: 'kesimpulan', label: 'Kesimpulan/tindak lanjut', tipe: 'textarea', baris: 3, penuh: true });
        tandaTangan = ttd(false, true);
      } else if (jenis === 'laporan') {
        form = B({ k: 'tentang', label: 'Nama kegiatan', wajib: true, maks: 300, penuh: true, placeholder: 'Ditulis setelah "LAPORAN TENTANG"' }) + B({ k: 'tempat', label: 'Tempat', maks: 200 }) +
          '<span></span>' + B({ k: 'latar', label: 'Umum/latar belakang', tipe: 'textarea', baris: 3, penuh: true }) +
          B({ k: 'landasan', label: 'Landasan hukum / dasar kegiatan', tipe: 'textarea', baris: 3, penuh: true, bantu: 'Satu dasar per baris; diberi nomor otomatis. Asisten AI tidak pernah mengisi bagian ini.' }) +
          B({ k: 'maksud', label: 'Maksud dan tujuan', tipe: 'textarea', baris: 3, penuh: true }) +
          B({ k: 'kegiatan', label: 'Kegiatan yang dilaksanakan (tambahan)', tipe: 'textarea', baris: 3, penuh: true, bantu: 'Catatan yang dipilih di bawah otomatis ditambahkan, dikelompokkan per RHK.' }) +
          B({ k: 'hasil', label: 'Hasil yang dicapai', tipe: 'textarea', baris: 4, penuh: true, bantu: 'Kosong = diambil dari uraian/output catatan yang dipilih.' }) +
          B({ k: 'bukti', label: 'Tautan bukti', tipe: 'textarea', baris: 2, penuh: true, bantu: 'Satu tautan https:// per baris. Kosong = tautan bukti dari catatan yang dipilih.' }) +
          B({ k: 'kesimpulan', label: 'Kesimpulan dan saran', tipe: 'textarea', baris: 3, penuh: true }) +
          B({ k: 'penutup', label: 'Penutup', tipe: 'textarea', baris: 2, penuh: true, placeholder: 'Tulis kalimat penutup sesuai kebiasaan kantor' });
        tandaTangan = ttd(true, true);
      } else {
        var thIni = +hari.slice(0, 4), blIni = +hari.slice(5, 7), a0 = st.awal || {};
        var skpOps = skpList.map(function (s) { return [s.id, s.nama + (s.status === 'Arsip' ? ' (arsip)' : '')]; });
        var skpAwal = a0.skp_id || (skpList.filter(function (s) { return s.status !== 'Arsip' && hari >= s.periode_awal && hari <= s.periode_akhir; })[0] || skpList[0] || {}).id || '';
        var blAwal = a0.sampai ? +String(a0.sampai).slice(5, 7) : blIni, thAwal = a0.sampai ? +String(a0.sampai).slice(0, 4) : thIni;
        form = (skpList.length ? B({ k: 'skp_id', label: 'SKP', tipe: 'select', opsi: skpOps, nilai: skpAwal, wajib: true, penuh: true }) : '<div class="info-kotak kuning penuh"><span class="ms">info</span><span>Belum ada SKP. Tambahkan di tab Kelola SKP.</span></div>') +
          B({ k: 'periode', label: 'Periode', tipe: 'select', opsi: [['bulan', 'Bulanan'], ['triwulan', 'Triwulan'], ['tahun', 'Setahun']], nilai: 'bulan' }) +
          B({ k: 'tahun', label: 'Tahun', tipe: 'number', nilai: thAwal, atribut: ' min="2000" max="2100"' }) +
          B({ k: 'bulan', label: 'Bulan', tipe: 'select', opsi: BULAN.map(function (b, i) { return [String(i + 1), b]; }), nilai: String(blAwal) }) +
          B({ k: 'triwulan', label: 'Triwulan', tipe: 'select', opsi: [['1', 'Triwulan I (Jan–Mar)'], ['2', 'Triwulan II (Apr–Jun)'], ['3', 'Triwulan III (Jul–Sep)'], ['4', 'Triwulan IV (Okt–Des)']], nilai: String(Math.ceil(blAwal / 3)) }) +
          '<div class="info-kotak penuh"><span class="ms">info</span><span>Ringkasan per RHK disusun dari catatan yang terhubung ke SKP ini pada periode tersebut. Realisasi memakai cara hitung Rekap SKP (alat bantu, bukan angka resmi e-Kinerja BKN). Susunan narasi ini <b>sementara</b> karena belum ada contoh resmi.</span></div>' +
          B({ k: 'kendala', label: 'Kendala', tipe: 'textarea', baris: 3, penuh: true }) + B({ k: 'tindak_lanjut', label: 'Tindak lanjut', tipe: 'textarea', baris: 3, penuh: true });
        tandaTangan = ttd(true, true);
      }
      var pakaiCatatan = jenis === 'nota' || jenis === 'laporan';
      var judulPemilih = jenis === 'nota' ? 'Atau ambil poin dari catatan' : 'Catatan yang dipakai';
      var ketPemilih = jenis === 'nota' ? 'Poin catatan terpilih ditambahkan setelah isi pokok, dikelompokkan per RHK.' : 'Pilih catatan pada rentang tanggal. Poin dikelompokkan per RHK; catatan tanpa SKP ditandai.';
      w.innerHTML = '<div class="dk-langkah"><button class="btn btn-garis btn-kecil" type="button" id="dk-kembali"><span class="ms">arrow_back</span>' + (st.edit ? 'Batal edit' : 'Pilih jenis lain') + '</button><span class="judul"><span class="ms">' + IKON[jenis] + '</span>' + e(I.jenis[jenis].label) + '</span>' +
        (I.jenis[jenis].sementara ? '<span class="lencana kuning">Susunan sementara</span>' : '') + '</div>' +
        htmlEdit() +
        '<div data-ai-status class="dk-ai-status"></div>' +
        '<form id="dk-form" novalidate><section class="panel" style="margin-bottom:20px"><div class="grid-form">' + form + '</div></section>' +
        (pakaiCatatan ? '<section class="panel dk-pemilih" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">task_alt</span>' + judulPemilih + ' (opsional)</h2>' +
          '<p>' + ketPemilih + ' Catatan pribadi tidak pernah ikut.</p></div><span class="lencana biru" id="dk-n-pilih"></span></div>' +
          (jenis === 'nota' ? '<label class="dk-cek" style="margin-bottom:12px"><input type="checkbox" name="pakai_output"' + (nilai('pakai_output', false) ? ' checked' : '') + '> Sertakan uraian/output catatan pada setiap poin</label>' : '') +
          '<div id="dk-pemilih"></div></section>' : '') +
        '<section class="panel" style="margin-bottom:20px"><div class="grid-form">' + tandaTangan + '</div></section>' +
        '<div class="dk-kaki"><button class="btn btn-garis" type="button" data-susun-ai data-judul="Susun dokumen, lalu asisten AI mengusulkan kalimat untuk bagian uraian (dibandingkan dulu sebelum dipakai)"><span class="ms">auto_awesome</span>Susun dengan asisten AI</button>' +
        '<button class="btn btn-utama" type="submit"><span class="ms">auto_stories</span>Susun dokumen</button></div></form>';
      $('#dk-kembali', w).onclick = function () { simpanIsian(); beranda(); };
      pasangEditBar();
      var f = $('#dk-form', w);
      if (jenis === 'narasi') {
        var aturPeriode = function () {
          var p = $('[name=periode]', f).value;
          $('[name=bulan]', f).closest('.bidang').style.display = p === 'bulan' ? '' : 'none';
          $('[name=triwulan]', f).closest('.bidang').style.display = p === 'triwulan' ? '' : 'none';
        };
        if (x.periode) $('[name=periode]', f).value = x.periode;
        $('[name=periode]', f).onchange = aturPeriode; aturPeriode();
      }
      if (jenis === 'notula') {
        var pilihSumber = $('[name=dk_sumber]', f);
        pilihSumber.onchange = function () { isiSumber(f, this.value); };
        if (st.sumber) isiSumber(f, st.sumber);
      }
      if (pakaiCatatan) pemilih($('#dk-pemilih', w));
      pasangAlatForm(f);
      f.onsubmit = function (ev) { ev.preventDefault(); susun(f, false); };
      $('[data-susun-ai]', w).onclick = function () { susun(f, true); };
      gambarStatusAi();
    }
    /** notula: isi nama rapat, tanggal, dan poin dari satu catatan. Kolom yang sudah diubah sendiri tidak ditimpa. */
    function isiSumber(f, id) {
      var r = id ? (opsi.catatan || []).filter(function (z) { return z.id === id; })[0] : null;
      var baru = r ? { rapat: String(r.kegiatan || ''), tanggal: String(r.tanggal || '').slice(0, 10), pembahasan: String(r.output || '') || String(r.kegiatan || '') } : { rapat: '', tanggal: '', pembahasan: '' };
      Object.keys(baru).forEach(function (k) {
        var el = $('[name=' + k + ']', f); if (!el) return;
        if (!el.value.trim() || (st.oto[k] && el.value === st.oto[k])) { el.value = baru[k]; st.oto[k] = baru[k]; }
      });
      st.sumber = r ? id : '';
    }
    function simpanIsian() {
      var f = $('#dk-form', w); if (!f || !st.jenis) return;
      var o = A.ambil(f); delete o.nip;                          // NIP tidak pernah disimpan, juga tidak di memori formulir
      ['p_dari', 'p_sampai', 'p_skp', 'dk_cat', 'dk_sumber', 'dk_sert', 'dk_semua', 'dk_lh', 'dk_lhm', 'dk_berkas'].forEach(function (k) { delete o[k]; });
      st.isian[st.jenis] = o;
    }


    /* ---------------- 2b. LAPORAN HASIL WEBINAR (v2.5.0; v2.6.0) ---------------- */
    var BELUM = '(belum diverifikasi)';
    /** v2.6.0: daftar dasar hukum = [{teks, belum}] (server lama: array teks) */
    function daftarLh() { return (D.info.landasan || []).map(function (x) { return typeof x === 'string' ? { teks: x, belum: false } : x; }); }
    function teksDaftarLh() { return daftarLh().map(function (x) { return (x.belum ? BELUM + ' ' : '') + x.teks; }).join('\n'); }
    function kunciLh(t) { return String(t || '').toLowerCase().replace(/[\s.,;:]+/g, ' ').trim(); }
    function htmlLandasanForm() {
      return '<p style="font-size:13px;color:var(--abu-2);margin-bottom:6px">Satu dasar hukum per baris. Daftar ini hanya <b>pilihan cepat</b>: di setiap laporan webinar Anda memilih yang sesuai atau mengetik yang lain. Yang diketik di laporan ikut tersimpan ke sini dengan awalan <b>' + e(BELUM) + '</b>; hapus awalan itu setelah nomor dan tahunnya Anda periksa. <b>AI tidak pernah menambah rujukan.</b></p>' +
        '<div class="bidang penuh"><label for="dk-lh-daftar">Daftar dasar hukum</label><textarea id="dk-lh-daftar" name="lh_daftar" style="min-height:140px" placeholder="mis. Undang-Undang Nomor … Tahun … tentang …">' + e(teksDaftarLh()) + '</textarea><span class="bantu">Penomoran ditambahkan otomatis di dokumen. Maks. 60 baris.</span><span class="galat"></span></div>';
    }
    /** simpan daftar dasar hukum dari textarea → Promise<boolean> */
    function simpanLandasan(ta) {
      return api('dok.setelan', { landasan: ta.value }).then(function (r) {
        if (!r.ok) { if (r.data && r.data.galat) A.tandaiGalat(ta.closest('.bidang').parentNode, { lh_daftar: r.data.galat.landasan }); toast(r.message, 'galat'); return false; }
        D.info.landasan = r.data.landasan || []; toast(r.message); return true;
      });
    }
    /** v2.6.0: tandai satu dasar hukum sudah diperiksa → Promise<boolean> */
    function verifLandasan(teks, b) {
      if (b) A.sibuk(b, true);
      return api('dok.setelan', { landasan_verif: teks }).then(function (r) {
        if (b) A.sibuk(b, false);
        if (!r.ok) { toast(r.message, 'galat'); return false; }
        D.info.landasan = r.data.landasan || []; toast(r.message); return true;
      });
    }
    function aturLandasan(selesai) {
      A.modal({ judul: 'Daftar dasar hukum laporan webinar', lebar: true, isi: htmlLandasanForm(),
        tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">save</span>Simpan', kelas: 'btn-utama', aksi: function (m) {
          return simpanLandasan($('[name=lh_daftar]', m.isi)).then(function (ok) { if (ok && selesai) selesai(); return ok; });
        } }] });
    }
    function sertDipilih() { return D.web && st.webSert ? D.web.sertifikat.filter(function (z) { return z.id === st.webSert; })[0] || null : null; }
    function materiDipilih() { return D.web && st.webSert ? D.web.materi.filter(function (m) { return m.sertifikat_id === st.webSert; }) : []; }
    function bukaWebinar() {
      if (st.nilai && st.jenis === 'webinar') st.sisa = { jenis: 'webinar', nilai: st.nilai };   // v2.6.0: uraian pratinjau dipertahankan
      st.jenis = 'webinar'; st.susun = null; st.nilai = null; st.dibuat = null;
      w.innerHTML = '<div class="dk-langkah"><button class="btn btn-garis btn-kecil" type="button" id="dk-kembali"><span class="ms">arrow_back</span>Pilih jenis lain</button><span class="judul"><span class="ms">' + IKON.webinar + '</span>' + e(D.info.jenis.webinar.label) + '</span></div>' +
        '<div class="skeleton" style="height:120px;margin-bottom:16px"></div><div class="skeleton" style="height:200px"></div>';
      $('#dk-kembali', w).onclick = function () { beranda(); };
      muatWeb(!!st.edit).then(function () {
        if (!aktif() || st.jenis !== 'webinar' || st.susun) return;
        if (st.webSert && !sertDipilih()) { toast('Sertifikat yang dipilih tidak ditemukan (mungkin sudah dihapus).', 'info'); st.webSert = ''; }
        var s0 = sertDipilih(); if (s0 && !s0.webinar) st.webSemua = true;
        var x0 = st.isian.webinar;                                          // v2.6.0: centang landasan dari isian tersimpan (edit)
        if (x0 && Array.isArray(x0.landasan_pilih) && !Object.keys(st.webLhPilih).length) x0.landasan_pilih.forEach(function (t) { st.webLhPilih[kunciLh(t)] = 1; });
        gambarWebinar();
      }).catch(function (x) {
        if (!aktif() || st.jenis !== 'webinar') return;
        $$('.skeleton', w).forEach(function (k) { k.remove(); });
        w.insertAdjacentHTML('beforeend', x.kode === 'SETUP'
          ? '<div class="info-kotak kuning"><span class="ms">build</span><span>Laporan webinar perlu satu langkah lagi: buka <b>editor Apps Script</b> → jalankan <b>setupAppEnvironment</b> sekali (versi 2.5.0), lalu muat ulang halaman ini.</span></div>'
          : x.kode === 'NOT_FOUND' ? '<div class="info-kotak kuning"><span class="ms">update</span><span>Apps Script belum diperbarui ke versi 2.5.0. Tempel berkas Apps Script terbaru, jalankan <b>setupAppEnvironment</b>, lalu buat versi deployment baru.</span></div>'
            : A.kosong('error', x.message));
      });
    }
    /** v2.6.0: pilihan sertifikat dikelompokkan "Belum ada laporan" / "Sudah ada laporan" (dihitung server) */
    function htmlPilihSert(daftar) {
      var label = function (z) {
        return String(z.nama).slice(0, 90) + ' · ' + (z.tanggal_mulai ? tglPendek(z.tanggal_mulai) : z.tahun || 'tanpa tanggal') + (z.siap ? '' : ' (belum lengkap)') + (z.materi ? ' · ' + z.materi + ' materi' : '');
      };
      var opsiH = function (l) { return l.map(function (z) { return '<option value="' + e(z.id) + '"' + (z.id === st.webSert ? ' selected' : '') + '>' + e(label(z)) + '</option>'; }).join(''); };
      var punya = function (z) { return sertSudahAda(z); };
      var belum = daftar.filter(function (z) { return !punya(z); }), sudah = daftar.filter(punya);
      return '<div class="bidang penuh"><label for="dk-sert-pilih">Sertifikat <span style="color:var(--merah)">*</span></label><select id="dk-sert-pilih" name="dk_sert" required>' +
        '<option value="">' + (daftar.length ? 'Pilih sertifikat…' : 'Belum ada sertifikat webinar') + '</option>' +
        (belum.length ? '<optgroup label="Belum ada laporan (' + belum.length + ')">' + opsiH(belum) + '</optgroup>' : '') +
        (sudah.length ? '<optgroup label="Sudah ada laporan (' + sudah.length + ')">' + opsiH(sudah) + '</optgroup>' : '') +
        '</select><span class="galat"></span></div>';
    }
    function gambarWebinar() {
      hentikanDikte();
      var I = D.info, P = I.profil, x = st.isian.webinar || {}, hari = hariIni(), W = D.web;
      var nilai = function (k, def) { return x[k] !== undefined ? x[k] : def; };
      var B = function (o) { o.nilai = nilai(o.k, o.nilai === undefined ? '' : o.nilai); return A.bidang(o); };
      var daftar = W.sertifikat.filter(function (z) { return st.webSemua || z.webinar || z.id === st.webSert; });
      var nWeb = W.sertifikat.filter(function (z) { return z.webinar; }).length, nBelum = W.sertifikat.filter(function (z) { return z.webinar && !z.laporan; }).length;
      w.innerHTML = '<div class="dk-langkah"><button class="btn btn-garis btn-kecil" type="button" id="dk-kembali"><span class="ms">arrow_back</span>' + (st.edit ? 'Batal edit' : 'Pilih jenis lain') + '</button><span class="judul"><span class="ms">' + IKON.webinar + '</span>' + e(I.jenis.webinar.label) + '</span></div>' +
        htmlEdit() +
        '<div data-ai-status class="dk-ai-status"></div>' +
        (!I.template.webinar ? '<div class="info-kotak kuning" style="margin-bottom:16px"><span class="ms">build</span><span>Template Laporan Hasil Webinar belum ada. Jalankan <b>setupAppEnvironment</b> sekali lagi, atau buka Pengaturan dokumen → Buat ulang bawaan.</span></div>' : '') +
        '<form id="dk-form" novalidate>' +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">workspace_premium</span>1. Sertifikat webinar</h2><p>Judul, penyelenggara, tanggal, jam pelatihan, dan nomor diambil dari data Sertifikat. Satu sertifikat satu laporan.</p></div></div>' +
        '<div class="dk-ringkas-lap"><span class="lencana biru">' + nWeb + ' sertifikat webinar</span>' + (nBelum ? '<span class="lencana kuning">' + nBelum + ' belum ada laporan</span>' : '<span class="lencana hijau">Semua sudah ada laporan</span>') + '</div>' +
        '<div class="grid-form" style="margin-top:12px">' + htmlPilihSert(daftar) +
        '<label class="dk-cek penuh"><input type="checkbox" name="dk_semua"' + (st.webSemua ? ' checked' : '') + '> Tampilkan semua sertifikat (bawaan: yang judulnya memuat webinar, seminar, talkshow, atau kuliah umum)</label></div>' +
        '<div id="dk-sert"></div></section>' +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">upload_file</span>2. Materi webinar</h2><p>Asisten AI menulis laporan <b>hanya dari teks materi ini</b>. Teks diambil di browser Anda lalu disimpan privat di Google Drive (folder Sertifikat/Materi).</p></div><span class="lencana biru" id="dk-n-mat"></span></div>' +
        '<div id="dk-materi"></div></section>' +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">gavel</span>3. Landasan hukum</h2><p>Disesuaikan per laporan: centang dari daftar pilihan cepat, atau ketik yang lain. AI tidak pernah menulis atau menambah rujukan.</p></div></div><div id="dk-lh"></div></section>' +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">task_alt</span>4. Kinerja Harian, foto, dan SKP (opsional)</h2><p>Pilih catatan Kinerja Harian kegiatan ini: kolase <b>foto dokumentasinya</b> dilampirkan di halaman terakhir laporan. Laporan juga bisa dikaitkan ke SKP agar tercatat di Rekap SKP.</p></div></div><div id="dk-kin"></div></section>' +
        '<section class="panel" style="margin-bottom:20px"><div class="grid-form">' +
        '<div class="dk-sub penuh"><span class="ms">draw</span>Penanda tangan</div>' +
        B({ k: 'kota', label: 'Dibuat di (kota)', nilai: P.kota, maks: 60 }) + B({ k: 'tanggal_ttd', label: 'Pada tanggal', tipe: 'date', nilai: hari }) +
        B({ k: 'nama', label: 'Nama', nilai: P.nama, maks: 120, bantu: 'Ditulis dengan huruf kapital di bawah "Yang Membuat Laporan".' }) +
        B({ k: 'pangkat', label: 'Pangkat/golongan', nilai: P.pangkat_golongan, maks: 80, bantu: 'Ditulis persis seperti ini, mis. Penata (III/c).' }) +
        '<div class="bidang"><label for="dk-nip">NIP</label><input id="dk-nip" name="nip" inputmode="numeric" autocomplete="off" maxlength="30" value=""><span class="bantu">Diketik setiap kali, tidak disimpan.</span><span class="galat"></span></div>' +
        '</div></section>' +
        '<div class="dk-kaki"><button class="btn btn-garis" type="submit" data-judul="Susun dari sertifikat & landasan saja; uraian ditandai [isi sendiri] untuk Anda isi"><span class="ms">auto_stories</span>Susun tanpa AI</button>' +
        '<button class="btn btn-utama" type="button" data-susun-ai data-judul="Susun dokumen, lalu asisten AI menulis uraian dari materi (dibandingkan dulu sebelum dipakai)"><span class="ms">auto_awesome</span>Susun dengan asisten AI</button></div></form>';
      var f = $('#dk-form', w);
      $('#dk-kembali', w).onclick = function () { simpanIsian(); beranda(); };
      pasangEditBar();
      $('[name=dk_sert]', f).onchange = function () { st.webSert = this.value; gambarSert(); gambarMateri(); gambarKinerja(true); };
      $('[name=dk_semua]', f).onchange = function () { simpanIsian(); st.webSemua = this.checked; gambarWebinar(); };
      gambarSert(); gambarMateri(); gambarLandasan(); gambarKinerja(false);
      f.onsubmit = function (ev) { ev.preventDefault(); susun(f, false); };
      $('[data-susun-ai]', w).onclick = function () { susun(f, true); };
      gambarStatusAi();
    }
    /** v2.6.0: sertifikat ini sudah punya laporan lain (bukan yang sedang diedit)? */
    function sertSudahAda(z) { return !!(z && z.laporan && !(st.edit && (st.edit.id === z.laporan_id || st.edit.sertifikat_id === z.id))); }
    function aturSusunWeb() {
      var z = sertDipilih(), tutup = sertSudahAda(z);
      $$('#dk-form [type=submit], [data-susun-ai]', w).forEach(function (b) { if (!$('.putar', b)) { b.disabled = tutup; if (tutup) b.title = 'Sertifikat ini sudah punya laporan. Edit laporan itu.'; } });
      if (!tutup) aturTombolAi();
    }
    function gambarSert() {
      var box = $('#dk-sert', w); if (!box) return;
      var z = sertDipilih();
      if (!z) { box.innerHTML = '<div class="info-kotak" style="margin-top:12px"><span class="ms">info</span><span>Pilih sertifikat webinar yang mau dilaporkan. Tidak ada di daftar? Centang "Tampilkan semua sertifikat", atau tambahkan dulu di menu Sertifikat.</span></div>'; aturSusunWeb(); return; }
      var isi = function (v, kosong) { return v ? e(v) : '<span class="kosong-isi">' + e(kosong || 'kosong') + '</span>'; };
      var tgl = z.tanggal_mulai ? API.tgl(z.tanggal_mulai) + (z.tanggal_berakhir && z.tanggal_berakhir !== z.tanggal_mulai ? ' s.d. ' + API.tgl(z.tanggal_berakhir) : '') : '';
      var tdkTercantum = z.diperiksa ? 'tidak tercantum (sudah diperiksa)' : 'kosong';
      var status = '';
      if (sertSudahAda(z)) status = '<div class="info-kotak kuning"><span class="ms">task</span><span><b>Sertifikat ini sudah punya laporan</b>' + (z.laporan_dibuat ? ' (dibuat ' + e(tglPendek(String(z.laporan_dibuat).slice(0, 10))) + ')' : '') + '. Satu sertifikat satu laporan: edit laporan itu bila ada yang perlu diubah.<br><button class="btn btn-utama btn-kecil" type="button" data-buka-lap><span class="ms">edit</span>Edit laporan yang sudah ada</button></span></div>';
      else if (z.wajib.length) status = '<div class="info-kotak kuning"><span class="ms">error</span><span><b>Data sertifikat belum lengkap:</b> ' + e(z.wajib.join(', ')) + '. Laporan belum bisa disusun. <br><button class="btn btn-garis btn-kecil" type="button" data-ke-sert><span class="ms">open_in_new</span>Lengkapi di menu Sertifikat</button></span></div>';
      else if (!z.siap) status = '<div class="info-kotak kuning"><span class="ms">help</span><span><b>' + e(z.opsional.join(' dan ')) + ' kosong.</b> Lengkapi di menu Sertifikat, atau tandai "sudah diperiksa" bila memang tidak tercantum di sertifikat (ditulis "-" di laporan). <br><button class="btn btn-garis btn-kecil" type="button" data-ke-sert><span class="ms">open_in_new</span>Buka menu Sertifikat</button></span></div>';
      else status = '<div class="info-kotak hijau"><span class="ms">check_circle</span><span>Data sertifikat siap dipakai.' + (st.edit ? ' Anda sedang mengedit laporan sertifikat ini.' : ' <b>Belum ada laporan</b> dari sertifikat ini.') + '</span></div>';
      box.innerHTML = '<dl class="dk-sert"><dt>Judul kegiatan</dt><dd>' + isi(z.nama) + '</dd><dt>Penyelenggara</dt><dd>' + isi(z.penerbit) + '</dd><dt>Tanggal pelaksanaan</dt><dd>' + isi(tgl) + '</dd>' +
        '<dt>Jam pelatihan</dt><dd>' + isi(z.durasi_jp ? z.durasi_jp + ' JP' : '', tdkTercantum) + '</dd><dt>Nomor sertifikat</dt><dd>' + isi(z.nomor_sertifikat, tdkTercantum) + '</dd></dl>' +
        '<div class="dk-sert-status">' + status + '</div>';
      var k = $('[data-ke-sert]', box); if (k) k.onclick = function () { hentikanDikte(); location.hash = '#/sertifikat'; };
      var bl = $('[data-buka-lap]', box); if (bl) bl.onclick = function () { bukaEdit(z.laporan_id, bl); };
      aturSusunWeb();
    }
    function gambarMateri(pesanStatus) {
      var box = $('#dk-materi', w); if (!box) return;
      var nb = $('#dk-n-mat', w), l = materiDipilih(), bt = D.web.batas || {}, penuh = l.length >= (bt.jumlah || 10);
      if (nb) nb.textContent = st.webSert ? l.length + ' materi' : '';
      if (!st.webSert) { box.innerHTML = A.kosong('upload_file', 'Pilih sertifikat dulu, lalu unggah materinya.'); return; }
      box.innerHTML = (l.length ? '<div class="dk-mat-daftar">' + l.map(function (m) {
        return '<div class="dk-mat" data-mid="' + e(m.id) + '"><span class="ms">' + (IKON_SUMBER[m.sumber] || 'description') + '</span><span class="badan"><b>' + e(m.nama) + '</b><small>' +
          e(((D.web.sumber || {})[m.sumber] || m.sumber) + ' · ' + ribuan(m.karakter) + ' karakter · ' + tglPendek(String(m.dibuat).slice(0, 10)) + (m.ada_berkas ? ' · berkas asli tersimpan' : '')) + '</small></span>' +
          '<span class="ujung"><button class="btn btn-garis btn-kecil" type="button" data-mlihat><span class="ms">visibility</span>Lihat teks</button>' +
          '<button class="btn btn-ikon mini merah" type="button" data-mhapus aria-label="Hapus materi" title="Hapus materi"><span class="ms">delete</span></button></span></div>';
      }).join('') + '</div>' : '<div class="info-kotak kuning"><span class="ms">upload_file</span><span>Belum ada materi. Tanpa materi, asisten AI tidak dipakai dan bagian uraian tetap <b>' + e(KOSONG) + '</b>.</span></div>') +
        '<div class="dk-unggah"><label class="btn btn-garis' + (penuh ? ' nonaktif' : '') + '" for="dk-berkas"><span class="ms">upload</span>Unggah materi<input id="dk-berkas" name="dk_berkas" type="file" multiple accept=".pdf,.docx,.pptx,.txt,.md,application/pdf,text/plain"' + (penuh ? ' disabled' : '') + '></label>' +
        '<button class="btn btn-garis" type="button" data-tempel' + (penuh ? ' disabled' : '') + '><span class="ms">content_paste</span>Tempel teks</button></div>' +
        '<p class="bantu" style="font-size:12.5px;color:var(--abu);margin-top:8px">PDF, Word (.docx), PowerPoint (.pptx), atau teks; maks. ' + (bt.jumlah || 10) + ' materi. Berkas asli ≤ ' + Math.round((bt.berkas || 10485760) / 1048576) + ' MB ikut disimpan; yang lebih besar hanya teksnya. PDF hasil pindaian tidak berisi teks: tempel teksnya. ' +
        'Saat memakai asisten AI, teks materi dikirim ke penyedia AI (email, NIP, telepon, dan tautan disamarkan dulu), jadi jangan unggah materi rahasia.</p>' +
        '<div class="dk-unggah-status" id="dk-unggah-status" aria-live="polite">' + (pesanStatus || '') + '</div>';
      var inp = $('#dk-berkas', box);
      if (inp) inp.onchange = function () { var fs = Array.prototype.slice.call(inp.files || []); inp.value = ''; if (fs.length) unggahMateri(fs); };
      var tp = $('[data-tempel]', box); if (tp) tp.onclick = tempelMateri;
      box.onclick = function (ev) {
        var it = ev.target.closest('[data-mid]'); if (!it) return;
        var id = it.getAttribute('data-mid'), m = l.filter(function (z) { return z.id === id; })[0]; if (!m) return;
        if (ev.target.closest('[data-mlihat]')) {
          var b = ev.target.closest('[data-mlihat]'); A.sibuk(b, true);
          api('dok.materi.lihat', { id: id }, { timeout: 60000 }).then(function (r) {
            A.sibuk(b, false);
            if (!r.ok) return toast(r.message, 'galat');
            A.modal({ judul: 'Teks materi: ' + r.data.nama, lebar: true,
              isi: (r.data.terpotong ? '<div class="info-kotak" style="margin-bottom:10px"><span class="ms">info</span><span>Menampilkan 30.000 dari ' + ribuan(r.data.karakter) + ' karakter.</span></div>' : '') +
                '<p style="font-size:13px;color:var(--abu-2);margin-bottom:8px">Inilah teks yang dibaca asisten AI. Bila ada bagian penting yang tidak terbaca (mis. slide berupa gambar), hapus materi ini lalu tempel teksnya.</p>' +
                '<textarea readonly style="width:100%;min-height:320px;font-size:13.5px;line-height:1.55" id="dk-teks-mat"></textarea>',
              tombol: [{ teks: 'Tutup' }], saatBuka: function (mm) { $('#dk-teks-mat', mm.isi).value = r.data.teks; } });
          });
        }
        if (ev.target.closest('[data-mhapus]')) {
          A.konfirmasi('Hapus materi?', '"' + m.nama + '" dihapus dan berkasnya dipindah ke sampah Google Drive. Laporan yang sudah dibuat tidak berubah.', 'Hapus', true).then(function (ya) {
            if (!ya) return;
            api('dok.materi.hapus', { id: id }).then(function (r) {
              toast(r.message, r.ok ? '' : 'galat');
              if (r.ok) { D.web.materi = D.web.materi.filter(function (z) { return z.id !== id; }); hitungMateri(); if (aktif() && st.jenis === 'webinar') gambarMateri(); }
            });
          });
        }
      };
    }
    function hitungMateri() {
      var n = {}; D.web.materi.forEach(function (m) { n[m.sertifikat_id] = (n[m.sertifikat_id] || 0) + 1; });
      D.web.sertifikat.forEach(function (z) { z.materi = n[z.id] || 0; });
      var sel = $('[name=dk_sert]', w), z = sertDipilih();
      if (sel && z) { var o = sel.querySelector('option[value="' + (window.CSS && CSS.escape ? CSS.escape(z.id) : z.id) + '"]'); if (o) o.textContent = String(z.nama).slice(0, 90) + ' · ' + (z.tanggal_mulai ? tglPendek(z.tanggal_mulai) : z.tahun || 'tanpa tanggal') + (z.siap ? '' : ' (belum lengkap)') + (z.materi ? ' · ' + z.materi + ' materi' : ''); }
    }
    /** berkas → teks (browser) → server. Satu per satu; galat per berkas dilaporkan, berkas lain tetap jalan. */
    function unggahMateri(fs) {
      var sid = st.webSert, bt = D.web.batas || {}, hasil = [], status = $('#dk-unggah-status', w);
      var tulis = function (t) { if (status && document.body.contains(status)) status.innerHTML = t; };
      if (!window.MateriBaca) { toast('Komponen pembaca materi (assets/admin-materi.js) belum termuat. Muat ulang halaman (Ctrl+F5).', 'galat'); return; }
      $$('#dk-berkas, [data-tempel], [data-susun-ai], #dk-form [type=submit]', w).forEach(function (b) { b.disabled = true; });
      var urut = Promise.resolve();
      fs.forEach(function (fl, i) {
        urut = urut.then(function () {
          if (materiDipilih().length >= (bt.jumlah || 10)) { hasil.push({ nama: fl.name, galat: 'Batas ' + (bt.jumlah || 10) + ' materi tercapai.' }); return; }
          tulis('<p><span class="ms putar" style="font-size:16px;vertical-align:-3px">progress_activity</span> Membaca ' + e(fl.name) + ' (' + (i + 1) + ' dari ' + fs.length + ')…</p>');
          return window.MateriBaca.baca(fl).then(function (h) {
            var kirim = fl.size <= (bt.berkas || 10485760) ? bacaB64(fl) : Promise.resolve('');
            return kirim.then(function (b64) {
              tulis('<p><span class="ms putar" style="font-size:16px;vertical-align:-3px">progress_activity</span> Menyimpan ' + e(fl.name) + ' (' + ribuan(h.teks.length) + ' karakter)…</p>');
              return api('dok.materi.simpan', { sertifikat_id: sid, nama: fl.name, mime: h.mime, ukuran: fl.size, sumber: h.sumber, teks: h.teks,
                berkas: b64 ? { nama: fl.name, mime: h.mime, b64: b64 } : null }, { timeout: 180000 });
            }).then(function (r) {
              if (!r.ok) { hasil.push({ nama: fl.name, galat: r.message }); return; }
              D.web.materi.push(r.data.materi);
              hasil.push({ nama: fl.name, ok: r.message + (fl.size > (bt.berkas || 10485760) ? ' Berkas asli lebih dari ' + Math.round((bt.berkas || 10485760) / 1048576) + ' MB, jadi hanya teksnya yang disimpan.' : '') });
            });
          }).catch(function (x) { hasil.push({ nama: fl.name, galat: x.message }); });
        });
      });
      urut.then(function () {
        hitungMateri();
        var nOk = hasil.filter(function (h) { return h.ok; }).length;
        toast(nOk ? nOk + ' materi tersimpan.' + (hasil.length > nOk ? ' ' + (hasil.length - nOk) + ' gagal, lihat keterangannya.' : '') : 'Materi belum tersimpan. Lihat keterangannya.', nOk === hasil.length ? '' : nOk ? 'info' : 'galat');
        $$('[data-susun-ai], #dk-form [type=submit]', w).forEach(function (b) { b.disabled = false; });
        aturTombolAi();
        if (!aktif() || st.jenis !== 'webinar' || st.susun) return;
        if (st.webSert !== sid) { gambarMateri(); return; }
        gambarMateri(hasil.map(function (h) { return '<p style="color:' + (h.ok ? 'var(--hijau,#067647)' : '#B42318') + '"><span class="ms" style="font-size:16px;vertical-align:-3px">' + (h.ok ? 'check_circle' : 'error') + '</span> <b>' + e(h.nama) + '</b>: ' + e(h.ok || h.galat) + '</p>'; }).join(''));
        gambarSert();
      });
    }
    function tempelMateri() {
      var sid = st.webSert;
      A.modal({ judul: 'Tempel teks materi', lebar: true,
        isi: '<p style="font-size:13px;color:var(--abu-2);margin-bottom:10px">Untuk materi berupa gambar/pindaian, rekaman, atau catatan Anda sendiri selama webinar. Teks ini diperlakukan sama seperti materi yang diunggah.</p>' +
          A.bidang({ k: 'mt_nama', label: 'Nama materi', nilai: 'Catatan materi', maks: 150 }) +
          A.bidang({ k: 'mt_teks', label: 'Teks materi', tipe: 'textarea', baris: 10, penuh: true }),
        tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">save</span>Simpan', kelas: 'btn-utama', aksi: function (m) {
          var teks = $('[name=mt_teks]', m.isi).value;
          if (teks.replace(/\s/g, '').length < ((D.web.batas || {}).min || 40)) { A.tandaiGalat(m.isi, { mt_teks: 'Teks terlalu sedikit (minimal beberapa kalimat).' }); return false; }
          return api('dok.materi.simpan', { sertifikat_id: sid, nama: $('[name=mt_nama]', m.isi).value, mime: 'text/plain', ukuran: teks.length, sumber: 'tempel', teks: teks }, { timeout: 120000 }).then(function (r) {
            if (!r.ok) { toast(r.message, 'galat'); return false; }
            D.web.materi.push(r.data.materi); hitungMateri(); toast(r.message);
            if (aktif() && st.jenis === 'webinar' && !st.susun && st.webSert === sid) { gambarMateri(); gambarSert(); }
            return true;
          });
        } }] });
    }
    /** v2.6.0: landasan per laporan — centang dari daftar pilihan cepat + ketik yang lain (yang baru masuk daftar, belum diverifikasi) */
    function gambarLandasan() {
      var box = $('#dk-lh', w); if (!box) return;
      var l = daftarLh(), x = st.isian.webinar || {}, lain = $('[name=landasan_lain]', box);
      var nilaiLain = lain ? lain.value : (x.landasan_lain || '');
      box.innerHTML = (l.length ? '<div class="dk-lh">' + l.map(function (t, i) {
        return '<div class="dk-lh-item"><label class="dk-cek"><input type="checkbox" name="dk_lh" value="' + i + '"' + (st.webLhPilih[kunciLh(t.teks)] ? ' checked' : '') + '><span>' + e(t.teks) + '</span></label>' +
          (t.belum ? '<span class="lencana kuning">belum diverifikasi</span><button class="btn btn-garis btn-kecil" type="button" data-lh-verif="' + i + '" title="Nomor dan tahunnya sudah Anda periksa"><span class="ms">verified</span>Sudah diperiksa</button>' : '') + '</div>';
      }).join('') + '</div>' : '<div class="info-kotak"><span class="ms">gavel</span><span>Daftar pilihan cepat masih kosong. Ketik dasar hukum laporan ini di bawah; yang Anda ketik ikut tersimpan ke daftar untuk laporan berikutnya.</span></div>') +
        '<div class="bidang penuh" style="margin-top:12px"><label for="dk-lh-lain">Dasar hukum lain untuk laporan ini</label><textarea id="dk-lh-lain" name="landasan_lain" style="min-height:72px" placeholder="Satu dasar hukum per baris, mis. Peraturan … Nomor … Tahun … tentang …"></textarea>' +
        '<span class="bantu">Penomoran ditambahkan otomatis. Yang belum ada di daftar disimpan ke daftar dengan tanda <b>belum diverifikasi</b> saat dokumen dibuat.</span><span class="galat"></span></div>' +
        '<div class="dk-lh-baru" id="dk-lh-baru" aria-live="polite"></div>' +
        '<div style="margin-top:10px"><button class="btn btn-garis btn-kecil" type="button" data-atur-lh><span class="ms">edit</span>' + (l.length ? 'Ubah daftar pilihan cepat' : 'Isi daftar pilihan cepat') + '</button></div>';
      var ta = $('[name=landasan_lain]', box); ta.value = nilaiLain;
      var cekBaru = function () {
        var ada = {}; daftarLh().forEach(function (t) { ada[kunciLh(t.teks)] = 1; });
        var baru = barisLandasan(ta.value).filter(function (t) { return !ada[kunciLh(t)]; });
        $('#dk-lh-baru', box).innerHTML = baru.map(function (t) { return '<p><span class="lencana kuning">belum ada di daftar</span> ' + e(t) + '</p>'; }).join('');
      };
      ta.oninput = cekBaru; cekBaru();
      $$('[name=dk_lh]', box).forEach(function (c) { c.onchange = function () { var k = kunciLh(l[+c.value].teks); if (c.checked) st.webLhPilih[k] = 1; else delete st.webLhPilih[k]; }; });
      $$('[data-lh-verif]', box).forEach(function (b) {
        b.onclick = function () { verifLandasan(l[+b.getAttribute('data-lh-verif')].teks, b).then(function (ok) { if (ok && aktif() && st.jenis === 'webinar' && !st.susun) gambarLandasan(); }); };
      });
      $('[data-atur-lh]', box).onclick = function () { aturLandasan(function () { if (aktif() && st.jenis === 'webinar' && !st.susun) gambarLandasan(); }); };
    }
    /** v2.6.0: catatan Kinerja Harian (foto dokumentasi) + SKP. ubahSert = sertifikat baru dipilih → urutan catatan menyesuaikan tanggalnya */
    function gambarKinerja(ubahSert) {
      var box = $('#dk-kin', w); if (!box) return;
      var x = st.isian.webinar || {}, z = sertDipilih(), semua = (opsi.catatan || []).slice(), skpList = opsi.skp || [];
      var kSel = $('[name=kinerja_id]', box), sSel = $('[name=skp_id]', box), fSel = $('[name=pakai_foto]', box);
      var kid = kSel ? kSel.value : (x.kinerja_id || ''), sid = sSel ? sSel.value : (x.skp_id || ''), pakai = fSel ? fSel.checked : x.pakai_foto !== false;
      var acuan = z && z.tanggal_mulai ? String(z.tanggal_mulai).slice(0, 10) : '', akhir = z && z.tanggal_berakhir ? String(z.tanggal_berakhir).slice(0, 10) : acuan;
      var jarak = function (r) { return acuan ? Math.abs(new Date(String(r.tanggal).slice(0, 10) + 'T12:00:00') - new Date(acuan + 'T12:00:00')) : 0; };
      semua.sort(function (a, b) { return acuan ? jarak(a) - jarak(b) : (a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : 0); });
      var daftar = semua.slice(0, 120);
      if (kid && !daftar.some(function (r) { return r.id === kid; })) daftar = semua.filter(function (r) { return r.id === kid; }).concat(daftar);
      var hariIniW = function (r) { var t = String(r.tanggal).slice(0, 10); return acuan && t >= acuan && t <= (akhir || acuan); };
      var r0 = kid ? semua.filter(function (r) { return r.id === kid; })[0] : null;
      if (!r0 && !kid) {                                                  // tepat satu catatan pada tanggal webinar → disarankan (tidak dipilih otomatis)
        var cocok = semua.filter(hariIniW);
        if (cocok.length === 1) st.saranKin = cocok[0].id; else st.saranKin = '';
      }
      box.innerHTML = '<div class="grid-form">' +
        '<div class="bidang penuh"><label for="dk-kin-pilih">Catatan Kinerja Harian</label><select id="dk-kin-pilih" name="kinerja_id"><option value="">Tidak memakai catatan</option>' +
        daftar.map(function (r) { return '<option value="' + e(r.id) + '"' + (r.id === kid ? ' selected' : '') + '>' + e(tglPendek(r.tanggal) + ' · ' + String(r.kegiatan || '').slice(0, 80) + (r.url_foto ? ' · ada foto' : '') + (hariIniW(r) ? ' · tanggal webinar' : '')) + '</option>'; }).join('') +
        '</select><span class="bantu">Diurutkan dari yang tanggalnya paling dekat dengan tanggal webinar. Satu catatan boleh dipakai di beberapa laporan.</span><span class="galat"></span></div>' +
        '<div class="bidang penuh"><label for="dk-skp-pilih">Kaitkan ke SKP</label><select id="dk-skp-pilih" name="skp_id"><option value="">Tidak dikaitkan</option>' +
        skpList.map(function (s2) { return '<option value="' + e(s2.id) + '"' + (s2.id === sid ? ' selected' : '') + '>' + e(s2.nama + (s2.status === 'Arsip' ? ' (arsip)' : '')) + '</option>'; }).join('') +
        '</select><span class="bantu">Laporan tercatat di Rekap SKP yang dipilih. Bawaan: SKP dari catatan yang dipilih.</span><span class="galat"></span></div></div>' +
        '<div id="dk-foto-isi"></div>';
      var gambarFoto = function () {
        var fb = $('#dk-foto-isi', box), id = $('[name=kinerja_id]', box).value, r = id ? semua.filter(function (q) { return q.id === id; })[0] : null;
        var saran = !id && st.saranKin ? semua.filter(function (q) { return q.id === st.saranKin; })[0] : null;
        if (!r) { fb.innerHTML = saran ? '<div class="info-kotak" style="margin-top:12px"><span class="ms">lightbulb</span><span>Ada catatan pada tanggal webinar: <b>' + e(saran.kegiatan) + '</b>' + (saran.url_foto ? ' (ada foto)' : '') + '. <button class="btn btn-garis btn-kecil" type="button" data-pakai-saran><span class="ms">check</span>Pakai catatan ini</button></span></div>' : ''; 
          var ps = $('[data-pakai-saran]', fb); if (ps) ps.onclick = function () { $('[name=kinerja_id]', box).value = saran.id; $('[name=kinerja_id]', box).onchange(); };
          return; }
        fb.innerHTML = r.url_foto ? '<div class="dk-foto"><img src="' + e(r.url_foto) + '" alt="Kolase foto dokumentasi catatan ' + e(r.kegiatan) + '" referrerpolicy="no-referrer" loading="lazy">' +
          '<label class="dk-cek"><input type="checkbox" name="pakai_foto"' + (pakai ? ' checked' : '') + '><span>Lampirkan foto dokumentasi ini di halaman terakhir laporan (judul "FOTO KEGIATAN").</span></label></div>'
          : '<div class="info-kotak kuning" style="margin-top:12px"><span class="ms">hide_image</span><span>Catatan ini belum punya foto dokumentasi, jadi laporan tanpa lampiran foto. Tambahkan foto di tab Catatan Harian bila perlu.</span></div>';
        var cb = $('[name=pakai_foto]', fb); if (cb) cb.onchange = function () { pakai = cb.checked; };
      };
      $('[name=kinerja_id]', box).onchange = function () {
        var r = semua.filter(function (q) { return q.id === this.value; }, this)[0], sk = $('[name=skp_id]', box);
        if (r && !sk.value) { var ps = parseKaitan(r.kaitan_skp); if (ps.length && skpList.some(function (s3) { return s3.id === ps[0].skp; })) sk.value = ps[0].skp; }
        pakai = true; gambarFoto();
      };
      gambarFoto();
    }

    /* ---------------- pemilih catatan (nota & laporan) ---------------- */
    function pemilih(box) {
      var semua = (opsi.catatan || []).slice(), peta = petaRhk(opsi.skp), a0 = st.awal || {};
      var p = st.pemilih || {};
      if (!p.dari) {
        var awalPilih = Object.keys(st.pilih), tgl = semua.filter(function (r) { return st.pilih[r.id]; }).map(function (r) { return String(r.tanggal); }).sort();
        // rentang bawaan: awal bulan catatan terpilih paling awal (atau bulan ini) s.d. hari ini / catatan terpilih paling akhir
        p.dari = a0.dari || (tgl.length ? tgl[0].slice(0, 8) + '01' : hariIni().slice(0, 8) + '01');
        p.sampai = a0.sampai || (tgl.length && tgl[tgl.length - 1] > hariIni() ? tgl[tgl.length - 1] : hariIni());
        p.skp = a0.skp_id || '';
        if (!awalPilih.length && a0.skp_id && a0.dari) semua.forEach(function (r) { if (r.tanggal >= p.dari && r.tanggal <= p.sampai && parseKaitan(r.kaitan_skp).some(function (q) { return q.skp === a0.skp_id; })) st.pilih[r.id] = 1; });
        st.pemilih = p;
      }
      var hitungPilih = function () { var n = Object.keys(st.pilih).length; $('#dk-n-pilih', w).textContent = n ? n + ' dipilih' : 'belum ada yang dipilih'; };
      var gambar = function () {
        var rows = semua.filter(function (r) {
          var t = String(r.tanggal || '');
          if (t < p.dari || t > p.sampai) return false;
          var ps = parseKaitan(r.kaitan_skp);
          if (p.skp === '_tanpa') return !ps.length;
          if (p.skp) return ps.some(function (q) { return q.skp === p.skp; });
          return true;
        }).sort(function (a, b) { return a.tanggal < b.tanggal ? -1 : a.tanggal > b.tanggal ? 1 : 0; });
        var grup = kelompokkan(rows, peta);
        box.innerHTML = '<div class="alat"><label class="ek-tgl"><span>Dari</span><input class="input" type="date" name="p_dari" value="' + e(p.dari) + '"></label>' +
          '<label class="ek-tgl"><span>Sampai</span><input class="input" type="date" name="p_sampai" value="' + e(p.sampai) + '"></label>' +
          '<select class="input" name="p_skp" aria-label="Saring SKP"><option value="">Semua SKP</option><option value="_tanpa"' + (p.skp === '_tanpa' ? ' selected' : '') + '>Tanpa SKP</option>' +
          (opsi.skp || []).map(function (s) { return '<option value="' + e(s.id) + '"' + (p.skp === s.id ? ' selected' : '') + '>' + e(s.nama) + '</option>'; }).join('') + '</select>' +
          (Object.keys(st.pilih).length ? '<button class="btn btn-garis btn-kecil" type="button" data-kosongkan><span class="ms">deselect</span>Kosongkan pilihan</button>' : '') + '</div>' +
          (p.sampai < p.dari ? '<div class="info-kotak merah"><span class="ms">error</span><span>Tanggal akhir lebih awal dari tanggal awal.</span></div>' :
            !rows.length ? A.kosong('event_busy', 'Tidak ada catatan pada rentang ini.') :
              '<div class="dk-daftar">' + grup.map(function (g) {
                return '<div class="dk-grup"><div class="dk-grup-kepala"><span>' + e(g.judul) + ' (' + g.items.length + ')</span><button class="btn btn-garis btn-kecil" type="button" data-semua="' + e(g.k) + '">Pilih semua</button></div>' +
                  g.items.map(function (r) {
                    return '<label class="dk-cat"><input type="checkbox" name="dk_cat" value="' + e(r.id) + '"' + (st.pilih[r.id] ? ' checked' : '') + '><span><b>' + e(r.kegiatan) + '</b><small>' + e(API.tglHari(r.tanggal) + (r.output ? ' · ' + String(r.output).slice(0, 140) : '')) + '</small></span></label>';
                  }).join('') + '</div>';
              }).join('') + '</div>');
        hitungPilih();
        var ubahRentang = function () { p.dari = $('[name=p_dari]', box).value || p.dari; p.sampai = $('[name=p_sampai]', box).value || p.sampai; p.skp = $('[name=p_skp]', box).value; gambar(); };
        $('[name=p_dari]', box).onchange = ubahRentang; $('[name=p_sampai]', box).onchange = ubahRentang; $('[name=p_skp]', box).onchange = ubahRentang;
        if ($('[data-kosongkan]', box)) $('[data-kosongkan]', box).onclick = function () { st.pilih = {}; gambar(); };
        $$('[data-semua]', box).forEach(function (b) {
          b.onclick = function () { var g = grup.filter(function (z) { return z.k === b.getAttribute('data-semua'); })[0]; if (g) g.items.forEach(function (r) { st.pilih[r.id] = 1; }); gambar(); };
        });
        $$('[name=dk_cat]', box).forEach(function (i) {
          i.onchange = function () { if (i.checked) st.pilih[i.value] = 1; else delete st.pilih[i.value]; hitungPilih(); };
        });
      };
      gambar();
    }

    /* ---------------- 3. SUSUN → PRATINJAU ---------------- */
    function susun(f, denganAi) {
      var b = denganAi ? $('[data-susun-ai]', w) : $('[type=submit]', f), isian = A.ambil(f), j = st.jenis;
      $$('.bidang', f).forEach(function (x) { x.classList.remove('salah'); });
      var pakaiPemilih = j === 'nota' || j === 'laporan';
      if (st.pemilih && pakaiPemilih) { isian.rentang_dari = st.pemilih.dari; isian.rentang_sampai = st.pemilih.sampai; }
      ['p_dari', 'p_sampai', 'p_skp', 'dk_cat', 'dk_sumber', 'dk_sert', 'dk_semua', 'dk_lh', 'dk_lhm', 'dk_berkas'].forEach(function (k) { delete isian[k]; });
      if (j === 'webinar') {                                             // v2.5.0
        var zs = sertDipilih();
        if (!zs) { A.tandaiGalat(f, { dk_sert: 'Pilih sertifikat webinar' }); return toast('Pilih sertifikat webinar dulu.', 'galat'); }
        if (!zs.siap) { A.tandaiGalat(f, { dk_sert: 'Data sertifikat belum lengkap' }); return toast('Data sertifikat belum lengkap. Lengkapi dulu di menu Sertifikat.', 'galat'); }
        if (sertSudahAda(zs)) { A.tandaiGalat(f, { dk_sert: 'Sudah ada laporan' }); return toast('Sertifikat ini sudah punya laporan. Edit laporan itu dari Riwayat dokumen.', 'galat'); }
        isian.sertifikat_id = zs.id;
        var pilihLh = daftarLh().filter(function (t) { return st.webLhPilih[kunciLh(t.teks)]; }).map(function (t) { return t.teks; }), adaLh = {}, semuaLh = [];   // v2.6.0
        pilihLh.concat(barisLandasan(isian.landasan_lain || '')).forEach(function (t) { var k = kunciLh(t); if (!adaLh[k]) { adaLh[k] = 1; semuaLh.push(t); } });
        isian.landasan = semuaLh.join('\n'); isian.landasan_pilih = pilihLh;
        if (denganAi && !materiDipilih().length) toast('Belum ada materi: dokumen disusun tanpa AI. Unggah materinya untuk memakai asisten AI.', 'info');
      }
      var g = {};
      ({ nota: ['yth', 'hal', 'tanggal'], notula: st.sumber ? [] : ['rapat', 'tanggal'], laporan: ['tentang'], narasi: ['skp_id'], webinar: [] }[j] || []).forEach(function (k) { if (!String(isian[k] || '').trim()) g[k] = 'Wajib diisi'; });
      if (isian.jam_mulai && isian.jam_selesai && isian.jam_selesai <= isian.jam_mulai) g.jam_selesai = 'Jam selesai harus setelah jam mulai';
      if (isian.nip && !/^[\d\s.]{8,30}$/.test(isian.nip)) g.nip = 'NIP hanya berisi angka';
      if (st.pemilih && pakaiPemilih && st.pemilih.sampai < st.pemilih.dari) { toast('Rentang tanggal catatan terbalik.', 'galat'); return; }
      if (Object.keys(g).length) { A.tandaiGalat(f, g); return toast('Lengkapi isian yang ditandai.', 'galat'); }
      hentikanDikte();
      simpanIsian();
      var ids = j === 'narasi' || j === 'webinar' ? [] : j === 'notula' ? (st.sumber ? [st.sumber] : []) : Object.keys(st.pilih);
      A.sibuk(b, true, 'Menyusun…');
      var kirimS = { jenis: j, isian: isian, catatan_ids: ids };
      if (st.edit) kirimS.ganti_id = st.edit.id;                         // v2.6.0: laporan yang sedang diedit tidak dihitung "sudah ada"
      api('dok.susun', kirimS, { timeout: 90000 }).then(function (r) {
        A.sibuk(b, false);
        if (!aktif()) return;
        if (!r.ok) {
          aturTombolAi();
          if (r.data && r.data.ada_id) return tawarkanEdit(r.data.ada_id, (r.data.galat && r.data.galat.sertifikat_id) || r.message);
          if (r.data && r.data.galat) {
            if (j === 'webinar' && r.data.galat.sertifikat_id) { r.data.galat.dk_sert = r.data.galat.sertifikat_id; A.tandaiGalat(f, r.data.galat); return toast(r.data.galat.sertifikat_id, 'galat'); }
            A.tandaiGalat(f, r.data.galat);
          }
          return toast(r.message, 'galat');
        }
        st.susun = r.data; st.nilai = JSON.parse(JSON.stringify(r.data.nilai)); st.dibuat = null; st.bukti = !!D.info.bukti_otomatis; st.isianTerakhir = isian;
        var dip = 0;                                                     // v2.6.0: uraian yang sudah ditulis di pratinjau tidak hilang saat isian diubah
        if (st.sisa && st.sisa.jenis === j) r.data.kolom.forEach(function (k) { var lama = st.sisa.nilai[k[0]]; if (lama && berisi(lama) && !berisi(st.nilai[k[0]])) { st.nilai[k[0]] = lama; dip++; } });
        st.sisa = null;
        pratinjau();
        if (dip) toast(dip + ' bagian dari pratinjau sebelumnya dipertahankan.', 'info');
        if (denganAi && !(j === 'webinar' && !materiDipilih().length)) {
          if (keadaanAi() === 'siap') draf($('[data-draf]', w));
          else toast(alasanAi() + ': dokumen disusun dari catatan & isian apa adanya.', 'info');
        }
      });
    }

    /** v2.6.0: sertifikat sudah punya laporan → tawarkan membuka laporan itu untuk diedit */
    function tawarkanEdit(id, pesan) {
      A.konfirmasi('Sertifikat ini sudah punya laporan', pesan + ' Buka laporan itu sekarang?', 'Edit laporan').then(function (ya) { if (ya && aktif()) bukaEdit(id); });
    }
    function jejak() { return JSON.stringify(st.nilai); }
    function daftarKosong() { return st.susun.kolom.filter(function (k) { return String(st.nilai[k[0]] || '').indexOf(KOSONG) > -1; }).map(function (k) { return k[1]; }); }
    function pasangNilai(k, v) {
      st.nilai[k] = v;
      var t = $('[data-k="' + k + '"]', w); if (t) { t.value = v; t.classList.toggle('dk-kosong', v.indexOf(KOSONG) > -1); tinggiOtomatis(t); }
      status();
    }

    function pratinjau() {
      hentikanDikte();
      var R = st.susun, I = D.info, judulKertas = { nota: 'NOTA DINAS', notula: 'NOTULA', laporan: 'LAPORAN', webinar: 'LAPORAN', narasi: 'NARASI CAPAIAN KINERJA' }[R.jenis];
      var nCat = R.catatan_ids.length;
      w.innerHTML = '<div class="dk-langkah"><button class="btn btn-garis btn-kecil" type="button" id="dk-ke-form"><span class="ms">arrow_back</span>Ubah isian</button><span class="judul"><span class="ms">' + (st.edit ? 'edit_document' : 'preview') + '</span>' + (st.edit ? 'Edit ' : 'Pratinjau ') + e(I.jenis[R.jenis].label) + '</span>' +
        '<span class="ujung"><button class="btn btn-utama btn-kecil" type="button" data-draf data-judul="Asisten AI mengusulkan kalimat untuk bagian uraian dari catatan & isian (dibandingkan dulu sebelum dipakai)"><span class="ms">auto_awesome</span>Asisten AI: tulis uraian</button></span></div>' +
        htmlEdit() +
        '<div data-ai-status class="dk-ai-status"></div>' +
        (R.info && R.info.length ? '<div class="info-kotak" style="margin-bottom:14px"><span class="ms">info</span><span>' + R.info.map(e).join('<br>') + '</span></div>' : '') +
        '<div class="info-kotak" style="margin-bottom:14px"><span class="ms">edit</span><span>Klik teks pada lembar di bawah untuk mengubahnya. Bagian berwarna kuning masih bertanda <b>' + e(KOSONG) + '</b>. Format akhir (huruf, margin, kertas) mengikuti template Google Docs.</span></div>' +
        '<div class="dk-kertas" id="dk-kertas"><h3>' + e(judulKertas) + '</h3>' +
        R.kolom.map(function (k) {
          var id = 'dkf_' + k[0];
          if (k[2]) return '<div class="dk-blok"><div class="dk-blok-kepala"><label for="' + id + '">' + e(k[1]) + '</label><span class="dk-tbl">' + tombolMic() + tombolRapikan('data-ai="' + e(k[0]) + '"') + '</span></div>' +
            '<textarea class="dk-f" id="' + id + '" data-k="' + e(k[0]) + '" rows="1"></textarea><div class="dk-alat"><span class="dk-dengar" aria-live="polite"></span></div></div>';
          return '<div class="dk-baris"><label for="' + id + '">' + e(k[1]) + '</label><span class="titik">:</span><textarea class="dk-f" id="' + id + '" data-k="' + e(k[0]) + '" rows="1"></textarea></div>';
        }).join('') +
        (R.foto && R.foto.url ? '<div class="dk-lampiran"><b>Lampiran (halaman terakhir): FOTO KEGIATAN</b><img src="' + e(R.foto.url) + '" alt="Kolase foto dokumentasi yang dilampirkan" referrerpolicy="no-referrer" loading="lazy"></div>' : '') + '</div>' +
        '<div class="dk-status" id="dk-status"></div>' +
        (nCat ? '<div style="max-width:780px;margin:12px auto 0"><label class="dk-cek"><input type="checkbox" id="dk-bukti"' + (st.bukti ? ' checked' : '') + '><span>Jadikan PDF ini <b>bukti</b> untuk ' + nCat + ' catatan sumber yang belum punya bukti (bukti yang sudah ada tidak ditimpa).</span></label></div>' : '') +
        '<div class="dk-kaki" style="max-width:780px;margin-left:auto;margin-right:auto"><span class="kiri"><button class="btn btn-garis" type="button" id="dk-salin"><span class="ms">content_copy</span>Salin teks</button></span>' +
        '<button class="btn btn-garis" type="button" data-fmt="docx"><span class="ms">description</span><span data-lb>Unduh Word</span></button><button class="btn btn-utama" type="button" data-fmt="pdf"><span class="ms">picture_as_pdf</span><span data-lb>Unduh PDF</span></button></div>';
      $$('.dk-f', w).forEach(function (t) {
        t.value = st.nilai[t.getAttribute('data-k')];
        t.classList.toggle('dk-kosong', t.value.indexOf(KOSONG) > -1);
        tinggiOtomatis(t);
        t.addEventListener('input', function () { st.nilai[t.getAttribute('data-k')] = t.value; t.classList.toggle('dk-kosong', t.value.indexOf(KOSONG) > -1); tinggiOtomatis(t); status(); });
      });
      requestAnimationFrame(function () { $$('.dk-f', w).forEach(tinggiOtomatis); });
      $('#dk-ke-form', w).onclick = function () { bukaForm(R.jenis); };
      pasangEditBar(); labelSimpan();
      if (R.jenis === 'webinar') { var bd = $('[data-draf]', w); bd.setAttribute('data-judul', 'Asisten AI menulis uraian dari materi webinar (dibandingkan dulu sebelum dipakai)'); bd.lastChild.textContent = 'Asisten AI: tulis dari materi'; }
      if ($('#dk-bukti', w)) $('#dk-bukti', w).onchange = function () { st.bukti = this.checked; st.dibuat = null; status(); };
      $('#dk-salin', w).onclick = function () {
        var t = judulKertas + '\n\n' + R.kolom.map(function (k) { return k[2] ? k[1] + ':\n' + st.nilai[k[0]] : k[1] + ': ' + st.nilai[k[0]]; }).join('\n\n');
        salinTeks(t, 'Teks dokumen disalin.');
      };
      $$('[data-fmt]', w).forEach(function (b) { b.onclick = function () { unduh(b.getAttribute('data-fmt'), b); }; });
      $$('.dk-blok', w).forEach(function (blok) {
        var ta = $('.dk-f', blok), k = ta.getAttribute('data-k'), label = $('label', blok).textContent;
        var mic = $('[data-mic]', blok); if (mic) mic.onclick = function () { mulaiDikte(ta, mic, $('.dk-dengar', blok), aktif); };
        $('[data-ai]', blok).onclick = function () { rapikan(st.nilai[k], label, function (v) { pasangNilai(k, v); }, this); };
      });
      $('[data-draf]', w).onclick = function () { draf(this); };
      status();
      gambarStatusAi();
    }
    function status() {
      var box = $('#dk-status', w); if (!box) return;
      var k = daftarKosong(), simpan = st.dibuat && st.dibuat.jejak === jejak(), nb = 0;
      if (st.susun && st.susun.jenis === 'webinar') {                    // v2.6.0: dasar hukum yang belum diperiksa
        var daf = {}; daftarLh().forEach(function (t) { daf[kunciLh(t.teks)] = t.belum ? 1 : 2; });
        nb = barisLandasan(st.nilai.landasan).filter(function (t) { return daf[kunciLh(t)] !== 2; }).length;
      }
      box.innerHTML = (k.length ? '<span class="lencana kuning">' + k.length + ' isian masih ' + e(KOSONG) + '</span>' : '<span class="lencana hijau">Semua isian terisi</span>') +
        (nb ? '<span class="lencana kuning">' + nb + ' dasar hukum belum diverifikasi</span>' : '') +
        (simpan ? '<span class="lencana biru">Tersimpan di riwayat</span>' : st.dibuat ? '<span class="lencana abu">Ada perubahan sejak disimpan: simpan lagi untuk memperbarui dokumen ini</span>' : '');
      labelSimpan();
    }
    /** v2.6.0: label tombol unduh sesuai mode (dokumen baru / edit) */
    function labelSimpan() {
      $$('[data-fmt]', w).forEach(function (b) { var lb = $('[data-lb]', b); if (lb) lb.textContent = (st.edit && !(st.dibuat && st.dibuat.jejak === jejak()) ? 'Simpan & unduh ' : 'Unduh ') + (b.getAttribute('data-fmt') === 'pdf' ? 'PDF' : 'Word'); });
    }
    function unduh(fmt, b) {
      var R = st.susun;
      hentikanDikte();
      if (st.dibuat && st.dibuat.jejak === jejak()) {            // belum diubah sejak dibuat → ambil dari riwayat, tidak membuat dokumen baru
        A.sibuk(b, true);
        return api('dok.unduh', { id: st.dibuat.id, format: fmt }, { timeout: 90000 }).then(function (x) { A.sibuk(b, false); if (!x.ok) return toast(x.message, 'galat'); unduhB64(x.data); toast('Berkas diunduh.'); });
      }
      var k = daftarKosong();
      var lanjut = k.length ? A.konfirmasi('Masih ada isian [isi sendiri]', k.length + ' isian masih bertanda ' + KOSONG + ': ' + k.join(', ') + '. Penanda ini ikut tercetak di dokumen. Tetap buat dokumen?', 'Tetap buat') : Promise.resolve(true);
      lanjut.then(function (ya) {
        if (!ya) return;
        A.sibuk(b, true, 'Membuat…');
        var buktiOn = !!(st.bukti && R.catatan_ids.length);
        var kirimB = { jenis: R.jenis, nilai: st.nilai, judul: R.judul, tanggal: R.tanggal, format: fmt, catatan_ids: R.catatan_ids, skp_ids: R.skp_ids, bukti: buktiOn, sertifikat_id: R.sertifikat_id || '',
          ganti_id: st.edit ? st.edit.id : '', foto_id: R.foto && R.foto.catatan_id ? R.foto.catatan_id : '', isian: isianSimpan(R.jenis) };   // v2.6.0
        api('dok.buat', kirimB, { timeout: 180000 }).then(function (x) {
          A.sibuk(b, false);
          if (!x.ok) {
            if (x.code === 'SUDAH_ADA' && x.data && x.data.id) return tawarkanEdit(x.data.id, x.message);
            if (x.code === 'SETUP') return toast('Butuh satu langkah lagi: jalankan setupAppEnvironment (versi 2.6.0) di editor Apps Script, lalu coba lagi.', 'galat');
            return toast(x.message, 'galat');
          }
          unduhB64(x.data.berkas);
          var baru = !st.edit;
          st.dibuat = { id: x.data.riwayat.id, jejak: jejak() };
          if (!st.edit) st.edit = { id: x.data.riwayat.id, jenis: R.jenis, judul: R.judul || D.info.jenis[R.jenis].label, sertifikat_id: R.sertifikat_id || '', baru: true };   // simpan berikutnya = memperbarui dokumen ini
          if (x.data.landasan) D.info.landasan = x.data.landasan;
          toast(x.message + (x.data.asing && x.data.asing.length ? ' Placeholder tidak dikenal di template: ' + x.data.asing.join(', ') + '.' : ''), x.data.asing && x.data.asing.length ? 'info' : '');
          muatRiwayat(true);                                             // daftar lama tetap tampil sampai yang baru datang
          if (R.jenis === 'webinar' && D.web && baru) D.web.sertifikat.forEach(function (z) {
            if (z.id !== R.sertifikat_id) return;
            if (!z.laporan && z.webinar && D.info.webinar_belum) D.info.webinar_belum--;
            z.laporan = (z.laporan || 0) + 1; z.laporan_id = x.data.riwayat.id; z.laporan_dibuat = x.data.riwayat.dibuat;
          });
          if (x.data.bukti && (x.data.bukti.diisi || x.data.bukti.dipindah) && opsi.segarCatatan) opsi.segarCatatan();
          if (aktif() && st.susun === R) {
            status(); labelSimpan();
            var bar = $('.dk-edit', w);
            if (!bar) { var ai = $('[data-ai-status]', w); if (ai) { ai.insertAdjacentHTML('beforebegin', htmlEdit()); pasangEditBar(); } }
          }
        });
      });
    }

    /* ---------------- 4. ASISTEN AI ---------------- */
    function peringatanAi(hilang, angka) {
      return (hilang ? '<span class="lencana merah">' + hilang + ' tautan/data dari teks asli tidak ada di hasil AI</span>' : '') +
        (angka && angka.length ? '<span class="lencana merah">Angka baru: ' + e(angka.join(', ')) + ' — periksa</span>' : '');
    }
    /** Rapikan satu kolom. teks = isi sekarang; pasang(v) = menulis hasil yang dipilih. */
    function rapikan(teks, label, pasang, b) {
      if (!berisi(teks) || String(teks).split(KOSONG).join('').replace(/\s/g, '').length < 8) return toast('Tulis atau dikte dulu kalimatnya (minimal beberapa kata).', 'info');
      hentikanDikte();
      A.sibuk(b, true);
      api('dok.rapikan', { teks: teks, bagian: label }, { timeout: 120000 }).then(function (r) {
        A.sibuk(b, false); aturTombolAi();
        if (!aktif()) return;
        if (!r.ok) return gagalAi(r);
        perbaruiKuota(r.data); gambarStatusAi();
        var awas = peringatanAi(r.data.hilang, r.data.angka_baru);
        A.modal({ judul: 'Rapikan kalimat: ' + label, lebar: true,
          isi: '<div class="info-kotak kuning" style="margin-bottom:12px"><span class="ms">info</span><span>AI hanya boleh merapikan kalimat. <b>Bandingkan dengan teks asli</b>: pastikan tidak ada fakta, angka, nama, atau kesimpulan yang bertambah atau hilang.</span></div>' +
            (awas ? '<div class="dk-draf-kepala">' + awas + '</div>' : '') +
            '<div class="dk-banding"><div class="bidang"><label>Teks asli</label><textarea readonly id="dk-asli"></textarea></div><div class="bidang"><label for="dk-hasil">Hasil AI (bisa diedit)</label><textarea id="dk-hasil"></textarea>' +
            '<span class="bantu">' + e(r.data.penyedia + ' · ' + r.data.model + (r.data.failover ? ' (' + r.data.failover + ')' : '') + ' · pemakaian hari ini ' + r.data.pakai + '/' + r.data.batas) + '</span></div></div>',
          tombol: [{ teks: 'Tetap pakai teks asli' }, { teks: '<span class="ms">check</span>Pakai hasil AI', kelas: 'btn-utama', aksi: function (m) { pasang($('#dk-hasil', m.isi).value); } }],
          saatBuka: function (m) { $('#dk-asli', m.isi).value = r.data.asli; $('#dk-hasil', m.isi).value = r.data.teks; }
        });
      });
    }
    /** Asisten AI: usulan untuk bagian uraian dokumen ini (semua jenis), dipilih per bagian */
    function draf(b) {
      var R = st.susun; if (!R || !b) return;
      hentikanDikte();
      A.sibuk(b, true, 'AI menulis…');
      api('dok.draf', { jenis: R.jenis, nilai: st.nilai, catatan_ids: R.catatan_ids, sertifikat_id: R.sertifikat_id || '' }, { timeout: 170000 }).then(function (r) {
        A.sibuk(b, false); aturTombolAi();
        if (!aktif() || st.susun !== R) return;
        if (!r.ok) {
          if (r.code === 'NOT_FOUND') { toast('Asisten AI dokumen butuh Apps Script versi 2.2.1. Mode template tetap bisa dipakai.', 'info'); return; }
          return gagalAi(r);
        }
        perbaruiKuota(r.data); gambarStatusAi();
        var Bg = r.data.bagian || {}, kol = R.kolom.filter(function (k) { return Bg[k[0]] !== undefined; });
        if (!kol.length) return toast('AI tidak mengusulkan perubahan. Teks tetap seperti semula.', 'info');
        var web = R.jenis === 'webinar', Mt = r.data.materi || null, LM = (r.data.landasan_materi || []).filter(function (t) { return barisLandasan(st.nilai.landasan).indexOf(t) < 0; });
        var asal = web ? 'materi webinar' + (Mt ? ' (' + Mt.jumlah + ' berkas)' : '') : 'catatan & isian Anda' + (r.data.jumlah_catatan ? ' (' + r.data.jumlah_catatan + ' catatan)' : '');
        A.modal({ judul: 'Asisten AI: ' + D.info.jenis[R.jenis].label, lebar: true,
          isi: '<div class="info-kotak kuning" style="margin-bottom:12px"><span class="ms">info</span><span>Usulan ini hanya dari ' + e(asal) + '. <b>Bandingkan dengan ' + (web ? 'materinya' : 'isi sekarang') + '</b>, hapus yang tidak benar, lalu centang bagian yang mau dipakai. Bagian bertanda ' + e(KOSONG) + ' memang tidak ada bahannya.</span></div>' +
            (Mt && Mt.terpotong ? '<div class="info-kotak" style="margin-bottom:12px"><span class="ms">content_cut</span><span>Materinya panjang: AI hanya membaca sekitar 20.000 karakter pertama (dibagi rata per berkas). Periksa apakah pokok bahasan di bagian akhir materi sudah tercakup.</span></div>' : '') +
            kol.map(function (k) {
              var kk = k[0], usul = Bg[kk], skrg = st.nilai[kk] || '';
              var centang = usul.trim() !== skrg.trim() && (berisi(usul) || !berisi(skrg));
              return '<div class="dk-draf" data-dk="' + e(kk) + '"><div class="dk-draf-kepala"><label class="dk-cek"><input type="checkbox" data-pakai="' + e(kk) + '"' + (centang ? ' checked' : '') + '><b>' + e(k[1]) + '</b></label>' +
                peringatanAi((r.data.hilang || {})[kk], (r.data.angka_baru || {})[kk]) + (usul.indexOf(KOSONG) > -1 ? '<span class="lencana kuning">masih ada ' + e(KOSONG) + '</span>' : '') + '</div>' +
                '<div class="dk-banding"><div class="bidang"><label>Isi sekarang</label><textarea readonly data-skrg="' + e(kk) + '"></textarea></div>' +
                '<div class="bidang"><label>Usulan AI (bisa diedit)</label><textarea data-usul="' + e(kk) + '"></textarea></div></div></div>';
            }).join('') +
            (web && LM.length ? '<div class="dk-draf"><div class="dk-draf-kepala"><b>Dasar hukum yang disebut di materi</b><span class="lencana kuning">usulan, periksa dulu</span></div>' +
              '<p style="font-size:13px;color:var(--abu-2);margin:0 0 8px">Nomor dan tahunnya ada di teks materi, tetapi belum tentu tepat atau masih berlaku. Centang hanya yang sudah Anda pastikan; akan ditambahkan ke landasan hukum.</p><div class="dk-lh">' +
              LM.map(function (t, i) { return '<label class="dk-cek"><input type="checkbox" data-lhm="' + i + '"><span>' + e(t) + '</span></label>'; }).join('') + '</div></div>' : '') +
            '<p class="bantu" style="font-size:12.5px;color:var(--abu)">' + e(r.data.penyedia + ' · ' + r.data.model + (r.data.failover ? ' (' + r.data.failover + ')' : '') + ' · pemakaian hari ini ' + r.data.pakai + '/' + r.data.batas) + '</p>',
          tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">check</span>Pakai bagian yang dicentang', kelas: 'btn-utama', aksi: function (m) {
            var n = 0;
            kol.forEach(function (k) { if ($('[data-pakai="' + k[0] + '"]', m.isi).checked) { pasangNilai(k[0], $('[data-usul="' + k[0] + '"]', m.isi).value); n++; } });
            var tambah = LM.filter(function (t, i) { var c = $('[data-lhm="' + i + '"]', m.isi); return c && c.checked; });
            if (tambah.length) { pasangNilai('landasan', nomori(barisLandasan(st.nilai.landasan).concat(tambah))); n++; }
            toast(n ? n + ' bagian diganti usulan AI. Periksa lagi sebelum diunduh.' : 'Tidak ada bagian yang diganti.');
          } }],
          saatBuka: function (m) {
            kol.forEach(function (k) {
              $('[data-skrg="' + k[0] + '"]', m.isi).value = st.nilai[k[0]] || '';
              $('[data-usul="' + k[0] + '"]', m.isi).value = Bg[k[0]];
            });
          }
        });
      });
    }
  }

  A.dokumen = { render: render, muatInfo: muatInfo };
})();
