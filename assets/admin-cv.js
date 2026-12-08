/*
 * admin-cv.js — CV OTOMATIS (v2.3.0): menu Konten → CV Otomatis.
 *   CV PDF disusun server dari Profil, Tentang Saya (pengalaman & pendidikan), dan Sertifikat yang tampil di situs,
 *   ditambah isian khusus CV di halaman ini (nama bergelar, jabatan, ringkasan, diklat, penghargaan, kontak).
 *   - Pembaruan otomatis: server memeriksa tiap ±5 menit; CV disusun ulang hanya bila datanya berubah.
 *   - Tombol "Lihat CV" di situs selalu membuka PDF terbaru. Word hanya untuk admin (unduh di sini).
 *   - Semua isi dari server ditampilkan lewat esc() / .value / .textContent (tidak pernah sebagai HTML).
 */
(function () {
  'use strict';
  var A = window.ADM; if (!A) return;
  var $ = A.$, $$ = A.$$, e = A.e, api = A.api, toast = A.toast;
  var PILIHAN = {
    pengalaman: [['jabatan', 'Riwayat jabatan'], ['penugasan', 'Penugasan tambahan'], ['sembunyi', 'Tidak dimasukkan']],
    pendidikan: [['tampil', 'Dimasukkan'], ['sembunyi', 'Tidak dimasukkan']]
  };
  (function () { var st = document.createElement('style'); st.textContent = '.cv-item .badan b,.cv-item .badan small{white-space:normal;overflow-wrap:anywhere}.cv-item .ujung select{max-width:100%}@media (max-width:1099px){.cv-grid>aside{order:-1}}'; document.head.appendChild(st); })();
  var BELUM_DEPLOY = 'Apps Script belum versi 2.3.0. Tambahkan berkas 16_CV.gs, ganti berkas yang berubah, lalu Deploy → Kelola deployment → Versi baru.';

  function muat() {
    return api('cv.info').then(function (r) {
      if (!r.ok) return Promise.reject(new Error(/tidak dikenal|tidak boleh di-batch/i.test(r.message || '') ? BELUM_DEPLOY : r.message));
      A.S.cache.cv = r.data;
      return r.data;
    });
  }
  function unduhB64(o) {
    var bin = atob(o.b64), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    var url = URL.createObjectURL(new Blob([arr], { type: o.mime })), a = document.createElement('a');
    a.href = url; a.download = o.nama; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function kotak(warna, ikon, html) { return '<div class="info-kotak ' + warna + '" style="margin-top:12px"><span class="ms">' + ikon + '</span><span>' + html + '</span></div>'; }

  /* ---------- panel status (kanan) ---------- */
  function statusHtml(d) {
    var s = d.status || {}, lb;
    if (s.sedang) lb = '<span class="lencana biru"><span class="ms putar" style="font-size:14px">progress_activity</span>Sedang disusun</span>';
    else if (!s.dibuat) lb = '<span class="lencana abu">Belum pernah disusun</span>';
    else if (s.galat && s.perlu) lb = '<span class="lencana merah">Gagal disusun</span>';
    else if (s.perlu) lb = '<span class="lencana kuning">Menunggu pembaruan</span>';
    else lb = '<span class="lencana hijau">Terbaru</span>';
    var rk = d.ringkas || {};
    var h = '<div class="panel-kepala"><div><h2><span class="ms">contact_page</span>CV yang terpasang</h2><p>Dibuka lewat tombol "Lihat CV" di situs.</p></div>' + lb + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:6px;font-size:13.5px;color:var(--abu-2)">' +
      '<span><span class="ms" style="font-size:16px;vertical-align:-3px">schedule</span> Disusun: <b>' + (s.dibuat ? e(API.relatif(s.dibuat)) + '</b> <small>(' + e(API.tgl(s.dibuat, true)) + ')</small>' : '–</b>') + '</span>' +
      '<span><span class="ms" style="font-size:16px;vertical-align:-3px">workspace_premium</span> Sertifikat di CV terpasang: <b>' + A.angka(s.jumlah) + '</b>' + (s.dibuat && s.jumlah !== rk.sertifikat ? ' <small>(data sekarang ' + A.angka(rk.sertifikat) + ')</small>' : '') + '</span>' +
      '<span><span class="ms" style="font-size:16px;vertical-align:-3px">list_alt</span> Isi sekarang: ' + A.angka(rk.jabatan) + ' jabatan · ' + A.angka(rk.penugasan) + ' penugasan · ' + A.angka(rk.pendidikan) + ' pendidikan' + (rk.tahun_pengalaman ? ' · ' + A.angka(rk.tahun_pengalaman) + ' tahun pengalaman' : '') + '</span></div>';
    if (s.sedang) h += kotak('', 'hourglass_top', 'CV sedang disusun di server (±15–40 detik). Muat ulang halaman ini sebentar lagi.');
    else if (s.perlu && !d.aktif) h += kotak('kuning', 'info', 'Data CV berubah, tetapi <b>pembaruan otomatis nonaktif</b>. Klik "Perbarui sekarang" untuk menyusun CV baru.');
    else if (s.perlu && !s.galat) h += kotak('kuning', 'update', s.dibuat ? 'Data berubah sejak CV terakhir disusun. CV baru disusun otomatis dalam <b>±5 menit</b>, atau klik "Perbarui sekarang".' : 'CV pertama disusun otomatis dalam <b>±5 menit</b>, atau klik "Perbarui sekarang".');
    if (s.galat && s.perlu) h += kotak('merah', 'error', 'Penyusunan terakhir gagal' + (s.galat_at ? ' (' + e(API.tgl(s.galat_at)) + ')' : '') + ': ' + e(s.galat) + '. Dicoba lagi otomatis 30 menit setelah gagal, atau klik "Perbarui sekarang".');
    if (s.peringatan) h += kotak('kuning', 'link_off', e(s.peringatan));
    if (s.dibuat && !s.terpasang && !s.perlu) h += kotak('kuning', 'link', 'Tautan CV di menu Profil berbeda dengan CV ini. Server memasangnya lagi otomatis dalam ±5 menit, atau klik "Perbarui sekarang".');
    h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">' +
      '<button class="btn btn-utama" type="button" id="cv-buat"' + (s.sedang ? ' disabled' : '') + '><span class="ms">autorenew</span>Perbarui sekarang</button>' +
      (s.pdf_url ? '<a class="btn btn-garis" href="' + e(s.pdf_url) + '" target="_blank" rel="noopener"><span class="ms">open_in_new</span>Lihat PDF</a>' : '') + '</div>' +
      (s.dibuat ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn btn-garis btn-kecil" type="button" id="cv-pdf"><span class="ms">picture_as_pdf</span>Unduh PDF</button>' +
        (s.ada_docx ? '<button class="btn btn-garis btn-kecil" type="button" id="cv-docx"><span class="ms">description</span>Unduh Word</button>' : '') + '</div>' : '') +
      '<p style="font-size:12.5px;color:var(--abu);margin-top:12px">PDF dibagikan "siapa saja yang punya link" agar pengunjung bisa membukanya. Word hanya bisa diunduh dari sini. CV lama dipindah ke sampah Google Drive (bisa dipulihkan 30 hari).</p>';
    return h;
  }

  /* ---------- formulir (kiri) ---------- */
  function barisTentang(r) {
    var opsi = PILIHAN[r.jenis] || [];
    return '<div class="item cv-item"><span class="badan"><b>' + e(r.judul || '(tanpa judul)') + '</b><small>' + e([r.instansi, r.periode].filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="ujung"><select class="input" data-tentang="' + e(r.id) + '" aria-label="Di CV: ' + e(r.judul) + '" style="min-width:190px">' +
      opsi.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === r.pilihan ? ' selected' : '') + '>' + e(o[1]) + '</option>'; }).join('') + '</select></span></div>';
  }
  function formHtml(d) {
    var is = d.isian || {}, cad = d.cadangan || {}, rk = d.ringkas || {}, b = d.batas || {};
    var peng = (d.tentang || []).filter(function (r) { return r.jenis === 'pengalaman'; }), pend = (d.tentang || []).filter(function (r) { return r.jenis === 'pendidikan'; });
    return '<form class="panel" id="f-cv" novalidate>' +
      '<div class="bagian-form" style="border:0;padding-top:0"><h3><span class="ms">sync</span>Pembaruan otomatis</h3>' +
      A.bidang({ k: 'aktif', label: 'Perbarui CV otomatis', tipe: 'saklar', nilai: !!d.aktif, penuh: true, bantu: 'Server memeriksa tiap ±5 menit dan menyusun CV baru hanya bila datanya berubah: sertifikat tampil, riwayat di Tentang Saya, atau isian di halaman ini.' }) + '</div>' +
      '<div class="bagian-form"><h3><span class="ms">badge</span>Identitas di CV</h3><div class="grid-form">' +
      A.bidang({ k: 'nama', label: 'Nama lengkap & gelar', nilai: is.nama, wajib: true, maks: b.CV_NAMA || 120, penuh: true, placeholder: cad.nama }) +
      A.bidang({ k: 'subjudul', label: 'Jabatan / keterangan di bawah nama', nilai: is.subjudul, maks: b.CV_SUBJUDUL || 200, penuh: true, placeholder: cad.subjudul, bantu: 'Kosong = memakai profesi di menu Profil.' }) + '</div></div>' +
      '<div class="bagian-form"><h3><span class="ms">notes</span>Ringkasan profesional</h3><div class="grid-form">' +
      A.bidang({ k: 'ringkasan', label: 'Ringkasan', tipe: 'textarea', nilai: is.ringkasan, maks: b.CV_RINGKASAN || 3000, penuh: true, baris: 8,
        bantu: 'Penanda otomatis: <b>{tahun_pengalaman}</b> → ' + A.angka(rk.tahun_pengalaman) + ' (dihitung dari linimasa Pengalaman), <b>{jumlah_sertifikat}</b> → ' + A.angka(rk.sertifikat) + '. Pisahkan paragraf dengan satu baris kosong.' }) + '</div></div>' +
      '<div class="bagian-form"><h3><span class="ms">work_history</span>Riwayat dari menu Tentang Saya</h3>' +
      '<p style="font-size:13px;color:var(--abu);margin:-6px 0 12px">Urutan, judul, dan periode mengikuti menu <a href="#/tentang">Tentang Saya</a>. Pilih bagian CV untuk tiap entri.</p>' +
      (peng.length ? '<p style="font-weight:700;font-size:13.5px;margin-bottom:8px">Pengalaman</p><div class="daftar-item">' + peng.map(barisTentang).join('') + '</div>' : '') +
      (pend.length ? '<p style="font-weight:700;font-size:13.5px;margin:14px 0 8px">Pendidikan</p><div class="daftar-item">' + pend.map(barisTentang).join('') + '</div>' : '') +
      (!peng.length && !pend.length ? A.kosong('work_history', 'Belum ada pengalaman atau pendidikan. Isi dulu di menu Tentang Saya.') : '') + '</div>' +
      '<div class="bagian-form"><h3><span class="ms">military_tech</span>Diklat, penghargaan &amp; kontak</h3><div class="grid-form">' +
      A.bidang({ k: 'diklat', label: 'Diklat struktural', tipe: 'textarea', nilai: is.diklat, maks: b.CV_DIKLAT || 4000, penuh: true, baris: 3, bantu: 'Satu baris satu diklat: <b>Program | Penyelenggara | Tahun</b>' }) +
      A.bidang({ k: 'penghargaan', label: 'Penghargaan', tipe: 'textarea', nilai: is.penghargaan, maks: b.CV_PENGHARGAAN || 2000, penuh: true, baris: 3, bantu: 'Satu baris satu penghargaan.' }) +
      A.bidang({ k: 'kontak', label: 'Kontak', tipe: 'textarea', nilai: is.kontak, maks: b.CV_KONTAK || 1500, penuh: true, baris: 4, bantu: 'Satu baris satu kontak, mis. <b>Email Dinas: nama@instansi.go.id</b>. CV bisa diunduh siapa saja — jangan cantumkan data yang tidak ingin dibagikan.' }) + '</div></div>' +
      '<div class="bagian-form"><h3><span class="ms">workspace_premium</span>Sertifikat</h3>' +
      '<div class="info-kotak"><span class="ms">info</span><span><b>' + A.angka(rk.sertifikat) + ' sertifikat</b> yang tampil di situs otomatis masuk CV, diurutkan dari tahun terbaru. Sertifikat yang disembunyikan tidak masuk. Kelola di menu <a href="#/sertifikat">Sertifikat</a>.</span></div></div>' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;flex-wrap:wrap"><button class="btn btn-utama" type="submit"><span class="ms">save</span>Simpan Data CV</button></div></form>';
  }

  function gambar(el, d) {
    el.innerHTML = '<div class="kepala-hal"><div><h1>CV Otomatis</h1><p>CV PDF disusun dari Profil, Tentang Saya, dan Sertifikat yang tampil di situs. Tombol "Lihat CV" di situs selalu membuka versi terbaru, jadi Anda tidak perlu mengunggah CV lagi.</p></div></div>' +
      '<div class="grid-2 lebar-kiri cv-grid"><div id="cv-kiri" style="min-width:0">' + formHtml(d) + '</div><aside style="min-width:0"><div class="panel" id="cv-status" style="position:sticky;top:84px">' + statusHtml(d) + '</div></aside></div>';
    pasangStatus(el);
    var f = $('#f-cv', el), kotor = function () { f.dataset.kotor = '1'; };
    f.addEventListener('input', kotor); f.addEventListener('change', kotor);
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var data = A.ambil(f), b = $('button[type=submit]', f), peta = {};
      $$('[data-tentang]', f).forEach(function (s) { peta[s.getAttribute('data-tentang')] = s.value; });
      data.tentang = peta;
      A.sibuk(b, true, 'Menyimpan…');
      api('cv.simpan', data).then(function (r) {
        A.sibuk(b, false);
        if (!r.ok) { if (r.code === 'VALIDASI') A.tandaiGalat(f, r.data && r.data.galat); return toast(/tidak dikenal/i.test(r.message || '') ? BELUM_DEPLOY : r.message, 'galat'); }
        A.S.cache.cv = r.data; f.dataset.kotor = '';
        gantiStatus(el, r.data);
        toast(r.message);
      });
    });
  }
  function gantiStatus(el, d) { var p = $('#cv-status', el); if (!p) return; p.innerHTML = statusHtml(d); pasangStatus(el); }
  function pasangStatus(el) {
    var bb = $('#cv-buat', el);
    if (bb) bb.onclick = function () {
      A.sibuk(bb, true, 'Menyusun CV… (±15–40 dtk)');
      api('cv.buat', {}, { timeout: 180000 }).then(function (r) {
        A.sibuk(bb, false);
        if (!r.ok) {
          toast(/tidak dikenal/i.test(r.message || '') ? BELUM_DEPLOY : r.message, 'galat');
          muat().then(function (d) { gantiStatus(el, d); }, function () {});
          return;
        }
        A.S.cache.cv = r.data; delete A.S.cache.profil; delete A.S.cache.beranda;   // url_cv di Profil berganti
        gantiStatus(el, r.data);
        toast(r.message);
      });
    };
    ['pdf', 'docx'].forEach(function (fmt) {
      var t = $('#cv-' + fmt, el);
      if (t) t.onclick = function () {
        A.sibuk(t, true);
        api('cv.unduh', { format: fmt }, { timeout: 90000 }).then(function (r) {
          A.sibuk(t, false);
          if (!r.ok) return toast(r.message, 'galat');
          unduhB64(r.data); toast('Berkas diunduh.');
        });
      };
    });
  }

  A.MODUL.cv = { judul: 'CV Otomatis', ikon: 'contact_page', pramuat: function () { return muat(); }, render: function (el) {
    var lama = A.S.cache.cv, tergambar = false;
    if (lama) { gambar(el, lama); tergambar = true; }
    muat().then(function (d) {
      if (!document.body.contains(el) || A.S.rute !== 'cv') return;
      if (!tergambar) return gambar(el, d);
      // data dari cache tab sudah tampil: formulir dibiarkan (mungkin sedang diketik), status selalu diperbarui
      if (JSON.stringify(lama.tentang) !== JSON.stringify(d.tentang) || JSON.stringify(lama.isian) !== JSON.stringify(d.isian)) {
        var f = $('#f-cv', el), kotor = f && f.dataset.kotor === '1';
        if (!kotor) return gambar(el, d);
      }
      gantiStatus(el, d);
    }).catch(function (x) { if (!tergambar) el.innerHTML = A.kosong('error', x.message); else toast(x.message, 'galat'); });
  } };
})();
