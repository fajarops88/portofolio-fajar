/*
 * admin-rekam.js — modul rekam jejak di bagian "Tentang Saya":
 *   Sertifikat (PDF privat → gambar publik via pdf.js), Agenda Kegiatan (kuliah/seminar/rapat, berulang mingguan),
 *   dan Wawasan & Insight (artikel terjadwal). Kinerja Harian ada di admin-ekinerja.js (memakai bantuan A.rekam dari berkas ini).
 * Data disimpan lewat konten.* (CRUD generik); PDF sertifikat lewat sertifikat.pdf / sertifikat.gambar / sertifikat.privat.
 * v2.4.0: kolom nomor, tanggal mulai/berakhir, durasi JP + tombol "Isi otomatis dari PDF"
 *   (teks PDF dibaca di browser oleh admin-sertbaca.js; PDF pindaian → gambar halaman 1 → sertifikat.baca / AI).
 * v2.4.1: SEMUA sertifikat dibaca AI (sertifikat.baca): PDF berteks → teks PDF, PDF pindaian → gambar halaman 1.
 *   Pembacaan teks di browser menjadi cadangan (AI mati/gagal/kuota habis) dan pengisi kolom yang tidak ditemukan AI.
 *   Gambar JPG untuk situs tetap dibuat di browser dari halaman 1 PDF (tidak lewat AI).
 * v2.4.2: AI juga mengusulkan nama, penerbit, dan tahun. Kolom itu tampil di situs & CV, jadi hanya diisi bila kosong
 *   (nama dari nama berkas dianggap kosong); bila sudah terisi dan berbeda → usulan dengan tombol "Pakai".
 *   Tombol "Pengaturan AI" membuka Kinerja Harian → Asisten AI.
 * v2.4.2: VERIFIKASI kelengkapan — wajib terisi: nomor, tanggal mulai & berakhir, JP, penerbit, tahun, gambar.
 *   Daftar: lencana "Belum lengkap" + kolom yang kosong, KPI & filter, tombol "Tandai sudah diperiksa".
 *   Form: saklar "Sudah diperiksa" (kolom diperiksa = tanggal); simpan data belum lengkap → pilihan
 *   Lengkapi dulu / Simpan, tandai belum lengkap / Tandai sudah diperiksa & simpan.
 * v2.4.4: tanggal kegiatan tidak tertulis → tanggal mulai & berakhir diisi tanggal terbit (bertanda "dari tanggal terbit").
 * v2.4.5: kolom Tanggal terbit (khusus dashboard); "Diperiksa AI" vs "Diperiksa" (kolom diperiksa_oleh);
 *   tombol "Verifikasi dengan AI": baca PDF tiap sertifikat (belum lengkap / semua), isi kolom data yang kosong,
 *   tandai Diperiksa AI bila AI yakin kolom sisanya tidak tertulis, catat perbedaan tanpa menimpa, laporan CSV.
 * v2.4.3: hitungan detik selama AI membaca; lama baca tampil di status; tombol "Buka pengaturan AI" juga saat semua penyedia gagal.
 * Semua isi dari server ditampilkan lewat esc() — tidak ada innerHTML dari data mentah.
 */
(function () {
  'use strict';
  var A = window.ADM, $ = A.$, $$ = A.$$, e = A.e, api = A.api, toast = A.toast;
  var KAT_AGENDA = [['Kuliah', 'school', 'biru'], ['Seminar', 'campaign', 'kuning'], ['Rapat', 'groups', 'hijau'], ['Lainnya', 'event', 'abu']];
  var JENIS_SERT = ['Sertifikat', 'Piagam', 'Penghargaan', 'Lisensi', 'Surat Keputusan', 'Ijazah'];
  var PER_HAL = 30;

  /* =====================================================================
   * BANTUAN BERSAMA
   * ===================================================================== */
  function daftar(tabel, paksa) {
    var c = A.S.cache.konten;
    if (!paksa && c && c[tabel] && !(c._belumSetup && c._belumSetup.indexOf(tabel) > -1)) return Promise.resolve(c[tabel]);
    return api('konten.list', { tabel: tabel }).then(function (r) {
      if (!r.ok) { var g = new Error(r.message); g.kode = r.code; throw g; }
      A.S.cache.konten = A.S.cache.konten || {};
      A.S.cache.konten[tabel] = r.data;
      if (A.S.cache.konten._belumSetup) A.S.cache.konten._belumSetup = A.S.cache.konten._belumSetup.filter(function (t) { return t !== tabel; });
      return r.data;
    });
  }
  function simpanLokal(tabel, row) {
    var l = A.S.cache.konten[tabel], i = l.findIndex(function (z) { return z.id === row.id; });
    if (i > -1) l[i] = row; else l.unshift(row);
  }
  function galatModul(el, x) {
    el.innerHTML = x.kode === 'SETUP'
      ? '<div class="kepala-hal"><div><h1>Perlu satu langkah lagi</h1><p>Database belum punya sheet untuk menu ini.</p></div></div><div class="info-kotak kuning"><span class="ms">build</span><span>Buka <b>editor Apps Script</b> → pilih fungsi <b>setupAppEnvironment</b> → klik <b>Jalankan</b>. Setup aman diulang: data yang sudah ada tidak diubah. Setelah selesai, muat ulang halaman ini.</span></div>'
      : A.kosong('error', x.message);
  }
  function kepala(judul, ket, tombol, jangkar) {
    return '<div class="kepala-hal"><div><h1>' + e(judul) + '</h1><p>' + ket + '</p></div><div class="aksi"><a class="btn btn-garis" href="./#' + (jangkar || 'about') + '" target="_blank" rel="noopener"><span class="ms">visibility</span>Pratinjau</a>' + tombol + '</div></div>';
  }
  function kpi(label, ikon, nilai, ket, sorot) {
    return '<div class="panel kpi' + (sorot ? ' sorot' : '') + '"><div class="atas">' + e(label) + '<span class="ms">' + ikon + '</span></div><b>' + nilai + '</b><small>' + ket + '</small></div>';
  }
  function saklarItem(r) { return '<label class="saklar" title="Tampil di landing page"><input type="checkbox" data-tampil' + (r.tampil === 'Ya' ? ' checked' : '') + ' aria-label="Tampilkan di situs"><span></span></label>'; }
  var POLA_WEBINAR = /webinar|seminar|talk\s?show|kuliah\s+umum/i;   // v2.5.0: sama dengan WEB_POLA di 17_Webinar.gs
  function tombolMini(attr, ikon, label, merah) { return '<button class="btn btn-ikon mini' + (merah ? ' merah' : '') + '" type="button" ' + attr + ' aria-label="' + e(label) + '" title="' + e(label) + '"><span class="ms">' + ikon + '</span></button>'; }
  function cocokCari(r, q) { return !q || JSON.stringify(r).toLowerCase().indexOf(q.toLowerCase()) > -1; }
  function bulanTahun(s) { var m = String(s || '').match(/^(\d{4})-(\d{2})/); return m ? API.BULAN_PANJANG[+m[2] - 1] + ' ' + m[1] : ''; }
  /** tombol tampil, ubah, hapus untuk daftar .item (data-id) */
  function pasangAksiDaftar(el, tabel, opsi) {
    var d = $('#daftar', el); if (!d) return;
    var cari = function (it) { return A.S.cache.konten[tabel].filter(function (z) { return z.id === it.dataset.id; })[0]; };
    d.addEventListener('click', function (ev) {
      var it = ev.target.closest('.item'); if (!it) return;
      var r = cari(it); if (!r) return;
      if (ev.target.closest('[data-ubah]')) opsi.ubah(r);
      if (ev.target.closest('[data-salin]') && opsi.salin) opsi.salin(r);
      if (ev.target.closest('[data-gambar]') && opsi.gambar) opsi.gambar(r, ev.target.closest('[data-gambar]'));
      if (ev.target.closest('[data-hapus]')) A.konfirmasi('Hapus ' + opsi.tunggal + '?', '"' + (r.nama || r.judul || r.kegiatan || '') + '" akan dihapus permanen.' + (opsi.catatanHapus || ''), 'Hapus', true).then(function (ya) {
        if (!ya) return;
        api('konten.hapus', { tabel: tabel, ids: [r.id] }).then(function (x) {
          if (!x.ok) return toast(x.message, 'galat');
          A.S.cache.konten[tabel] = A.S.cache.konten[tabel].filter(function (z) { return z.id !== r.id; });
          toast(x.message); opsi.gambarUlang();
        });
      });
    });
    d.addEventListener('change', function (ev) {
      if (!ev.target.matches('[data-tampil]')) return;
      var it = ev.target.closest('.item'), on = ev.target.checked, r = cari(it);
      r.tampil = on ? 'Ya' : 'Tidak'; it.classList.toggle('tersembunyi', !on);
      api('konten.tampil', { tabel: tabel, id: r.id, tampil: on }).then(function (x) {
        if (!x.ok) { r.tampil = on ? 'Tidak' : 'Ya'; ev.target.checked = !on; it.classList.toggle('tersembunyi', on); return toast(x.message, 'galat'); }
        toast(x.message); if (opsi.setelahTampil) opsi.setelahTampil();
      });
    });
  }
  /** daftar bertahap: tampilkan n pertama + tombol "muat lebih banyak" */
  function potong(rows, n) {
    return { rows: rows.slice(0, n), lebih: rows.length > n ? '<div style="display:flex;justify-content:center;margin-top:14px"><button class="btn btn-garis btn-kecil" type="button" id="b-lebih"><span class="ms">expand_more</span>Tampilkan ' + Math.min(PER_HAL, rows.length - n) + ' lagi (' + (rows.length - n) + ' tersisa)</button></div>' : '' };
  }
  /** blok unggah gambar (pratinjau + pilih + hapus); onPilih(berkas|null) */
  function blokGambar(id, url, label, bantu, rasio) {
    return '<div class="bidang penuh"><span class="label">' + e(label) + '</span><div class="unggah-foto lebar"><span class="pratinjau" id="pv-' + id + '"' + (rasio ? ' style="aspect-ratio:' + rasio + ';height:auto"' : '') + '>' + (url ? '<img src="' + e(url) + '" alt="" referrerpolicy="no-referrer">' : '<span class="ms">image</span>') + '</span>' +
      '<div style="display:flex;flex-direction:column;gap:8px"><div style="display:flex;gap:8px;flex-wrap:wrap"><label class="btn btn-garis btn-kecil"><span class="ms">upload_file</span>Pilih Gambar<input type="file" accept="image/jpeg,image/png,image/webp" id="in-' + id + '" class="sr-only"></label>' +
      '<button class="btn btn-teks btn-kecil" type="button" id="hapus-' + id + '"' + (url ? '' : ' hidden') + '><span class="ms">delete</span>Hapus</button></div><small style="color:var(--abu)" id="ket-' + id + '">' + e(bantu) + '</small></div></div><span class="galat"></span></div>';
  }
  function pasangBlokGambar(akar, id, maks, onPilih) {
    var inp = $('#in-' + id, akar), hapus = $('#hapus-' + id, akar);
    inp.onchange = function () {
      var fl = inp.files[0]; if (!fl) return;
      API.kompresGambar(fl, maks || 1600, .84).then(function (b) {
        if (b.ukuran > 2 * 1024 * 1024) throw new Error('Gambar ' + (b.ukuran / 1048576).toFixed(1) + ' MB melebihi batas 2 MB setelah dikompres.');
        $('#pv-' + id, akar).innerHTML = '<img src="data:' + b.mime + ';base64,' + b.b64 + '" alt="">';
        $('#ket-' + id, akar).textContent = fl.name + ' · ' + Math.round(b.ukuran / 1024) + ' KB (diunggah saat disimpan)';
        hapus.hidden = false;
        onPilih({ nama: b.nama, mime: b.mime, b64: b.b64 });
      }).catch(function (z) { toast(z.message, 'galat'); });
      inp.value = '';
    };
    hapus.onclick = function () { $('#pv-' + id, akar).innerHTML = '<span class="ms">image</span>'; $('#ket-' + id, akar).textContent = 'Gambar akan dihapus saat disimpan.'; hapus.hidden = true; onPilih(null); };
  }
  /** kirim form: respon VALIDASI → tandai bidang; sukses → simpan ke cache */
  function kirimForm(f, tabel, kirim, selesai) {
    return api('konten.simpan', kirim, { timeout: 180000 }).then(function (r) {
      if (!r.ok) { A.tandaiGalat(f, r.data && r.data.galat); toast(r.message, 'galat'); return false; }
      simpanLokal(tabel, r.data); toast(r.message); selesai(r.data);
    });
  }

  /** v2.4.2: Esc pada dialog di atas form hanya menutup dialog itu — form di bawahnya (dan isiannya) tidak ikut tertutup */
  function escSatuLapis() {
    var f = function (ev) {
      if (ev.key !== 'Escape') return;
      ev.stopImmediatePropagation();
      var semua = document.querySelectorAll('.modal-latar'), atas = semua[semua.length - 1], t = atas && atas.querySelector('[data-tutup]');
      if (t) t.click();
    };
    document.addEventListener('keydown', f, true);
    return function () { document.removeEventListener('keydown', f, true); };
  }

  /** v2.4.1: hasil AI = utama; hasil pembacaan teks di browser (lokal) hanya mengisi kolom yang tidak ditemukan AI,
   *  dan perbedaan keduanya dicatat supaya admin bisa membandingkan. (v2.4.5: dipindah ke tingkat modul — dipakai form & verifikasi massal) */
  function gabungAi(d, lokal) {
    lokal = lokal || {};
    var rata = function (s) { return String(s || '').replace(/[\s.]/g, '').toUpperCase(); };
    var g = { nomor: d.nomor_sertifikat || '', mulai: d.tanggal_mulai || '', akhir: d.tanggal_berakhir || d.tanggal_mulai || '', jp: d.durasi_jp || '',
      terbit: d.tanggal_terbit || lokal.terbit || '', nama: d.nama || '', penerbit: d.penerbit || '', tahun: d.tahun || '', catatan: [], _sumber: {} };
    var dariTeks = [], beda = [];
    if (!g.nomor && lokal.nomor) { g.nomor = lokal.nomor; g._sumber.nomor = 'teks PDF'; dariTeks.push('nomor'); }
    else if (g.nomor && lokal.nomor && rata(g.nomor) !== rata(lokal.nomor)) beda.push('nomor ' + lokal.nomor);
    if (!g.mulai && lokal.mulai) { g.mulai = lokal.mulai; g.akhir = lokal.akhir || lokal.mulai; g._sumber.mulai = g._sumber.akhir = 'teks PDF'; dariTeks.push('tanggal'); }
    else if (g.mulai && lokal.mulai && (g.mulai !== lokal.mulai || g.akhir !== (lokal.akhir || lokal.mulai)))
      beda.push('tanggal ' + API.tglHari(lokal.mulai) + (lokal.akhir && lokal.akhir !== lokal.mulai ? ' – ' + API.tglHari(lokal.akhir) : ''));
    if (!g.jp && lokal.jp) { g.jp = lokal.jp; g._sumber.jp = 'teks PDF'; dariTeks.push('JP'); if (lokal.satuan === 'jam') g.catatan.push('Tertulis ' + lokal.jp + ' jam (bukan JP)'); }
    else if (g.jp && lokal.jp && +g.jp !== +lokal.jp) beda.push(lokal.jp + ' ' + (lokal.satuan || 'JP'));
    if (d.satuan === 'jam' && d.durasi_jp) g.catatan.push('Tertulis ' + d.durasi_jp + ' jam (bukan JP)');
    if (dariTeks.length) g.catatan.push('AI tidak menemukan ' + dariTeks.join(', ') + ' — diisi dari pembacaan teks');
    if (beda.length) g.catatan.push('Pembacaan teks berbeda: ' + beda.join('; '));
    if (d.catatan) g.catatan.push('AI: ' + d.catatan);
    if (d.yakin && d.yakin !== 'tinggi') g.catatan.push('Keyakinan AI: ' + d.yakin);
    if (d.failover) g.catatan.push(d.failover);
    return g;
  }
  /** v2.4.4: tanggal pelaksanaan tidak tertulis → tanggal mulai & berakhir = tanggal terbit (keputusan Fajar, 9 Des 2026).
   *  cadangan = tanggal terbit yang sudah ada di form/sheet bila AI tidak menemukannya. */
  function aturTerbit(h, cadangan) {
    var t = h.terbit || cadangan || '';
    if (h.mulai || !t) return h;
    var o = Object.assign({}, h, { mulai: t, akhir: t, _dariTerbit: true, _terbitDipakai: t });   // terbit tidak diubah: cadangan sudah ada di form/sheet
    o._sumber = Object.assign({}, h._sumber || {}, { mulai: 'tanggal terbit', akhir: 'tanggal terbit' });
    return o;
  }

  /* v2.4.0: gaya blok "Data pelatihan" & tanda kolom yang terisi dari berkas */
  function gayaIsi() {
    if (document.getElementById('gaya-sert-isi')) return;
    var s = document.createElement('style'); s.id = 'gaya-sert-isi';
    s.textContent = '.sert-isi{border-top:1px solid var(--garis);padding-top:14px;margin-top:2px}' +
      '.sert-isi-kepala{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}' +
      '.sert-isi-kepala b{display:block;font-size:15px}.sert-isi-kepala small{color:var(--abu);font-size:13px}' +
      '.sert-isi-status{margin:8px 0 0;font-size:13.5px;line-height:1.5;color:var(--abu-2);padding:8px 10px;border-radius:8px;background:var(--permukaan-tinggi);overflow-wrap:anywhere}' +
      '.sert-isi-status.hijau{background:color-mix(in srgb,var(--hijau,#1a7f37) 10%,transparent)}' +
      '.sert-isi-status.kuning{background:color-mix(in srgb,var(--kuning,#b58100) 14%,transparent)}' +
      '.bidang.dari-berkas input{border-color:var(--kuning,#b58100);background:color-mix(in srgb,var(--kuning,#b58100) 7%,transparent)}' +
      '.tanda-isi{margin-left:8px;font-size:11.5px;font-weight:600;color:var(--kuning-teks,#8a6300);white-space:nowrap}' +
      '.ms.putar{animation:putar-isi 1s linear infinite;display:inline-block;font-size:16px;vertical-align:-3px}@keyframes putar-isi{to{transform:rotate(360deg)}}' +
      '@media (prefers-reduced-motion:reduce){.ms.putar{animation:none}}';
    document.head.appendChild(s);
  }

  /* ---------- PDF → gambar (halaman 1) ---------- */
  var pdfSiap = null;
  function muatPdfJs() {
    if (!pdfSiap) pdfSiap = API.muatSkrip(API.LIB.pdfjs).then(function () {
      if (!window.pdfjsLib) throw new Error('pdf.js tidak tersedia.');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = API.LIB.pdfjsWorker;
      return window.pdfjsLib;
    }).catch(function (x) { pdfSiap = null; throw new Error('Pustaka PDF gagal dimuat (periksa koneksi): ' + x.message); });
    return pdfSiap;
  }
  function b64keBytes(b64) { var s = atob(b64), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  /** b64 PDF → { nama, mime:'image/jpeg', b64, ukuran } (halaman pertama, sisi terpanjang ≤ 1600 px) */
  function gambarDariPdf(b64, nama) {
    return muatPdfJs().then(function (lib) { return lib.getDocument({ data: b64keBytes(b64), isEvalSupported: false }).promise; }).then(function (doc) {
      return doc.getPage(1).then(function (hal) {
        var v1 = hal.getViewport({ scale: 1 }), skala = Math.min(4, 1600 / Math.max(v1.width, v1.height)), vp = hal.getViewport({ scale: skala });
        var cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
        return hal.render({ canvasContext: cx, viewport: vp }).promise.then(function () {
          var url = cv.toDataURL('image/jpeg', .85), out = url.split(',')[1];
          try { doc.destroy(); } catch (z) {}
          return { nama: String(nama || 'sertifikat').replace(/\.pdf$/i, '') + '.jpg', mime: 'image/jpeg', b64: out, ukuran: Math.round(out.length * .75) };
        });
      });
    });
  }
  /** v2.4.0: b64 PDF → teks (maks. 3 halaman; tabel JP kadang di halaman 2) */
  function teksDariPdf(b64) {
    return muatPdfJs().then(function (lib) { return lib.getDocument({ data: b64keBytes(b64), isEvalSupported: false }).promise; }).then(function (doc) {
      var n = Math.min(3, doc.numPages), hal = [], urut = Promise.resolve();
      for (var i = 1; i <= n; i++) (function (k) { urut = urut.then(function () { return doc.getPage(k).then(function (pg) { return pg.getTextContent(); }).then(function (tc) { hal.push(tc.items); }); }); })(i);
      return urut.then(function () { try { doc.destroy(); } catch (z) {} return window.SertBaca.susunTeks(hal); });
    });
  }
  /** sumber sertifikat berupa gambar (bukan PDF) → kompres ulang */
  function gambarDariB64(b64, mime, nama) {
    var blob = new Blob([b64keBytes(b64)], { type: mime }), fl;
    try { fl = new File([blob], nama || 'sertifikat.jpg', { type: mime }); } catch (z) { fl = blob; fl.name = nama || 'sertifikat.jpg'; }
    return API.kompresGambar(fl, 1600, .85);
  }
  function bacaB64(fl) {
    return new Promise(function (ok, gagal) {
      var fr = new FileReader();
      fr.onload = function () { ok(String(fr.result).split(',')[1] || ''); };
      fr.onerror = function () { gagal(new Error('Gagal membaca berkas.')); };
      fr.readAsDataURL(fl);
    });
  }

  /* =====================================================================
   * MODUL: SERTIFIKAT
   * ===================================================================== */
  A.MODUL.sertifikat = { judul: 'Sertifikat', ikon: 'workspace_premium', render: function (el, param) {
    var f = { cari: '', jenis: '', status: '' }, n = PER_HAL;
    // v2.4.2: kelengkapan data & verifikasi
    var hariIni = function () { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
    var kurangSert = function (r) {
      var k = [], ada = function (v) { return String(v === undefined || v === null ? '' : v).trim() !== ''; };
      if (!ada(r.nomor_sertifikat)) k.push('nomor');
      if (!ada(r.tanggal_mulai) || !ada(r.tanggal_berakhir)) k.push('tanggal');
      if (!ada(r.durasi_jp)) k.push('JP');
      if (!ada(r.penerbit)) k.push('penerbit');
      if (!ada(r.tahun)) k.push('tahun');
      if (!ada(r.url_gambar)) k.push('gambar');
      return k;
    };
    var perluPeriksa = function (r) { return !r.diperiksa && kurangSert(r).length > 0; };
    var gambar = function () {
      var semua = A.S.cache.konten.Sertifikat || [];
      var tampilSitus = semua.filter(function (r) { return r.tampil === 'Ya' && r.url_gambar; }).length;
      var belum = semua.filter(function (r) { return !r.url_gambar && r.pdf_id; });
      var publik = semua.filter(function (r) { return r.pdf_id && r.pdf_privat !== 'Ya'; });
      var jenis = {}; semua.forEach(function (r) { jenis[r.jenis || 'Sertifikat'] = (jenis[r.jenis || 'Sertifikat'] || 0) + 1; });
      var periksa = semua.filter(perluPeriksa);
      var rows = semua.filter(function (r) {
        if (!cocokCari(r, f.cari)) return false;
        if (f.jenis && (r.jenis || 'Sertifikat') !== f.jenis) return false;
        if (f.status === 'tampil') return r.tampil === 'Ya' && !!r.url_gambar;
        if (f.status === 'sembunyi') return r.tampil !== 'Ya';
        if (f.status === 'belum') return !r.url_gambar;
        if (f.status === 'publik') return r.pdf_id && r.pdf_privat !== 'Ya';
        if (f.status === 'periksa') return perluPeriksa(r);
        if (f.status === 'diperiksa') return !!r.diperiksa && kurangSert(r).length > 0;
        if (f.status === 'diperiksa-ai') return !!r.diperiksa && r.diperiksa_oleh === 'AI';
        return true;
      });
      var p = potong(rows, n);
      el.innerHTML = kepala('Sertifikat', 'PDF disimpan <b>privat</b> di Google Drive. Pengunjung situs hanya melihat <b>gambar</b> sertifikat (halaman pertama PDF).', '<button class="btn btn-garis" type="button" id="b-verif-ai" title="AI membaca PDF tiap sertifikat: isi kolom kosong, tandai yang memang tidak tertulis, catat perbedaan"><span class="ms">fact_check</span>Verifikasi dengan AI</button><button class="btn btn-utama" type="button" id="b-tambah"><span class="ms">add</span>Tambah sertifikat</button>') +
        '<div class="grid-kpi">' + kpi('Total sertifikat', 'workspace_premium', A.angka(semua.length), Object.keys(jenis).length + ' jenis') +
        kpi('Tampil di situs', 'public', A.angka(tampilSitus), 'punya gambar & diaktifkan') +
        kpi('Belum bergambar', 'image_not_supported', A.angka(belum.length), belum.length ? '<button class="btn btn-teks btn-kecil" type="button" id="b-massal" style="padding:0;min-height:0">Buat gambar dari PDF →</button>' : 'semua sudah punya gambar', belum.length) +
        kpi('PDF bisa dibuka lewat link', 'link', A.angka(publik.length), publik.length ? '<button class="btn btn-teks btn-kecil" type="button" id="b-privat" style="padding:0;min-height:0">Jadikan privat →</button>' : 'semua PDF privat') +
        kpi('Belum lengkap', 'fact_check', A.angka(periksa.length), periksa.length ? '<button class="btn btn-teks btn-kecil" type="button" id="b-f-periksa" style="padding:0;min-height:0">Periksa sekarang →</button>' : 'lengkap atau sudah diperiksa', periksa.length) + '</div>' +
        (belum.length ? '<div class="info-kotak kuning" style="margin-bottom:20px"><span class="ms">info</span><span><b>' + belum.length + ' sertifikat belum punya gambar</b> sehingga belum tampil di situs. Gambar dibuat otomatis dari halaman pertama PDF di browser ini (±3–6 detik per sertifikat).</span></div>' : '') +
        '<section class="panel"><div class="alat"><span class="cari"><span class="ms">search</span><input class="input" id="cari" placeholder="Cari nama, penerbit, tahun…" value="' + e(f.cari) + '" aria-label="Cari sertifikat"></span>' +
        '<select class="input" id="f-jenis" aria-label="Filter jenis"><option value="">Semua jenis</option>' + Object.keys(jenis).sort().map(function (j) { return '<option' + (f.jenis === j ? ' selected' : '') + '>' + e(j) + '</option>'; }).join('') + '</select>' +
        '<select class="input" id="f-status" aria-label="Filter status">' + [['', 'Semua status'], ['tampil', 'Tampil di situs'], ['sembunyi', 'Disembunyikan'], ['belum', 'Belum bergambar'], ['publik', 'PDF masih bisa dibuka lewat link'], ['periksa', 'Belum lengkap (perlu diperiksa)'], ['diperiksa', 'Sudah diperiksa, ada kolom kosong'], ['diperiksa-ai', 'Diperiksa oleh AI']].map(function (o) { return '<option value="' + o[0] + '"' + (f.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="panel-kepala" style="margin-top:6px"><div><p>Diurutkan dari tahun terbaru. ' + rows.length + ' dari ' + semua.length + ' sertifikat.</p></div></div>' +
        (rows.length ? '<div class="daftar-item" id="daftar">' + p.rows.map(item).join('') + '</div>' + p.lebih : A.kosong('workspace_premium', semua.length ? 'Tidak ada sertifikat yang cocok dengan filter.' : 'Belum ada sertifikat. Tambahkan, atau impor dari situs lama lewat menu Migrasi.')) + '</section>';
      $('#b-tambah').onclick = function () { form({}); };
      $('#b-verif-ai').onclick = function () { verifAi(); };
      if ($('#b-massal')) $('#b-massal').onclick = function () { massal(belum); };
      if ($('#b-privat')) $('#b-privat').onclick = function () { jadikanPrivat(publik); };
      if ($('#b-f-periksa')) $('#b-f-periksa').onclick = function () { f.status = 'periksa'; n = PER_HAL; gambar(); };
      if ($('#b-lebih')) $('#b-lebih').onclick = function () { n += PER_HAL; gambar(); };
      var tm; $('#cari').oninput = function () { var v = this.value; clearTimeout(tm); tm = setTimeout(function () { f.cari = v; n = PER_HAL; gambar(); var c = $('#cari'); c.focus(); c.setSelectionRange(v.length, v.length); }, 300); };
      $('#f-jenis').onchange = function () { f.jenis = this.value; n = PER_HAL; gambar(); };
      $('#f-status').onchange = function () { f.status = this.value; n = PER_HAL; gambar(); };
      pasangAksiDaftar(el, 'Sertifikat', { tunggal: 'sertifikat', ubah: form, gambarUlang: gambar, setelahTampil: gambar, catatanHapus: ' Gambar publik dan berkas PDF-nya ikut dipindah ke sampah Google Drive (bisa dipulihkan 30 hari).',
        gambar: function (r, b) { A.sibuk(b, true); buatGambar(r).then(function () { toast('Gambar sertifikat diperbarui.'); gambar(); }).catch(function (x) { A.sibuk(b, false); toast(x.message, 'galat'); }); } });
      // v2.4.2: "Tandai sudah diperiksa" langsung dari daftar (kolom kosong memang tidak tercantum di sertifikat)
      var dEl = $('#daftar', el);
      if (dEl) dEl.addEventListener('click', function (ev) {
        var lw = ev.target.closest('[data-lapweb]');                       // v2.5.0 → Kinerja Harian → Dokumen Dinas → Laporan Hasil Webinar
        if (lw) { location.hash = '#/kinerja/dokumen/webinar/' + encodeURIComponent(lw.closest('.item').dataset.id); return; }
        var b = ev.target.closest('[data-periksa]'); if (!b) return;
        var it = b.closest('.item'), r = (A.S.cache.konten.Sertifikat || []).filter(function (z) { return z.id === it.dataset.id; })[0]; if (!r) return;
        A.sibuk(b, true);
        var tgl = hariIni();
        api('konten.simpan', { tabel: 'Sertifikat', data: { id: r.id, nama: r.nama, penerbit: r.penerbit || '', tahun: r.tahun || '', jenis: r.jenis || 'Sertifikat', tampil: r.tampil === 'Ya', diperiksa: tgl, diperiksa_oleh: 'Admin' } }).then(function (x) {
          if (!x.ok) { A.sibuk(b, false); return toast(x.message, 'galat'); }
          r.diperiksa = tgl; r.diperiksa_oleh = 'Admin'; toast('"' + r.nama + '" ditandai sudah diperiksa. Batalkan lewat Ubah bila keliru.'); gambar();
        });
      });
    };
    var item = function (r) {
      var sembunyi = r.tampil !== 'Ya' || !r.url_gambar, kurang = kurangSert(r), pp = !r.diperiksa && kurang.length > 0;
      return '<div class="item' + (sembunyi ? ' tersembunyi' : '') + '" data-id="' + e(r.id) + '"><span class="gambar" style="width:64px;height:46px">' + (r.url_gambar ? '<img src="' + e(r.url_gambar) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="ms">workspace_premium</span>') + '</span>' +
        '<span class="badan"><b>' + e(r.nama) + '</b><small>' + e([r.penerbit, r.tahun, r.jenis, r.durasi_jp ? r.durasi_jp + ' JP' : ''].filter(Boolean).join(' · ')) +
        (pp ? ' · <span style="color:#8A6300;font-weight:600">kosong: ' + e(kurang.join(', ')) + '</span>' : '') + '</small></span><span class="ujung">' +
        (pp ? '<span class="lencana kuning" title="Kosong: ' + e(kurang.join(', ')) + '">Belum lengkap</span>' : kurang.length ? '<span class="lencana ' + (r.diperiksa_oleh === 'AI' ? 'biru' : 'abu') + '" title="Diperiksa ' + (r.diperiksa_oleh === 'AI' ? 'oleh AI ' : '') + e(API.tglHari(r.diperiksa)) + ' — kosong karena tidak tercantum: ' + e(kurang.join(', ')) + '">' + (r.diperiksa_oleh === 'AI' ? 'Diperiksa AI' : 'Diperiksa') + '</span>' : '') +
        (!r.url_gambar ? '<span class="lencana oranye">Belum bergambar</span>' : '') + (r.pdf_id && r.pdf_privat !== 'Ya' ? '<span class="lencana kuning" title="PDF masih bisa dibuka siapa pun yang punya link-nya (diatur situs lama)">PDF publik</span>' : '') +
        (pp ? tombolMini('data-periksa', 'task_alt', 'Tandai sudah diperiksa (kolom kosong memang tidak tercantum di sertifikat)') : '') +
        (POLA_WEBINAR.test(r.nama || '') ? tombolMini('data-lapweb', 'co_present', 'Buat laporan hasil webinar dari sertifikat ini') : '') +   // v2.5.0
        saklarItem(r) + (r.pdf_id ? '<a class="btn btn-ikon mini" href="https://drive.google.com/file/d/' + e(r.pdf_id) + '/view" target="_blank" rel="noopener" aria-label="Buka PDF" title="Buka PDF (hanya Anda)"><span class="ms">picture_as_pdf</span></a>' + tombolMini('data-gambar', 'autorenew', 'Buat ulang gambar dari PDF') : '') +
        tombolMini('data-ubah', 'edit', 'Ubah') + tombolMini('data-hapus', 'delete', 'Hapus', true) + '</span></div>';
    };
    /** satu sertifikat: ambil PDF → render halaman 1 → simpan gambar */
    var buatGambar = function (r) {
      return api('sertifikat.pdf', { id: r.id }, { timeout: 120000 }).then(function (x) {
        if (!x.ok) throw new Error(x.message);
        return x.data.mime === 'application/pdf' ? gambarDariPdf(x.data.b64, x.data.nama) : gambarDariB64(x.data.b64, x.data.mime, x.data.nama);
      }).then(function (g) {
        if (g.ukuran > 2 * 1024 * 1024) throw new Error('Gambar hasil render ' + (g.ukuran / 1048576).toFixed(1) + ' MB terlalu besar.');
        return api('sertifikat.gambar', { id: r.id, berkas: { nama: g.nama, mime: g.mime, b64: g.b64 }, massal: true }, { timeout: 120000 });
      }).then(function (x) {
        if (!x.ok) throw new Error(x.message);
        r.url_gambar = x.data.url_gambar; r.gambar_id = x.data.gambar_id;
        return r;
      });
    };
    var massal = function (antre) {
      var jalan = false, henti = false, selesai = 0, gagal = [];
      var m = A.modal({ judul: 'Buat gambar dari PDF', isi: '<p style="color:var(--abu-2)">Halaman pertama setiap PDF dijadikan gambar JPG lalu disimpan di folder <b>Sertifikat</b> (gambar dibagikan agar tampil di situs; PDF tetap tidak dibagikan oleh app ini).</p>' +
        '<div class="info-kotak"><span class="ms">schedule</span><span>' + antre.length + ' sertifikat · perkiraan ' + Math.max(1, Math.round(antre.length * 4 / 2 / 60)) + ' menit. Biarkan tab ini terbuka sampai selesai.</span></div>' +
        '<div class="bilah" style="height:10px;border-radius:99px;background:var(--permukaan-tinggi);overflow:hidden"><i id="mg-bilah" style="display:block;height:100%;width:0;background:var(--utama);transition:width .3s"></i></div><p id="mg-status" style="font-size:14px;color:var(--abu-2)">Siap.</p><div id="mg-galat"></div>',
        tombol: [{ teks: 'Tutup', aksi: function () { henti = true; gambar(); } }, { teks: '<span class="ms">play_arrow</span>Mulai', kelas: 'btn-utama', aksi: function (mm, b) {
          if (jalan) { henti = true; b.disabled = true; return false; }
          jalan = true; b.innerHTML = '<span class="ms">stop</span>Hentikan';
          var antrean = antre.slice(), status = $('#mg-status', mm.isi), bilah = $('#mg-bilah', mm.isi);
          var perbarui = function (teks) { bilah.style.width = Math.round((selesai + gagal.length) / antre.length * 100) + '%'; status.textContent = teks || ((selesai + gagal.length) + ' / ' + antre.length + ' diproses · ' + selesai + ' berhasil' + (gagal.length ? ' · ' + gagal.length + ' gagal' : '')); };
          var pekerja = function () {
            if (henti || !antrean.length) return Promise.resolve();
            var r = antrean.shift();
            return buatGambar(r).then(function () { selesai++; }, function (x) { gagal.push(r.nama + ': ' + x.message); }).then(function () { perbarui(); return pekerja(); });
          };
          muatPdfJs().then(function () { perbarui(); return Promise.all([pekerja(), pekerja()]); }).catch(function (x) { gagal.push(x.message); }).then(function () {
            jalan = false; b.innerHTML = '<span class="ms">done</span>Selesai'; b.disabled = true;
            perbarui((henti ? 'Dihentikan. ' : 'Selesai. ') + selesai + ' gambar dibuat' + (gagal.length ? ', ' + gagal.length + ' gagal.' : '.'));
            if (gagal.length) $('#mg-galat', mm.isi).innerHTML = '<div class="info-kotak merah" style="flex-direction:column;align-items:flex-start"><b>Gagal (' + gagal.length + ')</b><ul style="margin:4px 0 0;padding-left:18px;font-size:13px">' + gagal.slice(0, 8).map(function (g) { return '<li>' + e(g) + '</li>'; }).join('') + '</ul><small>Coba lagi nanti, atau unggah gambarnya manual lewat tombol Ubah.</small></div>';
            if (selesai) toast(selesai + ' gambar sertifikat dibuat.');
          });
          return false;
        } }] });
    };
    var jadikanPrivat = function (rows) {
      A.konfirmasi('Jadikan semua PDF privat?', rows.length + ' PDF sertifikat masih bisa dibuka siapa pun yang punya link-nya (diatur situs Fajarfk lama). Setelah dijadikan privat, hanya akun Anda yang bisa membukanya — termasuk tautan PDF di situs lama tidak bisa dibuka pengunjung lagi. Gambar di situs baru tidak terpengaruh.', 'Jadikan privat', true).then(function (ya) {
        if (!ya) return;
        var ids = rows.map(function (r) { return r.id; }), total = { privat: 0, gagal: 0, galat: [] };
        toast('Memproses ' + ids.length + ' PDF…', 'info');
        var langkah = function () {
          if (!ids.length) return Promise.resolve();
          return api('sertifikat.privat', { ids: ids.splice(0, 25) }, { timeout: 120000 }).then(function (x) {
            if (!x.ok) throw new Error(x.message);
            total.privat += x.data.privat; total.gagal += x.data.gagal; total.galat = total.galat.concat(x.data.galat);
            return langkah();
          });
        };
        langkah().then(function () {
          toast(total.privat + ' PDF dijadikan privat' + (total.gagal ? ', ' + total.gagal + ' gagal: ' + total.galat.slice(0, 2).join('; ') : '.'), total.gagal ? 'galat' : '');
        }).catch(function (x) { toast(x.message, 'galat'); }).then(function () { daftar('Sertifikat', true).then(gambar); });
      });
    };
    /* =====================================================================
     * v2.4.5: VERIFIKASI DENGAN AI (massal)
     *   AI membaca PDF tiap sertifikat → kolom data kosong diisi; bila AI YAKIN (keyakinan "tinggi") kolom yang
     *   tersisa memang tidak tertulis → "Diperiksa AI"; isian yang ada tidak ditimpa, perbedaannya dicatat.
     *   1 kuota AI per sertifikat. Berurutan (satu per satu) supaya tidak kena batas per menit penyedia.
     * ===================================================================== */
    var KOLOM_VERIF = [['nomor_sertifikat', 'nomor', 'nomor'], ['tanggal_mulai', 'mulai', 'tanggal mulai'], ['tanggal_berakhir', 'akhir', 'tanggal berakhir'],
      ['durasi_jp', 'jp', 'JP'], ['tanggal_terbit', 'terbit', 'tanggal terbit'], ['penerbit', 'penerbit', 'penerbit'], ['tahun', 'tahun', 'tahun']];
    var KOLOM_PUBLIK_VERIF = { nama: 1, penerbit: 1, tahun: 1 };
    var verifAi = function () {
      var semua = (A.S.cache.konten.Sertifikat || []).filter(function (r) { return r.pdf_id; });
      var belumL = semua.filter(perluPeriksa);
      var jalan = false, henti = false, alasanHenti = '', laporan = [], hit = { diisi: 0, ai: 0, beda: 0, cocok: 0, gagal: 0 }, kuota = null;
      var teksV = function (v) { return String(v === undefined || v === null ? '' : v).trim(); };
      var rataV = function (k, v) { v = teksV(v); return k === 'durasi_jp' ? String(+v || '') : k === 'nomor_sertifikat' ? v.replace(/[\s.]/g, '').toUpperCase() : v.toLowerCase().replace(/[^a-z0-9-]/g, ''); };
      var m = A.modal({ judul: 'Verifikasi dengan AI', lebar: true, isi:
        '<p style="color:var(--abu-2);margin-top:0">AI membaca PDF tiap sertifikat, lalu:</p>' +
        '<ul style="margin:0 0 12px;padding-left:18px;color:var(--abu-2);font-size:14px;line-height:1.6">' +
        '<li>kolom <b>nomor, tanggal, JP, tanggal terbit</b> (dan penerbit/tahun) yang <b>masih kosong diisi</b>;</li>' +
        '<li>tanggal pelaksanaan tidak tertulis → tanggal mulai & berakhir = <b>tanggal terbit</b>;</li>' +
        '<li>bila AI <b>yakin</b> kolom yang tersisa memang tidak tertulis → ditandai <b>Diperiksa AI</b>;</li>' +
        '<li>isian yang sudah ada <b>tidak ditimpa</b> — perbedaannya dicatat di laporan.</li></ul>' +
        '<div id="va-cakupan" style="display:flex;flex-direction:column;gap:4px;margin-bottom:10px">' +
        '<label style="display:flex;gap:8px;align-items:center"><input type="radio" name="va-cakupan" value="periksa"' + (belumL.length ? ' checked' : ' disabled') + '><span>Belum lengkap & belum diperiksa (<b>' + belumL.length + '</b>)</span></label>' +
        '<label style="display:flex;gap:8px;align-items:center"><input type="radio" name="va-cakupan" value="semua"' + (belumL.length ? '' : ' checked') + '><span>Semua sertifikat yang punya PDF (<b>' + semua.length + '</b>)</span></label></div>' +
        '<div class="info-kotak" id="va-kuota" style="margin-bottom:12px"><span class="ms">token</span><span>Memeriksa kuota AI…</span></div>' +
        '<div style="height:10px;border-radius:99px;background:var(--permukaan-tinggi);overflow:hidden"><i id="va-bilah" style="display:block;height:100%;width:0;background:var(--utama);transition:width .3s"></i></div>' +
        '<p id="va-status" style="font-size:14px;color:var(--abu-2)">Siap. Biarkan tab ini terbuka selama proses (±5–20 detik per sertifikat).</p>' +
        '<ol id="va-log" style="max-height:280px;overflow:auto;font-size:13px;line-height:1.5;margin:0;padding-left:20px"></ol><div id="va-unduh"></div>',
        tombol: [{ teks: 'Tutup', aksi: function () { henti = true; gambar(); } }, { teks: '<span class="ms">play_arrow</span>Mulai', kelas: 'btn-utama', aksi: function (mm, b) {
          if (jalan) { henti = true; b.disabled = true; $('#va-status', mm.isi).textContent = 'Menghentikan setelah sertifikat ini selesai…'; return false; }
          var pilih = $('[name=va-cakupan]:checked', mm.isi), antre = (pilih && pilih.value === 'semua' ? semua : belumL).slice();
          if (!antre.length) { toast('Tidak ada sertifikat untuk diverifikasi.', 'info'); return false; }
          if (kuota && kuota.sisa < 1) { toast('Kuota AI hari ini sudah habis. Naikkan batasnya di Pengaturan AI.', 'galat'); return false; }
          jalan = true; b.innerHTML = '<span class="ms">stop</span>Hentikan';
          $$('[name=va-cakupan]', mm.isi).forEach(function (r) { r.disabled = true; });
          var total = antre.length, ke = 0, status = $('#va-status', mm.isi), bilah = $('#va-bilah', mm.isi);
          var perbarui = function (teks) {
            bilah.style.width = Math.round(ke / total * 100) + '%';
            status.textContent = teks || (ke + ' / ' + total + ' diproses · ' + hit.diisi + ' diisi · ' + hit.ai + ' Diperiksa AI · ' + hit.beda + ' berbeda · ' + hit.cocok + ' sudah cocok' + (hit.gagal ? ' · ' + hit.gagal + ' gagal' : '') + (kuota ? ' · kuota ' + kuota.pakai + '/' + kuota.batas : ''));
          };
          var langkah = function () {
            if (henti || !antre.length) return Promise.resolve();
            var r = antre.shift();
            status.textContent = (ke + 1) + ' / ' + total + ' — membaca "' + r.nama.substring(0, 60) + '"…';
            return verifSatu(r).then(function (h) { catat(r, h); }, function (z) {
              if (/^(KUOTA|AI_MATI|AI_KUNCI)$/.test(z.code || '')) { henti = true; alasanHenti = z.code === 'KUOTA' ? 'kuota AI hari ini habis' : 'Asisten AI belum siap'; catat(r, { gagal: z.message, berhenti: true }); }
              else catat(r, { gagal: z.message });
            }).then(function () { ke++; perbarui(); return new Promise(function (ok) { setTimeout(ok, 300); }); }).then(langkah);
          };
          perbarui();
          langkah().then(function () {
            jalan = false; b.innerHTML = '<span class="ms">done</span>Selesai'; b.disabled = true;
            perbarui((alasanHenti ? 'Dihentikan di ' + ke + ' / ' + total + ' — ' + alasanHenti + '. ' : henti && ke < total ? 'Dihentikan di ' + ke + ' / ' + total + '. ' : 'Selesai. ') + hit.diisi + ' sertifikat diisi, ' + hit.ai + ' ditandai Diperiksa AI, ' + hit.beda + ' berbeda (tidak diubah), ' + hit.cocok + ' sudah cocok' + (hit.gagal ? ', ' + hit.gagal + ' gagal' : '') + '.');
            unduhLaporan(mm);
            gambar();
          });
          return false;
        } }] });
      // kuota AI hari ini
      var tulisKuota = function () {
        var el = $('#va-kuota', m.isi); if (!el || !kuota) return;
        var pilih = $('[name=va-cakupan]:checked', m.isi), perlu = pilih && pilih.value === 'semua' ? semua.length : belumL.length;
        var kurangK = kuota.sisa < perlu;
        el.className = 'info-kotak' + (!kuota.aktif || kurangK ? ' kuning' : '');
        el.innerHTML = '<span class="ms">token</span><span>' + (!kuota.aktif ? '<b>Asisten AI mati.</b> Nyalakan dulu di Pengaturan AI. ' :
          'Kuota AI hari ini: terpakai <b>' + kuota.pakai + '</b> dari <b>' + kuota.batas + '</b> (sisa ' + kuota.sisa + '). Dibutuhkan <b>±' + perlu + '</b> — 1 per sertifikat. ' +
          (kurangK ? '<b>Tidak cukup:</b> proses berhenti saat kuota habis. Naikkan batasnya dulu (maks. 500). ' : '')) +
          '<button class="btn btn-teks btn-kecil" type="button" id="va-atur" style="padding:0 4px;min-height:0;height:auto">Buka pengaturan AI</button></span>';
        $('#va-atur', m.isi).onclick = function () { if (jalan) return toast('Hentikan verifikasi dulu.', 'info'); m.tutup(); location.hash = '#/kinerja/ai'; };
      };
      api('ai.status', {}).then(function (x) {
        if (!x.ok) { var el = $('#va-kuota', m.isi); if (el) el.innerHTML = '<span class="ms">token</span><span>Kuota AI tidak bisa diperiksa: ' + e(x.message) + '</span>'; return; }
        kuota = { aktif: !!x.data.aktif, pakai: +x.data.pakai || 0, batas: +x.data.batas || 0 }; kuota.sisa = Math.max(0, kuota.batas - kuota.pakai);
        tulisKuota();
      });
      $$('[name=va-cakupan]', m.isi).forEach(function (r) { r.onchange = tulisKuota; });

      /** satu sertifikat: PDF → teks (atau gambar halaman 1) → AI → gabung → simpan perubahan */
      var verifSatu = function (r) {
        return api('sertifikat.pdf', { id: r.id }, { timeout: 120000 }).then(function (x) {
          if (!x.ok) throw new Error('PDF tidak bisa diambil: ' + x.message);
          if (x.data.mime !== 'application/pdf') return gambarDariB64(x.data.b64, x.data.mime, x.data.nama).then(function (g) { return { isi: { gambar: g.b64 }, lokal: null }; });
          return teksDariPdf(x.data.b64).then(function (teks) {
            var lokal = window.SertBaca.urai(teks);
            if (lokal.cukup) return { isi: { teks: window.SertBaca.rapikan(teks).substring(0, 9000) }, lokal: lokal };
            return gambarDariPdf(x.data.b64, 'baca').then(function (g) { return { isi: { gambar: g.b64 }, lokal: lokal }; });
          });
        }).then(function (s2) {
          var kirim = s2.isi.teks ? { teks: s2.isi.teks } : { gambar: { mime: 'image/jpeg', b64: s2.isi.gambar } };
          return api('sertifikat.baca', kirim, { timeout: 90000 }).then(function (rb) {
            if (!rb.ok) { var z = new Error(rb.message); z.code = rb.code; throw z; }
            if (rb.data.batas) { kuota = { aktif: true, pakai: +rb.data.pakai || 0, batas: +rb.data.batas }; kuota.sisa = Math.max(0, kuota.batas - kuota.pakai); }
            return { d: rb.data, lokal: s2.lokal };
          });
        }).then(function (o) {
          var h = aturTerbit(gabungAi(o.d, o.lokal), teksV(r.tanggal_terbit));
          if (!h.tahun) h.tahun = String(h.akhir || h.mulai || h.terbit || '').substring(0, 4);
          var patch = {}, diisi = [], beda = [];
          KOLOM_VERIF.forEach(function (k) {
            var lama = teksV(r[k[0]]), baruV = teksV(h[k[1]]);
            if (!baruV) return;
            if (!lama) { patch[k[0]] = k[0] === 'durasi_jp' ? +baruV : baruV; diisi.push(k[2] + (h._dariTerbit && (k[1] === 'mulai' || k[1] === 'akhir') ? ' (= tanggal terbit)' : '')); }
            else if (rataV(k[0], lama) !== rataV(k[0], baruV)) beda.push(k[2] + ': tersimpan "' + lama + '" · AI "' + baruV + '"');
          });
          if (h.nama && rataV('nama', r.nama) !== rataV('nama', h.nama)) beda.push('nama: AI "' + h.nama + '"');
          // tanggal hanya diisi berpasangan (validasi: berakhir butuh mulai)
          if ((patch.tanggal_mulai || patch.tanggal_berakhir) && !(teksV(r.tanggal_mulai) || patch.tanggal_mulai)) { delete patch.tanggal_berakhir; }
          if (patch.tanggal_mulai && !teksV(r.tanggal_berakhir) && !patch.tanggal_berakhir) patch.tanggal_berakhir = patch.tanggal_mulai;
          var jadi = Object.assign({}, r, patch), sisa = kurangSert(jadi).filter(function (k) { return k !== 'gambar'; });
          var tandai = false, ket = [];
          if (sisa.length && !r.diperiksa) {
            if (!jadi.url_gambar) ket.push('belum bergambar — buat gambar dulu, lalu verifikasi lagi');
            else if (o.d.yakin === 'tinggi') tandai = true;
            else ket.push('AI kurang yakin (' + (o.d.yakin || '?') + ') bahwa ' + sisa.join(', ') + ' tidak tertulis — periksa sendiri');
          }
          if (o.d.catatan) ket.push('AI: ' + o.d.catatan);
          var hasil = { diisi: diisi, beda: beda, tandai: tandai, sisa: sisa, ket: ket, model: o.d.model || o.d.penyedia || '' };
          if (!Object.keys(patch).length && !tandai) return hasil;
          var data = Object.assign({ id: r.id, nama: r.nama, penerbit: teksV(r.penerbit), tahun: teksV(r.tahun), jenis: r.jenis || 'Sertifikat', tampil: r.tampil === 'Ya' }, patch);
          if (tandai) { data.diperiksa = hariIni(); data.diperiksa_oleh = 'AI'; }
          return api('konten.simpan', { tabel: 'Sertifikat', data: data }).then(function (x) {
            if (!x.ok) throw new Error('Gagal menyimpan: ' + (x.data && x.data.galat ? Object.keys(x.data.galat).map(function (k) { return x.data.galat[k]; }).join('; ') : x.message));
            Object.assign(r, patch); if (tandai) { r.diperiksa = data.diperiksa; r.diperiksa_oleh = 'AI'; }
            return hasil;
          });
        });
      };
      var catat = function (r, h) {
        var li = document.createElement('li'), bagian = [];
        if (h.gagal) { hit.gagal++; bagian.push('<span style="color:var(--merah)">✗ ' + e(h.gagal) + '</span>'); }
        else {
          if (h.diisi.length) { hit.diisi++; bagian.push('<span style="color:var(--hijau)">+ diisi: ' + e(h.diisi.join(', ')) + '</span>'); }
          if (h.tandai) { hit.ai++; bagian.push('<span style="color:#003EA8">✓ Diperiksa AI: ' + e(h.sisa.join(', ')) + ' tidak tertulis</span>'); }
          if (h.beda.length) { hit.beda++; bagian.push('<span style="color:#8A6300">⚠ berbeda (tidak diubah) — ' + e(h.beda.join(' · ')) + '</span>'); }
          if (!h.diisi.length && !h.tandai && !h.beda.length) { hit.cocok++; bagian.push('<span style="color:var(--abu-2)">= cocok' + (h.sisa.length ? ', masih kosong: ' + e(h.sisa.join(', ')) : '') + '</span>'); }
          if (h.ket.length) bagian.push('<span style="color:var(--abu-2)">' + e(h.ket.join(' · ')) + '</span>');
        }
        li.innerHTML = '<b>' + e(r.nama) + '</b> — ' + bagian.join(' · ');
        var log = $('#va-log', m.isi); if (log) { log.appendChild(li); log.scrollTop = log.scrollHeight; }
        laporan.push([r.id, r.nama, h.gagal ? 'gagal' : (h.tandai ? 'diperiksa AI' : h.diisi.length ? 'diisi' : h.beda.length ? 'berbeda' : 'cocok'),
          h.gagal ? '' : h.diisi.join('; '), h.gagal ? '' : h.beda.join('; '), h.gagal || (h.ket || []).join('; '), h.model || '']);
      };
      var unduhLaporan = function (mm) {
        if (!laporan.length) return;
        var sel = function (v) { v = String(v === undefined || v === null ? '' : v); return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
        var csv = '﻿' + [['id', 'nama', 'hasil', 'diisi', 'berbeda (tidak diubah)', 'catatan', 'model AI']].concat(laporan).map(function (b) { return b.map(sel).join(';'); }).join('\r\n');
        var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        var el = $('#va-unduh', mm.isi); if (el) el.innerHTML = '<a class="btn btn-garis btn-kecil" id="va-csv" href="' + url + '" download="verifikasi-sertifikat-' + hariIni() + '.csv" style="margin-top:10px"><span class="ms">download</span>Unduh laporan (CSV)</a>';
      };
    };
    /** v2.4.2: simpan data yang belum lengkap → 'batal' | 'simpan' | 'periksa' */
    var tanyaLengkap = function (kurang) {
      return new Promise(function (ok) {
        var jawab = 'batal';
        var mm = A.modal({ judul: 'Data sertifikat belum lengkap',
          isi: '<p style="color:var(--abu-2);margin:0 0 10px">Masih kosong: <b id="tl-kurang"></b>.</p>' +
            '<p style="color:var(--abu-2);margin:0">Bila kolom itu <b>memang tidak tercantum</b> di sertifikat, pilih <b>Tandai sudah diperiksa</b>. Bila belum sempat dilengkapi, simpan dulu — sertifikat ditandai <b>Belum lengkap</b> di daftar.</p>',
          tombol: [{ teks: 'Lengkapi dulu' }, { teks: 'Simpan, tandai belum lengkap', aksi: function () { jawab = 'simpan'; } },
            { teks: '<span class="ms">task_alt</span>Tandai sudah diperiksa & simpan', kelas: 'btn-utama', aksi: function () { jawab = 'periksa'; } }] });
        $('#tl-kurang', mm.isi).textContent = kurang.join(', ');
        var asli = mm.tutup, sekali = false, lepas = escSatuLapis();
        mm.tutup = function () { if (sekali) return; sekali = true; lepas(); asli(); ok(jawab); };
        $$('[data-tutup]', mm.el).forEach(function (b) { b.onclick = mm.tutup; });
      });
    };
    var KOLOM_ISI = [['nomor_sertifikat', 'nomor', 'nomor'], ['tanggal_mulai', 'mulai', 'tanggal mulai'], ['tanggal_berakhir', 'akhir', 'tanggal berakhir'], ['durasi_jp', 'jp', 'JP'],
      ['tanggal_terbit', 'terbit', 'tanggal terbit']];                // v2.4.5
    // v2.4.2: kolom publik (situs & CV) — tidak pernah ditimpa; perbedaan jadi usulan
    var KOLOM_PUBLIK = [['nama', 'nama', 'nama'], ['penerbit', 'penerbit', 'penerbit'], ['tahun', 'tahun', 'tahun']];
    var form = function (x) {
      var baru = !x.id, pdf = null, gbr = null, hapusGbr = false, jenis = {}, sibukIsi = false;
      JENIS_SERT.concat((A.S.cache.konten.Sertifikat || []).map(function (r) { return r.jenis; })).forEach(function (j) { if (j) jenis[j] = 1; });
      gayaIsi();
      A.modal({ judul: (baru ? 'Tambah' : 'Ubah') + ' sertifikat', lebar: true, isi: '<form id="f-sert" novalidate><div class="grid-form">' +
        '<div class="bidang penuh"><span class="label">Berkas PDF sertifikat (privat)</span><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><label class="btn btn-utama btn-kecil"><span class="ms">picture_as_pdf</span>' + (x.pdf_id ? 'Ganti PDF' : 'Pilih PDF') + '<input type="file" accept="application/pdf" id="in-pdf" class="sr-only"></label>' +
        (x.pdf_id ? '<a class="btn btn-teks btn-kecil" href="https://drive.google.com/file/d/' + e(x.pdf_id) + '/view" target="_blank" rel="noopener"><span class="ms">open_in_new</span>Buka PDF saat ini</a>' : '') +
        '<small style="color:var(--abu)" id="ket-pdf">Maks. 8 MB. Tidak dibagikan — hanya Anda yang bisa membukanya.' + (x.pdf_id ? ' PDF lama dipindah ke sampah Drive bila diganti.' : '') + '</small></div><span class="galat"></span></div>' +
        blokGambar('gbr', x.url_gambar, 'Gambar untuk situs publik', 'Dibuat otomatis dari halaman 1 PDF. Bisa juga pilih gambar sendiri (JPG/PNG).', '1.414/1') +
        A.bidang({ k: 'nama', label: 'Nama sertifikat / pelatihan', nilai: x.nama, wajib: true, maks: 200, penuh: true }) +
        A.bidang({ k: 'penerbit', label: 'Penerbit / penyelenggara', nilai: x.penerbit, maks: 150 }) +
        A.bidang({ k: 'tahun', label: 'Tahun', nilai: x.tahun, maks: 4, placeholder: '2019', atribut: ' inputmode="numeric"' }) +
        A.bidang({ k: 'jenis', label: 'Jenis', nilai: x.jenis || 'Sertifikat', maks: 40, atribut: ' list="dl-jenis"' }) + '<datalist id="dl-jenis">' + Object.keys(jenis).map(function (j) { return '<option value="' + e(j) + '">'; }).join('') + '</datalist>' +
        A.bidang({ k: 'tampil', label: 'Tampilkan di situs', tipe: 'saklar', nilai: x.tampil === undefined ? true : x.tampil, bantu: 'Hanya sertifikat yang punya gambar yang muncul di situs.' }) +
        // v2.4.0: data pelatihan (khusus admin — tidak tampil di situs dan CV)
        '<div class="penuh sert-isi"><div class="sert-isi-kepala"><div><b>Data pelatihan</b><small>Hanya terlihat di dashboard ini, tidak tampil di situs maupun CV.</small></div>' +
        '<span style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-teks btn-kecil" type="button" id="b-atur-ai" title="Kinerja Harian → Asisten AI: saklar, batas harian, penyedia & model"><span class="ms">tune</span>Pengaturan AI</button>' +
        '<button class="btn btn-garis btn-kecil" type="button" id="b-isi"' + (x.pdf_id ? '' : ' disabled') + '><span class="ms">auto_fix_high</span>Isi otomatis dari PDF</button></span></div>' +
        '<p class="sert-isi-status" id="isi-status" aria-live="polite">' + (x.pdf_id ? 'Tekan <b>Isi otomatis dari PDF</b> agar AI membaca nama, penerbit, tahun, nomor, tanggal, dan JP dari PDF. Nama, penerbit, dan tahun yang sudah terisi tidak ditimpa.' : 'Pilih PDF dulu; nama, penerbit, tahun, nomor, tanggal, dan JP dibaca AI secara otomatis.') + '</p></div>' +
        A.bidang({ k: 'nomor_sertifikat', label: 'Nomor sertifikat', nilai: x.nomor_sertifikat, maks: 120, penuh: true, placeholder: 'mis. 3083/PAIMG-01/PUSBANGSDM/VIII/2026' }) +
        A.bidang({ k: 'tanggal_mulai', label: 'Tanggal mulai', tipe: 'date', nilai: x.tanggal_mulai, bantu: 'Tanggal pelaksanaan (acara).' }) +
        A.bidang({ k: 'tanggal_berakhir', label: 'Tanggal berakhir', tipe: 'date', nilai: x.tanggal_berakhir, bantu: 'Kegiatan sehari: isi tanggal yang sama. Tanggal pelaksanaan tidak tertulis: dikosongkan saja, otomatis diisi tanggal terbit saat disimpan.' }) +
        A.bidang({ k: 'durasi_jp', label: 'Durasi (JP)', nilai: x.durasi_jp, maks: 4, placeholder: 'mis. 3', atribut: ' inputmode="numeric" pattern="[0-9]*"', bantu: 'Angka jam pelajaran saja.' }) +
        // v2.4.5: tanggal terbit (tanggal tanda tangan, mis. "Jakarta, 17 November 2026")
        A.bidang({ k: 'tanggal_terbit', label: 'Tanggal terbit', tipe: 'date', nilai: x.tanggal_terbit, bantu: 'Tanggal penandatanganan sertifikat.' }) +
        // v2.4.2: verifikasi
        A.bidang({ k: 'diperiksa', label: 'Sudah diperiksa', tipe: 'saklar', nilai: !!x.diperiksa, penuh: true,
          bantu: 'Nyalakan bila kolom yang masih kosong memang tidak tercantum di sertifikat (mis. sertifikat tanpa JP). Sertifikat yang lengkap tidak perlu ini.' +
            (x.diperiksa ? ' Ditandai ' + (x.diperiksa_oleh === 'AI' ? 'oleh AI ' : '') + API.tglHari(x.diperiksa) + '.' : '') }) +
        '</div></form>',
        tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">save</span>' + (baru ? 'Tambahkan' : 'Simpan'), kelas: 'btn-utama', aksi: function (mm) {
          if (sibukIsi) { toast('Tunggu sebentar, PDF masih dibaca.', 'info'); return false; }
          var fm = $('#f-sert', mm.isi), data = A.ambil(fm);
          if (x.id) data.id = x.id;
          if (data.tanggal_mulai && !data.tanggal_berakhir) { data.tanggal_berakhir = data.tanggal_mulai; $('[name=tanggal_berakhir]', fm).value = data.tanggal_mulai; }
          // v2.4.5: tanggal pelaksanaan kosong + tanggal terbit ada → tanggal mulai & berakhir = tanggal terbit
          if (!data.tanggal_mulai && !data.tanggal_berakhir && data.tanggal_terbit) {
            data.tanggal_mulai = data.tanggal_berakhir = data.tanggal_terbit;
            $('[name=tanggal_mulai]', fm).value = $('[name=tanggal_berakhir]', fm).value = data.tanggal_terbit;
          }
          data.durasi_jp = String(data.durasi_jp || '').replace(/\s*jp\s*$/i, '').trim();
          // data lama (cache sebelum v2.4.0 / setup belum diulang) belum punya kolom ini → kolom kosong tidak dikirim,
          // supaya isian yang sudah ada di sheet tidak terhapus
          if (!baru) KOLOM_ISI.forEach(function (k) { if (x[k[0]] === undefined && !data[k[0]]) delete data[k[0]]; });
          // v2.4.2: verifikasi — tanggal saat saklar dinyalakan (tanggal lama dipertahankan)
          data.diperiksa = data.diperiksa ? (x.diperiksa || hariIni()) : '';
          data.diperiksa_oleh = data.diperiksa ? (x.diperiksa ? (x.diperiksa_oleh || 'Admin') : 'Admin') : '';   // v2.4.5
          if (!baru && x.diperiksa === undefined && !data.diperiksa) delete data.diperiksa;
          if (!baru && x.diperiksa_oleh === undefined && !data.diperiksa_oleh) delete data.diperiksa_oleh;
          var kirimSekarang = function () {
            var kirim = { tabel: 'Sertifikat', data: data };
            if (pdf) kirim.pdf = pdf;
            if (gbr) kirim.berkas = gbr; else if (hapusGbr) kirim.hapusGambar = true;
            return kirimForm(fm, 'Sertifikat', kirim, gambar);
          };
          var kurang = kurangSert({ nomor_sertifikat: data.nomor_sertifikat, tanggal_mulai: data.tanggal_mulai, tanggal_berakhir: data.tanggal_berakhir, durasi_jp: data.durasi_jp,
            penerbit: data.penerbit, tahun: data.tahun, url_gambar: gbr || (x.url_gambar && !hapusGbr) ? 'ada' : '' });
          if (!kurang.length || data.diperiksa) return kirimSekarang();
          return tanyaLengkap(kurang).then(function (j) {
            if (j === 'periksa') { data.diperiksa = hariIni(); data.diperiksa_oleh = 'Admin'; $('[name=diperiksa]', fm).checked = true; return kirimSekarang(); }
            if (j === 'simpan') return kirimSekarang();
            return false;                                          // "Lengkapi dulu": form tetap terbuka
          });
        } }],
        saatBuka: function (m) {
          var fm = $('#f-sert', m.isi), st = $('#isi-status', m.isi), bIsi = $('#b-isi', m.isi);
          var status = function (html, jenis) { st.className = 'sert-isi-status' + (jenis ? ' ' + jenis : ''); st.innerHTML = html; };
          var kosongSemua = function () { return KOLOM_ISI.every(function (k) { return !String($('[name=' + k[0] + ']', fm).value || '').trim(); }); };
          var namaBerkas = '', usulan = {};                  // v2.4.2: nama dari nama berkas boleh diganti AI; usulan untuk kolom publik
          // tanda "dari berkas" hilang begitu kolomnya diubah tangan
          KOLOM_ISI.concat(KOLOM_PUBLIK).forEach(function (k) { $('[name=' + k[0] + ']', fm).addEventListener('input', function () { var b = this.closest('.bidang'); b.classList.remove('dari-berkas'); var t = $('.tanda-isi', b); if (t) t.remove(); }); });
          var tandai = function (inp, asal) {
            var b = inp.closest('.bidang'), t = $('.tanda-isi', b);
            b.classList.add('dari-berkas');
            if (!t) { t = document.createElement('span'); t.className = 'tanda-isi'; b.querySelector('label').appendChild(t); }
            t.textContent = 'dari ' + asal + ' · periksa';
          };
          var rataTeks = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
          var terapkan = function (h, sumber, timpa) {
            var diisi = [], kosong = [], usul = [];
            usulan = {};
            // v2.4.4: tanggal kegiatan tidak tertulis → tanggal mulai & berakhir = tanggal terbit (keputusan Fajar, 9 Des 2026)
            h = aturTerbit(h, String($('[name=tanggal_terbit]', fm).value || '').trim());
            // v2.4.2: nama, penerbit, tahun — diisi bila kosong; bila sudah ada dan berbeda → usulan (tidak pernah ditimpa)
            KOLOM_PUBLIK.forEach(function (k) {
              var inp = $('[name=' + k[0] + ']', fm), v = h[k[1]] === undefined || h[k[1]] === null ? '' : String(h[k[1]]).trim();
              if (k[0] === 'tahun' && !v) v = String(h.akhir || h.mulai || h.terbit || '').substring(0, 4);
              if (!v) return;
              var kini = String(inp.value || '').trim(), asal = (h._sumber && h._sumber[k[1]]) || sumber.replace(/\s*\(.*\)\s*$/, '');
              if (k[0] === 'nama' && namaBerkas && kini === namaBerkas) kini = '';
              if (!kini) { inp.value = v; diisi.push(k[2]); tandai(inp, asal); if (k[0] === 'nama') namaBerkas = ''; return; }
              if (rataTeks(kini) !== rataTeks(v)) { usulan[k[0]] = { v: v, asal: asal }; usul.push(k); }
            });
            KOLOM_ISI.forEach(function (k) {
              var inp = $('[name=' + k[0] + ']', fm), v = h[k[1]] === undefined || h[k[1]] === null ? '' : String(h[k[1]]);
              if (!v) { kosong.push(k[2]); return; }
              if (!timpa && String(inp.value || '').trim()) return;          // isian tangan tidak ditimpa
              inp.value = v; diisi.push(k[2]);
              // tanda di label dibuat pendek (nama model hanya di status) supaya tidak meluap di layar HP
              tandai(inp, (h._sumber && h._sumber[k[1]]) || sumber.replace(/\s*\(.*\)\s*$/, ''));
            });
            var cat = (h.catatan || []).slice();
            if (h._dariTerbit) cat = cat.filter(function (c) { return !/tanggal terbit/i.test(c); }).concat(['Tanggal kegiatan tidak tertulis — tanggal mulai & berakhir diisi tanggal terbit (' + API.tglHari(h._terbitDipakai) + ')']);
            var teks = diisi.length ? '<b>Terisi dari ' + e(sumber) + ':</b> ' + e(diisi.join(', ')) + '. Periksa sebelum menyimpan.' : '<b>Tidak ada yang bisa diisi dari ' + e(sumber) + '.</b> Isi manual bila perlu.';
            if (kosong.length && diisi.length) teks += ' Tidak tertulis / tidak terbaca: ' + e(kosong.join(', ')) + '.';
            if (cat.length) teks += '<br><span class="ms" style="font-size:15px;vertical-align:-3px">info</span> ' + cat.map(e).join(' · ');
            if (diisi.some(function (d) { return d === 'nama' || d === 'penerbit' || d === 'tahun'; })) teks += '<br>Nama, penerbit, dan tahun tampil di situs & CV — pastikan sudah tepat.';
            if (usul.length) teks += '<br><b>Usulan berbeda dari isian sekarang</b> (isian Anda tidak diubah):' + usul.map(function (k) {
              return '<br>• ' + e(k[2]) + ': "' + e(usulan[k[0]].v) + '" <button class="btn btn-teks btn-kecil" type="button" data-pakai="' + k[0] + '" style="padding:0 4px;min-height:0;height:auto">Pakai</button>';
            }).join('');
            return { teks: teks, diisi: diisi.length };
          };
          var gabung = gabungAi;                                 // v2.4.5: fungsi tingkat modul
          var tautan = function (id, teks) { return ' <button class="btn btn-teks btn-kecil" type="button" id="' + id + '" style="padding:0 4px;min-height:0;height:auto;white-space:normal;text-align:left;max-width:100%">' + teks + '</button>'; };
          /** isi = { teks } atau { gambar: b64 JPEG }; lokal = hasil SertBaca.urai (boleh null) */
          var bacaAi = function (isi, lokal, timpa, ulang) {
            // v2.4.3: hitungan detik supaya terlihat AI masih bekerja (penyedia yang sedang penuh bisa lambat)
            var t0 = Date.now(), detik = function () { return Math.round((Date.now() - t0) / 1000); };
            status('<span class="ms putar">progress_activity</span> ' + (isi.teks ? 'Membaca isi PDF dengan AI…' : 'Membaca gambar sertifikat dengan AI…') + ' <span id="isi-detik">0</span> dtk', 'info');
            var jam = setInterval(function () { var d = $('#isi-detik', m.isi); if (d) d.textContent = detik(); else clearInterval(jam); }, 1000);
            var kirim = isi.teks ? { teks: isi.teks } : { gambar: { mime: 'image/jpeg', b64: isi.gambar } };
            return api('sertifikat.baca', kirim, { timeout: 90000 }).then(function (r) {
              clearInterval(jam);
              if (!r.ok) {
                var sisa = terapkan(lokal || {}, 'teks PDF', timpa), pesan = r.message;
                // Apps Script 2.4.0 belum mengenal { teks } → menolak dengan pesan soal gambar; beri tahu penyebab sebenarnya
                if (isi.teks && /harus JPG atau PNG/.test(pesan || '')) pesan = 'Apps Script belum diperbarui ke versi terbaru (2.4.2), jadi AI belum bisa membaca teks PDF.';
                status('<b>AI tidak dipakai</b> (' + detik() + ' dtk): ' + e(pesan) + (sisa.diisi ? '<br>' + sisa.teks : ' Isi kolomnya manual.') + (ulang ? tautan('b-isi-ulang', 'Coba AI lagi') : '') +
                  (/^(AI_MATI|AI_KUNCI|AI_GAMBAR|KUOTA|AI)$/.test(r.code || '') ? tautan('b-ke-ai', 'Buka pengaturan AI') : ''), 'kuning');
                var bK = $('#b-ke-ai', m.isi); if (bK) bK.onclick = bukaAturAi;
                var bU = $('#b-isi-ulang', m.isi); if (bU) bU.onclick = ulang;
                return;
              }
              var d = r.data, hs = terapkan(gabung(d, lokal), 'AI ' + (d.sumber === 'gambar' ? 'gambar' : 'teks') + ' (' + (d.model || d.penyedia || 'AI') + ', ' + detik() + ' dtk)', timpa);
              status(hs.teks + (isi.teks && ulang ? tautan('b-isi-gbr', 'Kurang tepat? Baca ulang dari gambar') : ''), hs.diisi ? 'hijau' : 'kuning');
              var bG = $('#b-isi-gbr', m.isi); if (bG) bG.onclick = function () { ulang('gambar'); };
            }, function (z) { clearInterval(jam); throw z; });
          };
          /** sumber: { b64 PDF } atau { gambar: b64 JPEG }; timpa=true bila ditekan dari tombol; cara='gambar' memaksa AI membaca gambar halaman 1 */
          var isiOtomatis = function (sumber, timpa, cara) {
            if (sibukIsi) return Promise.resolve();
            sibukIsi = true; A.sibuk(bIsi, true);
            status('<span class="ms putar">progress_activity</span> Membaca PDF…', 'info');
            var ulang = function (c) { isiOtomatis(sumber, true, c === 'gambar' ? 'gambar' : cara); };
            var jalan = sumber.gambar ? bacaAi({ gambar: sumber.gambar }, null, timpa, ulang) : teksDariPdf(sumber.b64).then(function (teks) {
              var h = window.SertBaca.urai(teks);                       // cadangan bila AI mati/gagal, dan pengisi kolom yang tidak ditemukan AI
              if (h.cukup && cara !== 'gambar') return bacaAi({ teks: window.SertBaca.rapikan(teks).substring(0, 9000) }, h, timpa, ulang);
              return gambarDariPdf(sumber.b64, 'baca').then(function (g) { return bacaAi({ gambar: g.b64 }, h, timpa, ulang); });   // PDF pindaian
            });
            return jalan.catch(function (z) { status('<b>Gagal membaca PDF:</b> ' + e(z.message) + ' Isi kolomnya manual.', 'kuning'); })
              .then(function () { sibukIsi = false; A.sibuk(bIsi, false); });
          };
          bIsi.onclick = function () {
            if (pdf) return isiOtomatis({ b64: pdf.b64 }, true);
            if (!x.pdf_id) return;
            sibukIsi = true; A.sibuk(bIsi, true); status('<span class="ms putar">progress_activity</span> Mengambil PDF dari Drive…', 'info');
            api('sertifikat.pdf', { id: x.id }, { timeout: 120000 }).then(function (r) {
              sibukIsi = false; A.sibuk(bIsi, false);
              if (!r.ok) return status('<b>PDF tidak bisa diambil:</b> ' + e(r.message), 'kuning');
              if (r.data.mime === 'application/pdf') return isiOtomatis({ b64: r.data.b64 }, true);
              return gambarDariB64(r.data.b64, r.data.mime, r.data.nama).then(function (g) { return isiOtomatis({ gambar: g.b64 }, true); });
            }).catch(function (z) { sibukIsi = false; A.sibuk(bIsi, false); status('<b>Gagal:</b> ' + e(z.message), 'kuning'); });
          };
          // v2.4.2: tombol "Pakai" pada usulan nama/penerbit/tahun
          st.addEventListener('click', function (ev) {
            var b = ev.target.closest('[data-pakai]'); if (!b) return;
            var k = b.getAttribute('data-pakai'), u = usulan[k], inp = $('[name=' + k + ']', fm); if (!u || !inp) return;
            inp.value = u.v; tandai(inp, u.asal); if (k === 'nama') namaBerkas = '';
            b.outerHTML = '<span style="color:var(--hijau,#1a7f37);font-weight:600">✓ dipakai</span>';
          });
          // v2.4.2: pengaturan AI ada di Kinerja Harian → Asisten AI (form ditutup; isian belum disimpan hilang → konfirmasi dulu)
          var bukaAturAi = function () {
            var kotor = !!pdf || !!gbr || [].some.call(fm.elements, function (el) {
              if (!el.name) return false;
              return el.type === 'checkbox' ? el.checked !== el.defaultChecked : String(el.value || '') !== String(el.defaultValue || '');
            });
            var pergi = function () { m.tutup(); location.hash = '#/kinerja/ai'; };
            if (!kotor) return pergi();
            var lepas = escSatuLapis();
            A.konfirmasi('Buka pengaturan AI?', 'Form sertifikat ini akan ditutup dan isian yang belum disimpan hilang. Simpan dulu bila perlu.', 'Buka pengaturan AI').then(function (ya) { lepas(); if (ya) pergi(); });
          };
          $('#b-atur-ai', m.isi).onclick = bukaAturAi;
          pasangBlokGambar(m.isi, 'gbr', 1600, function (b) { gbr = b; hapusGbr = !b; });
          $('#in-pdf', m.isi).onchange = function () {
            var fl = this.files[0], ket = $('#ket-pdf', m.isi); if (!fl) return;
            if (fl.size > 8 * 1024 * 1024) { toast('PDF ' + (fl.size / 1048576).toFixed(1) + ' MB melebihi batas 8 MB.', 'galat'); this.value = ''; return; }
            ket.textContent = 'Membaca ' + fl.name + '…';
            bacaB64(fl).then(function (b64) {
              pdf = { nama: fl.name, mime: 'application/pdf', b64: b64 };
              bIsi.disabled = false;
              ket.textContent = fl.name + ' · ' + Math.round(fl.size / 1024) + ' KB · membuat gambar…';
              var nm = $('[name=nama]', m.isi); if (!nm.value || (namaBerkas && nm.value === namaBerkas)) nm.value = namaBerkas = fl.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
              var buatGbr = gambarDariPdf(b64, fl.name).then(function (g) {
                if (gbr && !gbr._dariPdf) { ket.textContent = fl.name + ' siap diunggah (gambar pilihan Anda dipertahankan).'; return; }
                gbr = { nama: g.nama, mime: g.mime, b64: g.b64, _dariPdf: true }; hapusGbr = false;
                $('#pv-gbr', m.isi).innerHTML = '<img src="data:image/jpeg;base64,' + g.b64 + '" alt="">'; $('#hapus-gbr', m.isi).hidden = false;
                $('#ket-gbr', m.isi).textContent = 'Dibuat dari halaman 1 PDF · ' + Math.round(g.ukuran / 1024) + ' KB';
                ket.textContent = fl.name + ' · ' + Math.round(fl.size / 1024) + ' KB (diunggah saat disimpan)';
              }, function (z) { ket.textContent = fl.name + ' siap diunggah, tetapi gambar gagal dibuat: ' + z.message + ' Pilih gambar manual.'; });
              // isi otomatis hanya mengisi kolom yang masih kosong; isian yang sudah ada tidak ditimpa
              return buatGbr.then(function () { if (kosongSemua()) return isiOtomatis({ b64: b64 }, false); status('PDF baru siap. Tekan <b>Isi otomatis dari PDF</b> untuk menimpa nomor, tanggal, dan JP dengan isi PDF ini. Nama, penerbit, dan tahun yang sudah terisi tidak ditimpa; bila berbeda, AI memberi usulan.'); });
            }).catch(function (z) { pdf = null; toast(z.message, 'galat'); });
            this.value = '';
          };
        } });
    };
    daftar('Sertifikat').then(function () { gambar(); if (param && param[0] === 'baru') form({}); }).catch(function (x) { galatModul(el, x); });
  } };

  /* =====================================================================
   * MODUL: AGENDA KEGIATAN
   * ===================================================================== */
  function katAgenda(k) { return KAT_AGENDA.filter(function (x) { return x[0] === k; })[0] || KAT_AGENDA[3]; }
  function jamAgenda(a) { return a.jam_mulai ? a.jam_mulai + (a.jam_selesai ? '–' + a.jam_selesai : '') : 'Sepanjang hari'; }
  A.MODUL.agenda = { judul: 'Agenda Kegiatan', ikon: 'event', render: function (el, param) {
    var f = { cari: '', kat: '', waktu: 'aktif' }, n = PER_HAL;
    var gambar = function () {
      var semua = A.S.cache.konten.Agenda || [], hari = API.hariIniYmd();
      var pekan = API.jabarkanAgenda(semua, hari, API.geserTgl(hari, 6));      // termasuk yang disembunyikan (ditampilkan pudar)
      var akhir = function (a) { return a.ulang_hari ? (a.ulang_sampai || a.tanggal) : a.tanggal; };
      var rows = semua.filter(function (a) {
        if (!cocokCari(a, f.cari) || (f.kat && a.kategori !== f.kat)) return false;
        if (f.waktu === 'aktif') return akhir(a) >= hari;
        if (f.waktu === 'lewat') return akhir(a) < hari;
        return true;
      });
      if (f.waktu === 'aktif') rows = rows.slice().sort(function (a, b) {   // mendatang: yang paling dekat di atas
        var x = String(a.tanggal) + String(a.jam_mulai || '99'), y = String(b.tanggal) + String(b.jam_mulai || '99'); return x < y ? -1 : x > y ? 1 : 0; });
      var p = potong(rows, n), hitung = {};
      semua.forEach(function (a) { hitung[a.kategori] = (hitung[a.kategori] || 0) + 1; });
      var grup = {}; pekan.forEach(function (k) { (grup[k.tgl] = grup[k.tgl] || []).push(k); });
      el.innerHTML = kepala('Agenda Kegiatan', 'Jadwal kuliah, seminar, dan rapat. Agenda mingguan (mis. kuliah tiap Senin) cukup dibuat sekali. Tempat hanya tampil di situs bila Anda mengizinkannya.', '<button class="btn btn-utama" type="button" id="b-tambah"><span class="ms">add</span>Tambah agenda</button>') +
        '<div class="grid-2 lebar-kiri" style="margin-bottom:20px"><section class="panel"><div class="panel-kepala"><div><h2><span class="ms">date_range</span>7 Hari ke Depan</h2><p>' + e(API.tglHari(hari, true)) + ' – ' + e(API.tglHari(API.geserTgl(hari, 6))) + '</p></div><span class="lencana biru">' + pekan.length + ' kegiatan</span></div>' +
        (pekan.length ? Object.keys(grup).map(function (t) {
          return '<div style="margin-bottom:12px"><b style="font-size:13px;color:var(--navy)">' + (t === hari ? 'Hari ini · ' : t === API.geserTgl(hari, 1) ? 'Besok · ' : '') + e(API.tglHari(t, true)) + '</b>' + grup[t].map(function (k) {
            var c = katAgenda(k.kategori);
            return '<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--garis);font-size:14px' + (k.tampil !== 'Ya' ? ';opacity:.55' : '') + '"><span class="lencana ' + c[2] + '" style="min-width:66px;justify-content:center">' + e(k.kategori) + '</span><span style="width:96px;color:var(--abu);font-size:13px">' + e(jamAgenda(k)) + '</span><span style="flex:1;min-width:0">' + e(k.judul) + (k.tempat ? ' <small style="color:var(--abu)">· ' + e(k.tempat) + '</small>' : '') + '</span></div>';
          }).join('') + '</div>';
        }).join('') : A.kosong('event_available', 'Tidak ada kegiatan dalam 7 hari ke depan.')) + '</section>' +
        '<aside style="display:grid;grid-template-columns:1fr 1fr;gap:16px;align-content:start">' + KAT_AGENDA.map(function (c) { return kpi(c[0], c[1], A.angka(hitung[c[0]] || 0), 'agenda terdaftar'); }).join('') + '</aside></div>' +
        '<section class="panel"><div class="tab" role="tablist">' + [['aktif', 'Mendatang & berjalan', 'upcoming'], ['lewat', 'Sudah lewat', 'history'], ['semua', 'Semua', 'list']].map(function (t) { return '<button type="button" role="tab" data-waktu="' + t[0] + '" aria-selected="' + (f.waktu === t[0]) + '"><span class="ms" style="font-size:18px">' + t[2] + '</span>' + t[1] + '</button>'; }).join('') + '</div>' +
        '<div class="alat"><span class="cari"><span class="ms">search</span><input class="input" id="cari" placeholder="Cari kegiatan atau tempat…" value="' + e(f.cari) + '" aria-label="Cari agenda"></span><select class="input" id="f-kat" aria-label="Filter kategori"><option value="">Semua kategori</option>' + KAT_AGENDA.map(function (c) { return '<option' + (f.kat === c[0] ? ' selected' : '') + '>' + c[0] + '</option>'; }).join('') + '</select></div>' +
        (rows.length ? '<div class="daftar-item" id="daftar">' + p.rows.map(function (a) { return item(a, hari); }).join('') + '</div>' + p.lebih : A.kosong('event', semua.length ? 'Tidak ada agenda pada tampilan ini.' : 'Belum ada agenda.')) + '</section>';
      $('#b-tambah').onclick = function () { form({}); };
      if ($('#b-lebih')) $('#b-lebih').onclick = function () { n += PER_HAL; gambar(); };
      $$('[data-waktu]', el).forEach(function (b) { b.onclick = function () { f.waktu = b.getAttribute('data-waktu'); n = PER_HAL; gambar(); }; });
      var tm; $('#cari').oninput = function () { var v = this.value; clearTimeout(tm); tm = setTimeout(function () { f.cari = v; gambar(); var c = $('#cari'); c.focus(); c.setSelectionRange(v.length, v.length); }, 300); };
      $('#f-kat').onchange = function () { f.kat = this.value; gambar(); };
      pasangAksiDaftar(el, 'Agenda', { tunggal: 'agenda', ubah: form, gambarUlang: gambar, setelahTampil: gambar,
        salin: function (a) { var c = {}; Object.keys(a).forEach(function (k) { if (k !== 'id') c[k] = a[k]; }); c.tanggal = ''; form(c, true); } });
    };
    var item = function (a, hari) {
      var c = katAgenda(a.kategori), akhir = a.ulang_hari ? (a.ulang_sampai || a.tanggal) : a.tanggal, lewat = akhir < hari;
      var ulang = a.ulang_hari ? '<span class="lencana biru" title="' + API.hitungPertemuan(a) + ' pertemuan">Tiap ' + e(a.ulang_hari) + ' s.d. ' + e(API.tgl(a.ulang_sampai)) + '</span>' : '';
      return '<div class="item' + (a.tampil !== 'Ya' ? ' tersembunyi' : '') + '" data-id="' + e(a.id) + '"' + (lewat ? ' style="opacity:.7"' : '') + '><span class="gambar" style="width:44px;height:44px"><span class="ms">' + c[1] + '</span></span>' +
        '<span class="badan"><b>' + e(a.judul) + '</b><small>' + e(API.tglHari(a.tanggal) + ' · ' + jamAgenda(a) + (a.tempat ? ' · ' + a.tempat : '')) + (a.tempat && a.tampil_tempat !== 'Ya' ? ' <span class="ms" style="font-size:14px;vertical-align:-2px" title="Tempat tidak tampil di situs">visibility_off</span>' : '') + '</small></span>' +
        '<span class="ujung"><span class="lencana ' + c[2] + '">' + e(a.kategori) + '</span>' + ulang + (lewat ? '<span class="lencana abu">Selesai</span>' : '') + saklarItem(a) +
        tombolMini('data-salin', 'content_copy', 'Duplikat') + tombolMini('data-ubah', 'edit', 'Ubah') + tombolMini('data-hapus', 'delete', 'Hapus', true) + '</span></div>';
    };
    var form = function (x, salinan) {
      var baru = !x.id, ulang = !!x.ulang_hari, opsiKat = KAT_AGENDA.map(function (c) { return c[0]; });
      if (x.kategori && opsiKat.indexOf(x.kategori) < 0) opsiKat.push(x.kategori);
      A.modal({ judul: salinan ? 'Duplikat agenda' : (baru ? 'Tambah' : 'Ubah') + ' agenda', lebar: true, isi: '<form id="f-agd" novalidate><div class="grid-form">' +
        A.bidang({ k: 'kategori', label: 'Kategori', tipe: 'select', nilai: x.kategori || 'Rapat', opsi: opsiKat, wajib: true }) +
        A.bidang({ k: 'tanggal', label: ulang ? 'Tanggal pertemuan pertama' : 'Tanggal', tipe: 'date', nilai: x.tanggal || '', wajib: true }) +
        A.bidang({ k: 'judul', label: 'Nama kegiatan', nilai: x.judul, wajib: true, maks: 200, penuh: true, placeholder: 'mis. Manajemen Keuangan (MK84A) / Rapat Koordinasi Angkutan Lebaran' }) +
        A.bidang({ k: 'jam_mulai', label: 'Jam mulai', tipe: 'time', nilai: x.jam_mulai }) + A.bidang({ k: 'jam_selesai', label: 'Jam selesai', tipe: 'time', nilai: x.jam_selesai, bantu: 'Kosongkan keduanya untuk kegiatan sepanjang hari.' }) +
        A.bidang({ k: 'tempat', label: 'Tempat', nilai: x.tempat, maks: 150, penuh: true, placeholder: 'mis. Ruang Rapat Bappeda / Zoom' }) +
        A.bidang({ k: 'tampil_tempat', label: 'Tampilkan tempat di situs publik', tipe: 'saklar', nilai: x.tampil_tempat === 'Ya', penuh: true, bantu: 'Mati (disarankan untuk rapat): pengunjung hanya melihat nama kegiatan dan jamnya.' }) +
        A.bidang({ k: 'keterangan', label: 'Keterangan (tampil di situs)', tipe: 'textarea', nilai: x.keterangan, maks: 500, penuh: true, baris: 3 }) +
        A.bidang({ k: 'ulang', label: 'Ulangi setiap minggu', tipe: 'saklar', nilai: ulang, penuh: true, bantu: 'Untuk kuliah atau rapat rutin: cukup dibuat sekali.' }) +
        '<div class="penuh grid-form" id="blok-ulang" style="padding:0"' + (ulang ? '' : ' hidden') + '>' +
        A.bidang({ k: 'ulang_sampai', label: 'Berulang sampai tanggal', tipe: 'date', nilai: x.ulang_sampai }) +
        A.bidang({ k: 'kecuali', label: 'Kecuali tanggal (libur)', nilai: x.kecuali, placeholder: '2026-12-28, 2027-01-04', bantu: 'Pisahkan dengan koma, format yyyy-mm-dd.' }) +
        '<p class="penuh" id="ket-ulang" style="font-size:13px;color:var(--utama-hover);font-weight:600"></p></div>' +
        A.bidang({ k: 'tampil', label: 'Tampilkan di situs', tipe: 'saklar', nilai: x.tampil === undefined ? true : x.tampil, penuh: true }) + '</div></form>',
        tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">save</span>' + (baru ? 'Tambahkan' : 'Simpan'), kelas: 'btn-utama', aksi: function (mm) {
          var fm = $('#f-agd', mm.isi), data = A.ambil(fm);
          if (x.id) data.id = x.id;
          return kirimForm(fm, 'Agenda', { tabel: 'Agenda', data: data }, gambar);
        } }],
        saatBuka: function (m) {
          var fm = $('#f-agd', m.isi), ket = function () {
            var v = A.ambil(fm), p = $('#ket-ulang', m.isi);
            $('#blok-ulang', m.isi).hidden = !v.ulang;
            if (!v.ulang || !v.tanggal) { p.textContent = ''; return; }
            var h = API.HARI[new Date(v.tanggal + 'T12:00:00').getDay()];
            if (!v.ulang_sampai) { p.textContent = 'Setiap ' + h + '. Isi tanggal akhir pengulangan.'; return; }
            var n2 = API.jabarkanAgenda([{ tanggal: v.tanggal, ulang_hari: h, ulang_sampai: v.ulang_sampai, kecuali: v.kecuali }], v.tanggal, v.ulang_sampai).length;
            p.textContent = 'Setiap ' + h + ', ' + n2 + ' pertemuan (' + API.tgl(v.tanggal) + ' – ' + API.tgl(v.ulang_sampai) + ').';
          };
          fm.addEventListener('input', ket); fm.addEventListener('change', ket); ket();
        } });
    };
    daftar('Agenda').then(function () { gambar(); if (param && param[0] === 'baru') form({}); }).catch(function (x) { galatModul(el, x); });
  } };

  /* =====================================================================
   * KOLASE FOTO KINERJA (v1.5)
   * 1–5 foto digabung DI BROWSER menjadi SATU gambar JPEG horizontal 4:3 (1600×1200 —
   * sama dengan bingkai foto kinerja di situs, jadi tidak terpotong lagi di sana).
   * Foto asli tidak diunggah. Tata letak dipilih otomatis menurut jumlah & orientasi foto;
   * admin bisa ganti tata letak, menukar urutan, membuang foto, dan menggeser bagian foto
   * yang tampil langsung di pratinjau. Cahaya & warna dirapikan ringan (bisa dimatikan).
   * ===================================================================== */
  var KOL = { W: 1600, H: 1200, G: 12, MAKS: 5, SISI: 1600, BATAS: 2 * 1024 * 1024 };
  function kanvas(w, h) { var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function bagiKolom(x, y, w, h, k) { var r = [], lw = (w - KOL.G * (k - 1)) / k; for (var i = 0; i < k; i++) r.push([x + i * (lw + KOL.G), y, lw, h]); return r; }
  function bagiBaris(x, y, w, h, k) { var r = [], lh = (h - KOL.G * (k - 1)) / k; for (var i = 0; i < k; i++) r.push([x, y + i * (lh + KOL.G), w, lh]); return r; }
  /** pilihan tata letak per jumlah foto; sel pertama = sel terbesar */
  function tataLetak(n) {
    var W = KOL.W, H = KOL.H, g = KOL.G / 2, L;
    if (n === 1) L = [{ nama: 'Penuh', sel: [[0, 0, W, H]] }, { nama: 'Utuh dengan latar lembut', utuh: true, sel: [[0, 0, W, H]] }];
    else if (n === 2) L = [{ nama: 'Berdampingan', sel: bagiKolom(0, 0, W, H, 2) }, { nama: 'Atas dan bawah', sel: bagiBaris(0, 0, W, H, 2) },
      { nama: 'Besar dan kecil', sel: [[0, 0, W * .62 - g, H], [W * .62 + g, 0, W * .38 - g, H]] }];
    else if (n === 3) L = [{ nama: 'Satu besar di kiri', sel: [[0, 0, W * .6 - g, H]].concat(bagiBaris(W * .6 + g, 0, W * .4 - g, H, 2)) },
      { nama: 'Satu besar di atas', sel: [[0, 0, W, H * .6 - g]].concat(bagiKolom(0, H * .6 + g, W, H * .4 - g, 2)) },
      { nama: 'Tiga kolom', sel: bagiKolom(0, 0, W, H, 3) }];
    else if (n === 4) L = [{ nama: 'Kotak 2 × 2', sel: bagiKolom(0, 0, W, H / 2 - g, 2).concat(bagiKolom(0, H / 2 + g, W, H / 2 - g, 2)) },
      { nama: 'Satu besar di kiri', sel: [[0, 0, W * .62 - g, H]].concat(bagiBaris(W * .62 + g, 0, W * .38 - g, H, 3)) },
      { nama: 'Satu besar di atas', sel: [[0, 0, W, H * .62 - g]].concat(bagiKolom(0, H * .62 + g, W, H * .38 - g, 3)) }];
    else L = [{ nama: 'Satu besar dan empat kecil', sel: [[0, 0, W / 2 - g, H]].concat(bagiKolom(W / 2 + g, 0, W / 2 - g, H / 2 - g, 2), bagiKolom(W / 2 + g, H / 2 + g, W / 2 - g, H / 2 - g, 2)) },
      { nama: 'Dua di atas, tiga di bawah', sel: bagiKolom(0, 0, W, H * .55 - g, 2).concat(bagiKolom(0, H * .55 + g, W, H * .45 - g, 3)) },
      { nama: 'Tiga di atas, dua di bawah', sel: bagiKolom(0, 0, W, H * .45 - g, 3).concat(bagiKolom(0, H * .45 + g, W, H * .55 - g, 2)) }];
    L.forEach(function (l) { l.sel = l.sel.map(function (s) { var x = Math.round(s[0]), y = Math.round(s[1]); return [x, y, Math.round(s[0] + s[2]) - x, Math.round(s[1] + s[3]) - y]; }); });
    return L;
  }
  /** nilai 0–1 seberapa utuh foto (rasio a) di sel (rasio c). Memotong sisi pendek (atas-bawah foto melebar,
   *  kiri-kanan foto tegak) dihitung lebih ringan: orang & objek utama biasanya ada di pita tengah foto. */
  function cocok(a, c) {
    var hilang = 1 - Math.min(a, c) / Math.max(a, c);
    if ((a >= 1 && c > a) || (a < 1 && c < a)) hilang *= .8;
    return 1 - hilang;
  }
  /** urutan foto terbaik untuk satu tata letak (n ≤ 5 → maks. 120 kemungkinan), dinilai dari
   *  seberapa sedikit foto terpotong (rasio foto vs rasio sel, ditimbang luas sel). Seri → urutan pilihan admin. */
  function aturTerbaik(l, foto) {
    var n = foto.length, idx = foto.map(function (_, i) { return i; }), terbaik = idx.slice(), nilai = -1;
    if (l.utuh) return { urut: terbaik, nilai: 1 };
    var luas = l.sel.map(function (s) { return s[2] * s[3]; }), total = luas.reduce(function (a, b) { return a + b; }, 0);
    (function per(k) {
      if (k === n) {
        var v = 0; for (var i = 0; i < n; i++) v += luas[i] * cocok(foto[idx[i]].a, l.sel[i][2] / l.sel[i][3]);
        v /= total; if (v > nilai + 1e-9) { nilai = v; terbaik = idx.slice(); } return;
      }
      for (var j = k; j < n; j++) { var t = idx[k]; idx[k] = idx[j]; idx[j] = t; per(k + 1); t = idx[k]; idx[k] = idx[j]; idx[j] = t; }
    })(0);
    return { urut: terbaik, nilai: nilai };
  }
  /** tata letak + urutan otomatis. 1 foto: rasio dekat 4:3 → penuh; tegak, persegi, atau sangat lebar (16:9)
   *  → utuh dengan latar lembut, jadi tidak ada bagian yang terpotong */
  function pilihOtomatis(foto) {
    if (foto.length === 1) return { i: foto[0].a >= 1.2 && foto[0].a <= 1.6 ? 0 : 1, urut: [0] };
    var hasil = tataLetak(foto.length).map(function (l, i) { var t = aturTerbaik(l, foto); t.i = i; t.skor = t.nilai - i * .015; return t; });
    hasil.sort(function (a, b) { return b.skor - a.skor; });
    return hasil[0];
  }
  /** perapian ringan: rentang cahaya diregangkan (dibatasi), foto gelap/terlalu terang dikoreksi gamma,
   *  warna +8%, lalu dipertajam tipis. Semuanya dicampur dengan aslinya agar tetap alami. */
  function perbaikiFoto(src) {
    var w = src.width, h = src.height, c = kanvas(w, h), cx = c.getContext('2d'), im;
    cx.drawImage(src, 0, 0);
    try { im = cx.getImageData(0, 0, w, h); } catch (x) { return c; }
    var d = im.data, hist = new Uint32Array(256), tot = 0, i, v;
    for (i = 0; i < d.length; i += 16) { hist[(d[i] * 54 + d[i + 1] * 183 + d[i + 2] * 19) >> 8]++; tot++; }
    var pct = function (p) { var s = 0, k = p * tot; for (var q = 0; q < 256; q++) { s += hist[q]; if (s >= k) return q; } return 255; };
    var lo = pct(.005), hi = pct(.995), penuh = 255 / Math.max(hi - lo, 1), fak = Math.min(penuh, 1.45), tengah = (lo + hi) / 2;
    // regangan dibatasi: foto gelap → titik hitam tetap hitam; foto terang → titik putih tetap putih (tidak pucat)
    var lev = function (q) {
      var o = fak === penuh || lo < 30 ? (q - lo) * fak : hi > 225 ? 255 - (hi - q) * fak : 127.5 + (q - tengah) * fak;
      return Math.max(0, Math.min(255, o));
    }, rata = 0;
    for (v = 0; v < 256; v++) rata += hist[v] * lev(v);
    rata = rata / Math.max(tot, 1) / 255;
    var gm = 1;
    if (rata < .45 && rata > .02) gm = Math.max(.66, Math.min(1, Math.log(.5) / Math.log(rata)));
    else if (rata > .62 && rata < .98) gm = Math.min(1.2, Math.max(1, Math.log(.56) / Math.log(rata)));
    var lut = new Uint8ClampedArray(256);
    for (v = 0; v < 256; v++) lut[v] = v + (255 * Math.pow(lev(v) / 255, gm) - v) * .7;
    for (i = 0; i < d.length; i += 4) {
      var r = lut[d[i]], g = lut[d[i + 1]], b = lut[d[i + 2]], L = .299 * r + .587 * g + .114 * b;
      d[i] = L + (r - L) * 1.08; d[i + 1] = L + (g - L) * 1.08; d[i + 2] = L + (b - L) * 1.08;
    }
    var s = new Uint8ClampedArray(d), bw = w * 4, a = .22, y, x, k;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * bw + x * 4;
      for (k = 0; k < 3; k++) { var j = i + k; d[j] = s[j] * (1 + 4 * a) - a * (s[j - 4] + s[j + 4] + s[j - bw] + s[j + bw]); }
    }
    cx.putImageData(im, 0, 0);
    return c;
  }
  /** berkas → { asli: kanvas (sisi terpanjang ≤ 1600 px), a: rasio, fx/fy: titik fokus 0–1 } */
  function muatFotoKolase(file) {
    return new Promise(function (ok, gagal) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return gagal(new Error(file.name + ': format tidak didukung. Gunakan JPG, PNG, atau WEBP.'));
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, KOL.SISI / Math.max(w, h)), c = kanvas(w * s, h * s), cx = c.getContext('2d');
        cx.imageSmoothingQuality = 'high'; cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var m = kanvas(96, 72), mk = Math.max(96 / c.width, 72 / c.height), mc = m.getContext('2d');
        mc.imageSmoothingQuality = 'high'; mc.drawImage(c, (96 - c.width * mk) / 2, (72 - c.height * mk) / 2, c.width * mk, c.height * mk);
        ok({ nama: file.name, asli: c, a: c.width / c.height, fx: .5, fy: c.height > c.width ? .4 : .5, mini: m.toDataURL('image/jpeg', .7) });
      };
      img.onerror = function () { URL.revokeObjectURL(url); gagal(new Error(file.name + ': gambar rusak atau tidak bisa dibaca.')); };
      img.src = url;
    });
  }
  function jalurBulat(cx, x, y, w, h, r) {
    cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath();
  }
  /** gambar kolase ke kanvas 1600×1200 */
  function gambarKolase(cv, st) {
    var cx = cv.getContext('2d'), W = KOL.W, H = KOL.H, l = tataLetak(st.foto.length)[st.tata];
    cx.imageSmoothingQuality = 'high';
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H);
    if (!l) return;
    if (l.utuh) {
      var src = st.pakai(st.foto[0]), sw = src.width, sh = src.height, tahap = [[40, 30], [160, 120], [640, 480]], lalu = src;
      tahap.forEach(function (t) {                                  // latar: foto yang sama diperkecil lalu diperbesar → lembut
        var c = kanvas(t[0], t[1]), k = Math.max(t[0] / lalu.width, t[1] / lalu.height), tc = c.getContext('2d');
        tc.imageSmoothingQuality = 'high'; tc.drawImage(lalu, (t[0] - lalu.width * k) / 2, (t[1] - lalu.height * k) / 2, lalu.width * k, lalu.height * k); lalu = c;
      });
      cx.drawImage(lalu, -40, -30, W + 80, H + 60);
      cx.fillStyle = 'rgba(11, 31, 58, .32)'; cx.fillRect(0, 0, W, H);
      var m = Math.min((W - 96) / sw, (H - 96) / sh), dw = sw * m, dh = sh * m, dx = (W - dw) / 2, dy = (H - dh) / 2;
      cx.save(); cx.shadowColor = 'rgba(0, 0, 0, .38)'; cx.shadowBlur = 44; cx.shadowOffsetY = 12;
      jalurBulat(cx, dx, dy, dw, dh, 16); cx.fillStyle = '#fff'; cx.fill(); cx.restore();
      cx.save(); jalurBulat(cx, dx, dy, dw, dh, 16); cx.clip(); cx.drawImage(src, dx, dy, dw, dh); cx.restore();
      return;
    }
    l.sel.forEach(function (s, i) {
      var f = st.foto[i], src = st.pakai(f), sw = src.width, sh = src.height, k = Math.max(s[2] / sw, s[3] / sh), vw = s[2] / k, vh = s[3] / k;
      cx.drawImage(src, (sw - vw) * f.fx, (sh - vh) * f.fy, vw, vh, s[0], s[1], s[2], s[3]);
    });
  }
  function kanvasKeBerkas(cv, q) {
    return new Promise(function (ok, gagal) {
      cv.toBlob(function (b) {
        if (!b) return gagal(new Error('Gagal membuat gambar gabungan.'));
        var fr = new FileReader();
        fr.onload = function () { var b64 = String(fr.result).split(',')[1] || ''; ok({ nama: 'kolase.jpg', mime: 'image/jpeg', b64: b64, ukuran: Math.round(b64.length * .75) }); };
        fr.onerror = function () { gagal(new Error('Gagal membaca gambar gabungan.')); };
        fr.readAsDataURL(b);
      }, 'image/jpeg', q);
    });
  }
  function blokKolase(url) {
    return '<div class="bidang penuh"><span class="label">Foto dokumentasi (opsional)</span><div class="kolase">' +
      '<div class="kl-pv" id="kl-pv">' + (url ? '<img src="' + e(url) + '" alt="Foto dokumentasi tersimpan" referrerpolicy="no-referrer">' : '<span class="kl-kosong"><span class="ms">photo_library</span>Belum ada foto</span>') + '</div>' +
      '<div class="kl-alat"><label class="btn btn-garis btn-kecil" id="kl-pilih"><span class="ms">add_photo_alternate</span><span id="kl-pilih-teks">' + (url ? 'Ganti foto (1–5)' : 'Pilih foto (1–5)') + '</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple id="kl-in" class="sr-only"></label>' +
      '<button class="btn btn-garis btn-kecil" type="button" id="kl-tata" hidden><span class="ms">dashboard</span><span id="kl-tata-teks">Ganti tata letak</span></button>' +
      '<label class="kl-cek" id="kl-cek" hidden><input type="checkbox" id="kl-cahaya" checked>Rapikan cahaya &amp; warna</label>' +
      '<button class="btn btn-teks btn-kecil" type="button" id="kl-hapus"' + (url ? '' : ' hidden') + '><span class="ms">delete</span><span id="kl-hapus-teks">Hapus foto</span></button></div>' +
      '<div class="kl-urut" id="kl-urut" hidden></div>' +
      '<small class="kl-ket" id="kl-ket">' + (url ? 'Foto tersimpan. Pilih foto baru untuk menggantinya (yang lama otomatis dibuang).' : 'Pilih 1–5 foto. Dua foto atau lebih digabung otomatis menjadi satu gambar horizontal.') + '</small>' +
      '</div><span class="galat"></span></div>';
  }
  /** pasang perilaku kolase; kembalikan { berkas() → Promise<berkas|null>, hapus() → bool } */
  function pasangKolase(akar, urlLama) {
    var st = { foto: [], tata: 0, cahaya: true, hapus: false, proses: Promise.resolve() };
    st.pakai = function (f) { return st.cahaya ? (f.baik || (f.baik = perbaikiFoto(f.asli))) : f.asli; };
    var pv = $('#kl-pv', akar), inp = $('#kl-in', akar), tTata = $('#kl-tata', akar), cek = $('#kl-cek', akar), cahaya = $('#kl-cahaya', akar),
        tHapus = $('#kl-hapus', akar), urut = $('#kl-urut', akar), ket = $('#kl-ket', akar), cv = null, seret = null, antre = 0;
    var gambar = function () { antre = 0; if (cv) gambarKolase(cv, st); };
    var jadwal = function () { if (!antre) antre = requestAnimationFrame(gambar); };
    var tampil = function () {
      var n = st.foto.length, L = n ? tataLetak(n) : [];
      if (n) {
        if (!cv) { pv.innerHTML = ''; cv = kanvas(KOL.W, KOL.H); cv.className = 'kl-kanvas'; cv.setAttribute('role', 'img'); pv.appendChild(cv); pasangSeret(); }
        cv.setAttribute('aria-label', 'Pratinjau gabungan ' + n + ' foto, tata letak ' + L[st.tata].nama);
        cv.classList.toggle('bisa-geser', !L[st.tata].utuh);
        gambar();
      } else {
        cv = null;
        pv.innerHTML = urlLama && !st.hapus ? '<img src="' + e(urlLama) + '" alt="Foto dokumentasi tersimpan" referrerpolicy="no-referrer">' : '<span class="kl-kosong"><span class="ms">' + (st.hapus ? 'hide_image' : 'photo_library') + '</span>' + (st.hapus ? 'Foto akan dihapus saat disimpan' : 'Belum ada foto') + '</span>';
      }
      tTata.hidden = n < 1; cek.hidden = n < 1;
      $('#kl-tata-teks', akar).textContent = 'Tata letak ' + (st.tata + 1) + '/' + (L.length || 1);
      $('#kl-pilih', akar).hidden = n >= KOL.MAKS;
      $('#kl-pilih-teks', akar).textContent = n ? 'Tambah foto' : urlLama && !st.hapus ? 'Ganti foto (1–5)' : 'Pilih foto (1–5)';
      tHapus.hidden = !n && (!urlLama || st.hapus);
      $('#kl-hapus-teks', akar).textContent = n ? 'Kosongkan' : 'Hapus foto';
      urut.hidden = !n;
      urut.innerHTML = st.foto.map(function (f, i) {
        return '<div class="kl-item" data-i="' + i + '"><img src="' + f.mini + '" alt=""><span class="kl-no">' + (i + 1) + '</span><span class="kl-tombol">' +
          '<button type="button" data-kiri aria-label="Pindah foto ' + (i + 1) + ' ke kiri"' + (i ? '' : ' disabled') + '><span class="ms">chevron_left</span></button>' +
          '<button type="button" data-kanan aria-label="Pindah foto ' + (i + 1) + ' ke kanan"' + (i < n - 1 ? '' : ' disabled') + '><span class="ms">chevron_right</span></button>' +
          '<button type="button" data-buang aria-label="Buang foto ' + (i + 1) + '"><span class="ms">close</span></button></span></div>';
      }).join('');
      ket.textContent = n ? n + ' foto · ' + L[st.tata].nama + (L[st.tata].utuh ? '' : ' · geser foto di pratinjau untuk mengatur bagian yang tampil') + '. Digabung jadi satu gambar saat disimpan' + (urlLama ? '; foto lama otomatis dibuang.' : '.')
        : urlLama && !st.hapus ? 'Foto tersimpan. Pilih foto baru untuk menggantinya (yang lama otomatis dibuang).'
        : st.hapus ? 'Foto lama akan dihapus saat disimpan. Pilih foto baru bila ingin menggantinya.'
        : 'Pilih 1–5 foto. Dua foto atau lebih digabung otomatis menjadi satu gambar horizontal.';
    };
    var aturUlang = function () { var p = pilihOtomatis(st.foto); st.tata = p.i; st.foto = p.urut.map(function (i) { return st.foto[i]; }); };
    var pasangSeret = function () {
      var titik = function (ev) { var r = cv.getBoundingClientRect(); return { x: (ev.clientX - r.left) * KOL.W / r.width, y: (ev.clientY - r.top) * KOL.H / r.height }; };
      cv.addEventListener('pointerdown', function (ev) {
        var l = tataLetak(st.foto.length)[st.tata]; if (!l || l.utuh) return;
        var p = titik(ev), i = l.sel.findIndex(function (s) { return p.x >= s[0] && p.x <= s[0] + s[2] && p.y >= s[1] && p.y <= s[1] + s[3]; });
        if (i < 0) return;
        seret = { i: i, x: p.x, y: p.y, s: l.sel[i] }; ev.preventDefault();
        try { cv.setPointerCapture(ev.pointerId); } catch (x) {}
        cv.classList.add('menyeret');
      });
      cv.addEventListener('pointermove', function (ev) {
        if (!seret) return;
        var p = titik(ev), f = st.foto[seret.i], src = st.pakai(f), s = seret.s, k = Math.max(s[2] / src.width, s[3] / src.height);
        var lx = src.width - s[2] / k, ly = src.height - s[3] / k;
        if (lx > 1) f.fx = Math.max(0, Math.min(1, f.fx - (p.x - seret.x) / k / lx));
        if (ly > 1) f.fy = Math.max(0, Math.min(1, f.fy - (p.y - seret.y) / k / ly));
        seret.x = p.x; seret.y = p.y; jadwal();
      });
      var lepas = function () { seret = null; if (cv) cv.classList.remove('menyeret'); };
      cv.addEventListener('pointerup', lepas); cv.addEventListener('pointercancel', lepas); cv.addEventListener('lostpointercapture', lepas);
    };
    inp.onchange = function () {
      var fl = [].slice.call(inp.files || []), sisa = KOL.MAKS - st.foto.length;
      inp.value = '';
      if (!fl.length) return;
      if (fl.length > sisa) { toast('Maksimal ' + KOL.MAKS + ' foto. ' + (fl.length - sisa) + ' foto tidak dipakai.', 'galat'); fl = fl.slice(0, sisa); }
      ket.textContent = 'Memproses ' + fl.length + ' foto…';
      st.proses = st.proses.then(function () {
        return fl.reduce(function (p, f) {                        // satu per satu: hemat memori HP
          return p.then(function () { return muatFotoKolase(f).then(function (x) { if (st.cahaya) st.pakai(x); st.foto.push(x); }, function (z) { toast(z.message, 'galat'); }); });
        }, Promise.resolve());
      }).then(function () { st.hapus = false; if (st.foto.length) aturUlang(); tampil(); });
    };
    tTata.onclick = function () {
      var L = tataLetak(st.foto.length); st.tata = (st.tata + 1) % L.length;
      var t = aturTerbaik(L[st.tata], st.foto); st.foto = t.urut.map(function (i) { return st.foto[i]; });
      tampil();
    };
    cahaya.onchange = function () { st.cahaya = cahaya.checked; ket.textContent = 'Memproses…'; setTimeout(tampil, 20); };
    tHapus.onclick = function () {
      if (st.foto.length) { st.foto = []; st.tata = 0; } else st.hapus = true;
      tampil();
    };
    urut.addEventListener('click', function (ev) {
      var b = ev.target.closest('button'), it = ev.target.closest('.kl-item'); if (!b || !it) return;
      var i = +it.dataset.i, f = st.foto;
      if (b.hasAttribute('data-kiri') && i > 0) { var t = f[i - 1]; f[i - 1] = f[i]; f[i] = t; }
      else if (b.hasAttribute('data-kanan') && i < f.length - 1) { var t2 = f[i + 1]; f[i + 1] = f[i]; f[i] = t2; }
      else if (b.hasAttribute('data-buang')) { f.splice(i, 1); if (f.length) aturUlang(); else st.tata = 0; }
      tampil();
    });
    return {
      hapus: function () { return st.hapus && !st.foto.length; },
      berkas: function () {
        return st.proses.then(function () {
          if (!st.foto.length) return null;
          var c = kanvas(KOL.W, KOL.H); gambarKolase(c, st);
          var coba = function (q) {
            return kanvasKeBerkas(c, q).then(function (b) {
              if (b.ukuran <= KOL.BATAS) { b.nama = 'kolase_' + st.foto.length + 'foto.jpg'; return b; }
              if (q > .6) return coba(Math.round((q - .08) * 100) / 100);
              throw new Error('Gambar gabungan ' + (b.ukuran / 1048576).toFixed(1) + ' MB melebihi batas 2 MB.');
            });
          };
          return coba(.86);
        });
      },
      _st: st
    };
  }
  A.kolase = { tataLetak: tataLetak, aturTerbaik: aturTerbaik, pilihOtomatis: pilihOtomatis };

  /* =====================================================================
   * KINERJA HARIAN — modulnya pindah ke admin-ekinerja.js (v1.13: e-Kinerja, SKP, rekap, asisten AI).
   * Bantuan bersama di berkas ini dibagikan lewat A.rekam agar tampilan & perilaku tetap seragam.
   * ===================================================================== */
  A.rekam = { daftar: daftar, simpanLokal: simpanLokal, galatModul: galatModul, kepala: kepala, kpi: kpi, saklarItem: saklarItem, tombolMini: tombolMini,
    cocokCari: cocokCari, bulanTahun: bulanTahun, pasangAksiDaftar: pasangAksiDaftar, potong: potong, kirimForm: kirimForm,
    blokKolase: blokKolase, pasangKolase: pasangKolase, PER_HAL: PER_HAL };

  /* =====================================================================
   * MODUL: WAWASAN & INSIGHT
   * ===================================================================== */
  function statusArtikel(r, hari) {
    var t = String(r.jadwal_terbit || '') || String(r.tanggal || '');
    if (r.tampil !== 'Ya') return ['Disembunyikan', 'abu'];
    if (t && t > hari) return ['Terjadwal ' + API.tgl(t), 'kuning'];
    return ['Terbit', 'hijau'];
  }
  A.MODUL.wawasan = { judul: 'Wawasan & Insight', ikon: 'auto_stories', render: function (el, param) {
    var f = { cari: '', status: '' }, n = PER_HAL;
    var gambar = function () {
      var semua = A.S.cache.konten.Wawasan || [], hari = API.hariIniYmd();
      var st = function (r) { return statusArtikel(r, hari)[0].split(' ')[0]; };
      var rows = semua.filter(function (r) { return cocokCari(r, f.cari) && (!f.status || st(r) === f.status); }).slice().sort(function (a, b) {
        var x = String(a.jadwal_terbit || a.tanggal || ''), y = String(b.jadwal_terbit || b.tanggal || ''); return x < y ? 1 : x > y ? -1 : 0; });
      var p = potong(rows, n), hit = { Terbit: 0, Terjadwal: 0, Disembunyikan: 0 };
      semua.forEach(function (r) { hit[st(r)]++; });
      el.innerHTML = kepala('Wawasan & Insight', 'Artikel dan tulisan singkat Anda. Isi lengkap hanya dimuat saat pengunjung membuka artikel, sehingga situs tetap ringan.', '<button class="btn btn-utama" type="button" id="b-tambah"><span class="ms">edit_note</span>Tulis artikel</button>') +
        '<div class="grid-kpi">' + kpi('Total artikel', 'auto_stories', A.angka(semua.length), 'semua status') + kpi('Terbit', 'public', A.angka(hit.Terbit), 'tampil di situs') +
        kpi('Terjadwal', 'schedule_send', A.angka(hit.Terjadwal), 'terbit otomatis pada tanggalnya') + kpi('Disembunyikan', 'visibility_off', A.angka(hit.Disembunyikan), 'draf / arsip') + '</div>' +
        '<section class="panel"><div class="alat"><span class="cari"><span class="ms">search</span><input class="input" id="cari" placeholder="Cari judul atau ringkasan…" value="' + e(f.cari) + '" aria-label="Cari artikel"></span>' +
        '<select class="input" id="f-st" aria-label="Filter status">' + [['', 'Semua status'], ['Terbit', 'Terbit'], ['Terjadwal', 'Terjadwal'], ['Disembunyikan', 'Disembunyikan']].map(function (o) { return '<option value="' + o[0] + '"' + (f.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        (rows.length ? '<div class="daftar-item" id="daftar">' + p.rows.map(function (r) { return item(r, hari); }).join('') + '</div>' + p.lebih : A.kosong('auto_stories', semua.length ? 'Tidak ada artikel yang cocok.' : 'Belum ada artikel.')) + '</section>';
      $('#b-tambah').onclick = function () { form({}); };
      if ($('#b-lebih')) $('#b-lebih').onclick = function () { n += PER_HAL; gambar(); };
      var tm; $('#cari').oninput = function () { var v = this.value; clearTimeout(tm); tm = setTimeout(function () { f.cari = v; n = PER_HAL; gambar(); var c = $('#cari'); c.focus(); c.setSelectionRange(v.length, v.length); }, 300); };
      $('#f-st').onchange = function () { f.status = this.value; n = PER_HAL; gambar(); };
      pasangAksiDaftar(el, 'Wawasan', { tunggal: 'artikel', gambarUlang: gambar, setelahTampil: gambar, ubah: function (r) {
        toast('Membuka artikel…', 'info');
        api('konten.detail', { tabel: 'Wawasan', id: r.id }).then(function (x) { if (!x.ok) return toast(x.message, 'galat'); form(x.data); });
      } });
    };
    var item = function (r, hari) {
      var s = statusArtikel(r, hari), terbit = s[1] === 'hijau';
      return '<div class="item' + (r.tampil !== 'Ya' ? ' tersembunyi' : '') + '" data-id="' + e(r.id) + '"><span class="gambar">' + (r.url_gambar ? '<img src="' + e(r.url_gambar) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="ms">auto_stories</span>') + '</span>' +
        '<span class="badan"><b>' + e(r.judul) + '</b><small>' + e(API.tgl(r.jadwal_terbit || r.tanggal) + ' · ±' + Math.max(1, Math.round((r.konten_kata || 0) / 200)) + ' menit baca' + (r.ringkasan ? ' · ' + r.ringkasan : '')) + '</small></span>' +
        '<span class="ujung"><span class="lencana ' + s[1] + '">' + e(s[0]) + '</span>' + saklarItem(r) +
        (terbit ? '<a class="btn btn-ikon mini" href="./#wawasan=' + encodeURIComponent(r.id) + '" target="_blank" rel="noopener" aria-label="Lihat di situs" title="Lihat di situs"><span class="ms">open_in_new</span></a>' : '') +
        tombolMini('data-ubah', 'edit', 'Ubah') + tombolMini('data-hapus', 'delete', 'Hapus', true) + '</span></div>';
    };
    var form = function (x) {
      var baru = !x.id, sampul = null, hapus = false;
      A.modal({ judul: baru ? 'Tulis artikel' : 'Ubah artikel', lebar: true, isi: '<form id="f-waw" novalidate><div class="grid-form">' +
        A.bidang({ k: 'judul', label: 'Judul', nilai: x.judul, wajib: true, maks: 200, penuh: true }) +
        A.bidang({ k: 'ringkasan', label: 'Ringkasan (tampil di kartu artikel)', tipe: 'textarea', nilai: x.ringkasan, maks: 600, penuh: true, baris: 3, bantu: '<span id="hit-rk">' + String(x.ringkasan || '').length + '</span>/600' }) +
        A.bidang({ k: 'konten', label: 'Isi artikel', tipe: 'textarea', nilai: x.konten, wajib: true, maks: 40000, penuh: true, baris: 16,
          bantu: '<span id="hit-isi">' + String(x.konten || '').length.toLocaleString('id-ID') + '</span>/40.000 karakter · Baris kosong = paragraf baru · <code>## Judul</code> = subjudul · <code>- teks</code> = butir daftar' }) +
        A.bidang({ k: 'tanggal', label: 'Tanggal tulisan', tipe: 'date', nilai: x.tanggal || API.hariIniYmd() }) +
        A.bidang({ k: 'jadwal_terbit', label: 'Jadwal terbit (opsional)', tipe: 'date', nilai: x.jadwal_terbit, bantu: 'Kosongkan agar langsung terbit. Diisi tanggal mendatang = terbit otomatis pada tanggal itu.' }) +
        blokGambar('smp', x.url_gambar, 'Gambar sampul (opsional)', 'Rasio 16:9 disarankan. Dikompres otomatis.') + '<input type="hidden" name="url_gambar" value="' + e(x.url_gambar) + '">' +
        A.bidang({ k: 'tampil', label: 'Tampilkan di situs', tipe: 'saklar', nilai: x.tampil === undefined ? true : x.tampil, penuh: true, bantu: 'Matikan untuk menyimpan sebagai draf.' }) + '</div></form>',
        tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">save</span>' + (baru ? 'Simpan artikel' : 'Simpan'), kelas: 'btn-utama', aksi: function (mm) {
          var fm = $('#f-waw', mm.isi), data = A.ambil(fm);
          if (x.id) data.id = x.id;
          if (hapus) data.url_gambar = '';
          var kirim = { tabel: 'Wawasan', data: data }; if (sampul) kirim.berkas = sampul;
          return kirimForm(fm, 'Wawasan', kirim, gambar);
        } }],
        saatBuka: function (m) {
          pasangBlokGambar(m.isi, 'smp', 1600, function (b) { sampul = b; hapus = !b; });
          var rk = $('[name=ringkasan]', m.isi), isi = $('[name=konten]', m.isi);
          rk.addEventListener('input', function () { $('#hit-rk', m.isi).textContent = rk.value.length; });
          isi.addEventListener('input', function () { $('#hit-isi', m.isi).textContent = isi.value.length.toLocaleString('id-ID'); });
        } });
    };
    daftar('Wawasan').then(function () { gambar(); if (param && param[0] === 'baru') form({}); }).catch(function (x) { galatModul(el, x); });
  } };
})();
