/*
 * admin-ekinerja.js — modul KINERJA HARIAN (v2.2.1):
 *   1. Catatan Harian  — catatan kegiatan + kaitan ke SKP (e-Kinerja pribadi), bukti & catatan pribadi
 *   2. Rekap SKP       — realisasi per indikator, per bulan, hari kerja kosong, catatan yang perlu dilengkapi
 *   3. Kelola SKP      — SKP → RHK → indikator; Salin untuk SKP baru (SK baru, Plt. baru, tahun baru)
 *   4. Asisten AI      — rapikan kalimat & draf laporan (tidak pernah menyimpan sendiri). v2.4.2: pengaturan ini juga dipakai
 *                        "Isi otomatis dari PDF" di menu Sertifikat. v2.1.0: banyak penyedia
 *                        (Gemini, Groq, OpenRouter, Mistral, Claude, Grok, …) + failover + pilih model (assets/ai-setup.js)
 *   5. Dokumen Dinas   — v2.2.0: nota dinas, notula, laporan, narasi capaian dari catatan & SKP (assets/admin-dokumen.js).
 *                        v2.2.1: alur mengikuti Kinerio + dikte suara + asisten AI di semua jenis dokumen.
 *                        Tombol "Buat dokumen" di Catatan Harian (per catatan & sesuai saringan) dan di Rekap SKP.
 *                        v2.5.0: #/kinerja/dokumen/webinar/<id sertifikat> membuka Laporan Hasil Webinar (tombol di menu Sertifikat).
 * Situs publik tetap hanya menerima tanggal, kegiatan, uraian, dan foto dari catatan yang diaktifkan.
 * SKP, kaitan, bukti, dan catatan pribadi hanya ada di dashboard ini.
 * Memakai bantuan bersama dari admin-rekam.js (A.rekam). Semua isi server ditampilkan lewat esc().
 */
(function () {
  'use strict';
  var A = window.ADM, $ = A.$, $$ = A.$$, e = A.e, api = A.api, toast = A.toast, R = A.rekam;
  var STATUS = ['Selesai', 'Berjalan', 'Tertunda'], WARNA_STATUS = { Selesai: 'hijau', Berjalan: 'biru', Tertunda: 'oranye' };
  var ASPEK = ['Kuantitas', 'Kualitas', 'Waktu', 'Biaya'];
  var TAB = [['catatan', 'Catatan Harian', 'edit_note'], ['rekap', 'Rekap SKP', 'monitoring'], ['skp', 'Kelola SKP', 'assignment'], ['ai', 'Asisten AI', 'auto_awesome'], ['dokumen', 'Dokumen Dinas', 'edit_document']];
  var KEG_BAWAAN = ['Monitoring Pengoperasian Pelabuhan', 'Pengawasan Lapangan', 'Penyusunan Laporan Pengawasan', 'Rapat Koordinasi', 'Rapat Undangan', 'Penyusunan Dokumen', 'Pelayanan', 'Pengembangan Aplikasi'];

  /* =====================================================================
   * DATA & BANTUAN
   * ===================================================================== */
  function muatSkp(paksa) {
    if (!paksa && A.S.cache.skp && !A.S.cache.skpKotor) return Promise.resolve(A.S.cache.skp);
    return api('skp.list').then(function (r) {
      if (!r.ok) { A.S.cache.skpGalat = r.code === 'SETUP' || r.code === 'NOT_FOUND' ? 'setup' : r.message; return A.S.cache.skp || []; }
      A.S.cache.skpGalat = ''; A.S.cache.skpKotor = false; A.S.cache.skp = r.data.skp; return r.data.skp;
    });
  }
  function muatAi(paksa) {
    if (!paksa && A.S.cache.ai !== undefined) return Promise.resolve(A.S.cache.ai);
    return api('ai.status').then(function (r) { A.S.cache.ai = r.ok ? r.data : null; return A.S.cache.ai; });
  }
  function muatPengaturan() {
    if (A.S.cache.pengaturan) return Promise.resolve(A.S.cache.pengaturan);
    return api('pengaturan.get').then(function (r) { if (r.ok) A.S.cache.pengaturan = r.data; return A.S.cache.pengaturan; });
  }
  function parseKaitan(v) {
    return String(v || '').split(',').map(function (b) { var p = b.split('|'); return { skp: String(p[0] || '').trim(), iki: String(p[1] || '').trim() }; }).filter(function (p) { return p.skp; });
  }
  function tulisKaitan(ps) { return ps.map(function (p) { return p.skp + (p.iki ? '|' + p.iki : ''); }).join(','); }
  function petaSkp() { var m = {}; (A.S.cache.skp || []).forEach(function (s) { m[s.id] = s; }); return m; }
  function petaIki() { var m = {}; (A.S.cache.skp || []).forEach(function (s) { s.rhk.forEach(function (r) { r.indikator.forEach(function (k) { m[k.id] = k; }); }); }); return m; }
  function labelSkp(s) {
    if (!s) return 'SKP terhapus';
    var j = String(s.jabatan || s.nama || '').replace(/^Plt\.?\s+Kepala Seksi/i, 'Plt. Kasi').replace(/^Kepala Seksi/i, 'Kasi').replace(/^Kepala Bidang/i, 'Kabid');
    if (j.length > 48) j = j.slice(0, 47) + '…';
    return j + (s.periode_awal ? ' ' + String(s.periode_awal).slice(0, 4) : '');
  }
  function periodeTeks(s) { return API.tgl(s.periode_awal) + ' – ' + API.tgl(s.periode_akhir); }
  function skpBerlaku(t) { return (A.S.cache.skp || []).filter(function (s) { return t && t >= s.periode_awal && t <= s.periode_akhir; }); }
  function teksIki(k) { return '[' + k.aspek + '] ' + k.indikator; }
  function normal(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function adaBukti(r) { return !!(r.bukti_url || r.bukti_nama || r.url_foto); }
  function salinTeks(t, pesan) {
    var ok = function () { toast(pesan || 'Disalin.'); };
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(ok, function () { cadangan(); });
    cadangan();
    function cadangan() {
      var x = document.createElement('textarea'); x.value = t; x.setAttribute('readonly', ''); x.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(x); x.select();
      try { document.execCommand('copy'); ok(); } catch (z) { toast('Gagal menyalin. Salin manual.', 'galat'); }
      x.remove();
    }
  }
  function unduhTeks(nama, isi) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([isi.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }));
    a.download = nama; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function teksEkinerja(r) { return [r.kegiatan, r.output].filter(Boolean).join('\n'); }
  function kotakBelumSetup() {
    return '<div class="info-kotak kuning" style="margin-bottom:20px"><span class="ms">build</span><span><b>Fitur SKP belum aktif di server.</b> Pasang kode Apps Script versi 1.8.0, jalankan <b>setupAppEnvironment</b> sekali lagi, lalu buat <b>deployment versi baru</b>. Setelah itu muat ulang halaman ini. Catatan harian tetap bisa dipakai seperti biasa.</span></div>';
  }

  /* =====================================================================
   * FORMULIR CATATAN (dipakai tab Catatan & Rekap)
   * ===================================================================== */
  /** blok kaitan SKP: SKP yang periodenya mencakup tanggal → centang + pilih indikator */
  function pasangKaitan(m, x) {
    var wadah = $('#ek-skp', m.isi), hid = $('[name=kaitan_skp]', m.isi), tglIn = $('[name=tanggal]', m.isi);
    var pilihan = {}, baru = !x.id && !x.kaitan_skp, ps = petaSkp();
    parseKaitan(x.kaitan_skp).forEach(function (p) { pilihan[p.skp] = { on: true, iki: p.iki }; });
    var tulis = function () {
      var out = [];
      $$('.ek-skp', wadah).forEach(function (b) { var on = $('[data-on]', b), sel = $('[data-iki]', b); if (on && on.checked) out.push({ skp: b.dataset.skp, iki: sel ? sel.value : '' }); });
      hid.value = tulisKaitan(out);
    };
    var baris = function (s, luar) {
      var p = pilihan[s.id] || { on: false, iki: '' };
      var opsi = '<option value="">— pilih indikator —</option>' + s.rhk.map(function (r) {
        return '<optgroup label="' + e('RHK ' + r.jenis + ': ' + r.rhk) + '">' + r.indikator.map(function (k) { return '<option value="' + e(k.id) + '"' + (p.iki === k.id ? ' selected' : '') + '>' + e(teksIki(k)) + '</option>'; }).join('') + '</optgroup>';
      }).join('');
      return '<div class="ek-skp' + (luar ? ' luar' : '') + '" data-skp="' + e(s.id) + '"><label class="ek-cek"><input type="checkbox" data-on' + (p.on ? ' checked' : '') + '><span><b>' + e(labelSkp(s)) + '</b><small>' + e(periodeTeks(s) + (s.status === 'Arsip' ? ' · diarsipkan' : '') + (luar ? ' · tanggal di luar periode — hapus centangnya' : '')) + '</small></span></label>' +
        '<select class="input" data-iki aria-label="Indikator untuk ' + e(labelSkp(s)) + '"' + (p.on ? '' : ' disabled') + '>' + opsi + '</select></div>';
    };
    var render = function () {
      if (A.S.cache.skpGalat === 'setup') { wadah.innerHTML = '<div class="info-kotak kuning"><span class="ms">build</span><span>Kaitan SKP aktif setelah backend 1.8.0 dipasang.</span></div>'; return; }
      var t = tglIn.value, berlaku = skpBerlaku(t), ids = berlaku.map(function (s) { return s.id; });
      berlaku.forEach(function (s) { if (!pilihan[s.id]) pilihan[s.id] = { on: baru && s.status !== 'Arsip', iki: '' }; });
      var luar = Object.keys(pilihan).filter(function (id) { return ids.indexOf(id) < 0 && pilihan[id].on; });
      wadah.innerHTML = berlaku.map(function (s) { return baris(s, false); }).join('') +
        luar.map(function (id) { return ps[id] ? baris(ps[id], true) : '<div class="ek-skp luar" data-skp="' + e(id) + '"><label class="ek-cek"><input type="checkbox" data-on checked><span><b>SKP terhapus</b><small>hapus centangnya</small></span></label></div>'; }).join('') ||
        '<div class="info-kotak"><span class="ms">info</span><span>Tidak ada SKP yang berlaku pada tanggal ini. Catatan tetap bisa disimpan tanpa SKP, atau tambahkan SKP di tab <b>Kelola SKP</b>.</span></div>';
      tulis();
    };
    wadah.addEventListener('change', function (ev) {
      var b = ev.target.closest('.ek-skp'); if (!b) return;
      var id = b.dataset.skp, p = pilihan[id] = pilihan[id] || { on: false, iki: '' }, sel = $('[data-iki]', b);
      if (ev.target.matches('[data-on]')) { p.on = ev.target.checked; if (sel) sel.disabled = !p.on; }
      if (ev.target.matches('[data-iki]')) {
        p.iki = sel.value;
        // indikator kembar (teks sama) di SKP lain yang dicentang & belum dipilih ikut terpilih
        var teks = sel.value ? normal(sel.options[sel.selectedIndex].text) : '';
        if (teks) $$('.ek-skp', wadah).forEach(function (o) {
          var s2 = $('[data-iki]', o), cek = $('[data-on]', o);
          if (o === b || !s2 || s2.value || !cek.checked) return;
          var cocok = [].slice.call(s2.options).filter(function (op) { return normal(op.text) === teks; })[0];
          if (cocok) { s2.value = cocok.value; pilihan[o.dataset.skp].iki = cocok.value; }
        });
      }
      tulis();
    });
    tglIn.addEventListener('change', render);
    render();
    return {
      /** dipakai hasil AI: pilih indikator (berdasarkan ID atau teks yang sama) di SKP yang dicentang */
      pilihIndikator: function (id, teks) {
        var rows = $$('.ek-skp', wadah).filter(function (b) { return $('[data-iki]', b); }), n = normal(teks), kena = 0;
        var cari = function (b) { var s = $('[data-iki]', b); return [].slice.call(s.options).filter(function (op) { return op.value && (op.value === id || normal(op.text) === n); })[0]; };
        var dicentang = rows.filter(function (b) { return $('[data-on]', b).checked; });
        (dicentang.length ? dicentang : rows.filter(cari)).forEach(function (b) {
          var op = cari(b); if (!op) return;
          var on = $('[data-on]', b), s = $('[data-iki]', b);
          on.checked = true; s.disabled = false; s.value = op.value; pilihan[b.dataset.skp] = { on: true, iki: op.value }; kena++;
        });
        tulis();
        return kena;
      }
    };
  }
  /** "Google Gemini (cadangan: Groq, Mistral)" — urutan penyedia siap pakai dari ai.status */
  function namaPenyedia(ai) {
    var u = (ai && ai.urutan) || [];
    if (!u.length) return 'penyedia AI';
    return u[0].penyedia + (u.length > 1 ? ' (cadangan: ' + u.slice(1, 4).map(function (x) { return x.penyedia; }).join(', ') + ')' : '');
  }
  function blokAi(ai) {
    var nama = namaPenyedia(ai);
    return '<div class="penuh ek-ai"><button class="btn btn-garis btn-kecil" type="button" id="ek-ai-buka"><span class="ms">auto_awesome</span>Rapikan dengan AI</button>' +
      '<div class="ek-ai-isi" id="ek-ai-isi" hidden><label class="label" for="ek-ai-teks">Catatan kasar</label>' +
      '<textarea id="ek-ai-teks" maxlength="2000" placeholder="mis. pagi cek dermaga baru tengah, 2 kapal sandar, penumpang ±80 orang, antrean tertib"></textarea>' +
      '<small class="bantu">Dikirim ke ' + e(nama) + '. Email, tautan, NIP, dan nomor telepon disamarkan otomatis. AI hanya merapikan apa yang Anda tulis; hasilnya tidak tersimpan sebelum Anda menekan Simpan.</small>' +
      '<div class="ek-ai-aksi"><button class="btn btn-utama btn-kecil" type="button" id="ek-ai-jalan"><span class="ms">auto_fix_high</span>Rapikan</button><small id="ek-ai-kuota"></small></div><div id="ek-ai-hasil"></div></div></div>';
  }
  function pasangAi(m, kaitan) {
    var buka = $('#ek-ai-buka', m.isi); if (!buka) return;
    var isi = $('#ek-ai-isi', m.isi), teksEl = $('#ek-ai-teks', m.isi), hasil = $('#ek-ai-hasil', m.isi);
    buka.onclick = function () {
      isi.hidden = !isi.hidden;
      if (!isi.hidden) { if (!teksEl.value) teksEl.value = [$('[name=kegiatan]', m.isi).value, $('[name=output]', m.isi).value].filter(Boolean).join('\n'); teksEl.focus(); }
    };
    $('#ek-ai-jalan', m.isi).onclick = function () {
      var b = this, t = teksEl.value.trim();
      if (t.replace(/\s/g, '').length < 8) return toast('Tulis dulu catatan kasarnya (beberapa kata).', 'galat');
      A.sibuk(b, true, 'Memproses…'); hasil.innerHTML = '';
      api('ai.bantu', { jenis: 'rapikan', teks: t, tanggal: $('[name=tanggal]', m.isi).value }, { timeout: 120000 }).then(function (r) {
        A.sibuk(b, false);
        if (!r.ok) { hasil.innerHTML = '<div class="info-kotak merah"><span class="ms">error</span><span data-p></span></div>'; $('[data-p]', hasil).textContent = r.message; return; }
        var d = r.data;
        $('#ek-ai-kuota', m.isi).textContent = 'Pemakaian hari ini: ' + d.pakai + '/' + d.batas;
        hasil.innerHTML = '<div class="ek-ai-hasil"><div><small>Kegiatan</small><p data-h="kegiatan"></p></div><div><small>Uraian / output</small><p data-h="output"></p></div>' +
          (d.indikator ? '<div><small>Saran indikator</small><p data-h="indikator"></p></div>' : '<div><small>Saran indikator</small><p>Tidak ada yang cocok — pilih sendiri bila perlu.</p></div>') +
          (d.catatan_ai ? '<div class="ek-ai-catatan"><span class="ms">info</span><span data-h="catatan_ai"></span></div>' : '') +
          '<div class="ek-ai-aksi"><button class="btn btn-utama btn-kecil" type="button" id="ek-ai-pakai"><span class="ms">check</span>Pakai hasil ini</button><small>' + e(d.penyedia + ' · ' + d.model + (d.failover ? ' (' + d.failover + ')' : '')) + ' — periksa dulu, AI bisa keliru.</small></div></div>';
        $$('[data-h]', hasil).forEach(function (x) { x.textContent = d[x.getAttribute('data-h')] || ''; });
        $('#ek-ai-pakai', m.isi).onclick = function () {
          $('[name=kegiatan]', m.isi).value = d.kegiatan;
          var o = $('[name=output]', m.isi); o.value = d.output; o.dispatchEvent(new Event('input'));
          var n = d.indikator_id && kaitan ? kaitan.pilihIndikator(d.indikator_id, d.indikator) : 0;
          isi.hidden = true;
          toast('Hasil AI dipakai' + (n ? ' (indikator dipilih di ' + n + ' SKP)' : '') + '. Periksa lagi sebelum menyimpan.', 'info');
        };
      });
    };
  }
  /** x: baris Kinerja (kosong = baru). salinan: "catat lagi". selesai(row) dipanggil setelah tersimpan. */
  function formKinerja(x, salinan, selesai) {
    var baruCat = !x.id, kol = null, keg = {}, ai = A.S.cache.ai, kaitan = null;
    (A.S.cache.konten.Kinerja || []).forEach(function (r) { if (r.kegiatan) keg[r.kegiatan] = 1; });
    KEG_BAWAAN.forEach(function (k) { keg[k] = 1; });
    A.modal({ judul: salinan ? 'Catat kinerja (salinan)' : (baruCat ? 'Catat' : 'Ubah') + ' kinerja', lebar: true, isi: '<form id="f-kin" novalidate>' +
      (A.S.cache.skpGalat === 'setup' ? kotakBelumSetup() : '') + '<div class="grid-form">' +
      A.bidang({ k: 'tanggal', label: 'Tanggal', tipe: 'date', nilai: x.tanggal || API.hariIniYmd(), wajib: true }) +
      A.bidang({ k: 'status_kerja', label: 'Status pekerjaan', tipe: 'select', nilai: x.status_kerja || '', opsi: [['', '— pilih —']].concat(STATUS) }) +
      '<div class="bidang penuh" id="blok-skp"><span class="label">Kaitan SKP <small class="ek-privat"><span class="ms">lock</span>privat</small></span><div class="ek-skp-daftar" id="ek-skp"></div><input type="hidden" name="kaitan_skp" value="' + e(x.kaitan_skp || '') + '"><span class="galat"></span></div>' +
      (ai && ai.siap ? blokAi(ai) : '') +
      A.bidang({ k: 'kegiatan', label: 'Kegiatan', nilai: x.kegiatan, wajib: true, maks: 100, penuh: true, atribut: ' list="dl-keg"', placeholder: 'mis. Monitoring pengoperasian Pelabuhan Pengumpan Lokal Dermaga Baru Tengah' }) +
      '<datalist id="dl-keg">' + Object.keys(keg).map(function (k) { return '<option value="' + e(k) + '">'; }).join('') + '</datalist>' +
      A.bidang({ k: 'output', label: 'Uraian / output', tipe: 'textarea', nilai: x.output, maks: 1500, penuh: true, baris: 5, bantu: '<span id="hit-out">' + String(x.output || '').length + '</span>/1.500 · hasil nyata: dokumen, jumlah kapal diawasi, keputusan rapat.' }) +
      A.bidang({ k: 'capaian', label: 'Menambah capaian indikator (opsional)', tipe: 'number', nilai: x.capaian, atribut: ' min="0" max="9999" step="any" inputmode="decimal"', bantu: 'Isi angka bila catatan ini menghasilkan capaian, mis. 1 laporan selesai. Aspek Waktu dihitung otomatis per bulan.' }) +
      A.bidang({ k: 'bukti_nama', label: 'Nama bukti (privat)', nilai: x.bukti_nama, maks: 150, placeholder: 'mis. Notulen rapat 25-11-2026.pdf' }) +
      A.bidang({ k: 'bukti_url', label: 'Tautan bukti (privat)', tipe: 'url', nilai: x.bukti_url, penuh: true, placeholder: 'https://drive.google.com/…', bantu: 'Tidak pernah tampil di situs. Di Drive, batasi aksesnya hanya untuk Anda & atasan.' }) +
      A.bidang({ k: 'catatan_pribadi', label: 'Catatan pribadi', tipe: 'textarea', nilai: x.catatan_pribadi, maks: 1000, penuh: true, baris: 2, bantu: 'Hanya untuk Anda: tidak tampil di situs dan tidak dikirim ke AI.' }) +
      R.blokKolase(x.url_foto) + '<input type="hidden" name="url_foto" value="' + e(x.url_foto) + '">' +
      A.bidang({ k: 'tampil', label: 'Tampilkan di situs publik', tipe: 'saklar', nilai: x.tampil === undefined ? false : x.tampil, penuh: true, bantu: 'Bawaan: disembunyikan. Bila diaktifkan, pengunjung hanya melihat tanggal, kegiatan, uraian, dan foto — tanpa SKP, bukti, maupun catatan pribadi.' }) +
      '</div></form>',
      tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">save</span>' + (baruCat ? 'Simpan catatan' : 'Simpan'), kelas: 'btn-utama', aksi: function (mm) {
        var fm = $('#f-kin', mm.isi), data = A.ambil(fm);
        if (x.id) data.id = x.id;
        if (kol.hapus()) data.url_foto = '';
        var kirim = { tabel: 'Kinerja', data: data };
        return kol.berkas().then(function (b) {
          if (b) kirim.berkas = { nama: b.nama, mime: b.mime, b64: b.b64 };
          return R.kirimForm(fm, 'Kinerja', kirim, function (row) { A.S.cache.skpKotor = true; if (selesai) selesai(row); });
        }).catch(function (z) { toast(z.message, 'galat'); return false; });
      } }],
      saatBuka: function (m) {
        kol = R.pasangKolase(m.isi, x.url_foto);
        kaitan = pasangKaitan(m, x);
        pasangAi(m, kaitan);
        var o = $('[name=output]', m.isi); o.addEventListener('input', function () { $('#hit-out', m.isi).textContent = o.value.length; });
      } });
  }
  A.ekin = { formKinerja: formKinerja, muatSkp: muatSkp };

  /* =====================================================================
   * MODUL
   * ===================================================================== */
  var GENERASI = 0;   // naik setiap modul dibuka ulang → callback dari pembukaan lama diabaikan
  A.MODUL.kinerja = { judul: 'Kinerja Harian', ikon: 'task_alt', render: function (el, param) {
    var gen = ++GENERASI;
    var st = { tab: TAB.some(function (t) { return t[0] === (param && param[0]); }) ? param[0] : 'catatan', f: { cari: '', bulan: '', status: '', skp: '' }, n: R.PER_HAL };
    if (param && param[0] === 'dokumen' && param[1] === 'webinar') {   // v2.5.0: dari tombol "Buat laporan webinar" di menu Sertifikat
      st.dokAwal = { jenis: 'webinar', sertifikat_id: decodeURIComponent(param[2] || '') };
      history.replaceState(null, '', '#/kinerja/dokumen');
    }
    /** callback async hanya menggambar ulang bila pengguna masih di modul & tab yang sama */
    var aktif = function (t) { return gen === GENERASI && A.S.rute === 'kinerja' && (!t || st.tab === t); };
    var bukaTab = function (t) { st.tab = t; history.replaceState(null, '', '#/kinerja' + (t === 'catatan' ? '' : '/' + t)); gambar(); };
    var kepala = function () {
      var tombol = st.tab === 'catatan' ? '<button class="btn btn-garis" type="button" id="b-ekspor"><span class="ms">download</span>Ekspor Excel</button><button class="btn btn-garis" type="button" id="b-dok" title="Buat dokumen dinas dari catatan sesuai saringan bulan & SKP"><span class="ms">edit_document</span>Buat dokumen</button><button class="btn btn-utama" type="button" id="b-tambah"><span class="ms">add</span>Catat kinerja</button>'
        : st.tab === 'skp' ? '<button class="btn btn-utama" type="button" id="b-tambah-skp"><span class="ms">add</span>Tambah SKP</button>'
        : st.tab === 'rekap' ? '<button class="btn btn-utama" type="button" id="b-tambah"><span class="ms">add</span>Catat kinerja</button>' : '';
      return R.kepala('Kinerja Harian', 'Catatan harian pribadi yang terhubung ke SKP (e-Kinerja). Situs publik hanya menampilkan tanggal, kegiatan, uraian, dan foto dari catatan yang Anda aktifkan.', tombol, 'about') +
        '<div class="tab" role="tablist">' + TAB.map(function (t) { return '<button type="button" role="tab" data-tabk="' + t[0] + '" aria-selected="' + (st.tab === t[0]) + '"><span class="ms" style="font-size:18px">' + t[2] + '</span>' + t[1] + '</button>'; }).join('') + '</div>' +
        (A.S.cache.skpGalat === 'setup' ? kotakBelumSetup() : '');
    };
    var pasangKepala = function () {
      $$('[data-tabk]', el).forEach(function (b) { b.onclick = function () { bukaTab(b.getAttribute('data-tabk')); }; });
      if ($('#b-tambah', el)) $('#b-tambah', el).onclick = function () { formKinerja({}, false, gambar); };
      if ($('#b-dok', el)) $('#b-dok', el).onclick = function () {
        // v2.2.0: buka Dokumen Dinas dengan rentang & SKP sesuai saringan Catatan Harian
        var f = st.f, b = f.bulan, akhir = b ? b + '-' + ('0' + new Date(+b.slice(0, 4), +b.slice(5, 7), 0).getDate()).slice(-2) : '';
        st.dokAwal = { dari: b ? b + '-01' : '', sampai: akhir, skp_id: f.skp && f.skp !== '_tanpa' ? f.skp : '' };
        bukaTab('dokumen');
      };
    };
    var gambar = function () {
      if (st.tab === 'catatan') tabCatatan();
      else if (st.tab === 'rekap') tabRekap();
      else if (st.tab === 'skp') muatSkp(A.S.cache.skpKotor).then(tabSkp);
      else if (st.tab === 'dokumen') tabDokumen();
      else muatAi(true).then(function (x) { if (aktif('ai')) tabAi(x); });
    };

    /* ---------------- 1. CATATAN HARIAN ---------------- */
    var tabCatatan = function () {
      var f = st.f, semua = A.S.cache.konten.Kinerja || [], bln = API.hariIniYmd().slice(0, 7), ps = petaSkp(), pi = petaIki();
      var rows = semua.filter(function (r) {
        if (!R.cocokCari(r, f.cari) || (f.bulan && String(r.tanggal).slice(0, 7) !== f.bulan) || (f.status && r.tampil !== f.status)) return false;
        if (f.skp === '_tanpa') return !parseKaitan(r.kaitan_skp).length;
        if (f.skp) return parseKaitan(r.kaitan_skp).some(function (p) { return p.skp === f.skp; });
        return true;
      });
      var p = R.potong(rows, st.n), bulanIni = semua.filter(function (r) { return String(r.tanggal).slice(0, 7) === bln; }).length;
      var bulanAda = {}; semua.forEach(function (r) { var b = String(r.tanggal).slice(0, 7); if (/^\d{4}-\d{2}$/.test(b)) bulanAda[b] = (bulanAda[b] || 0) + 1; });
      var Pn = (A.S.cache.pengaturan && A.S.cache.pengaturan.nilai) || {}, adaSaklar = Pn.kinerja_publik !== undefined, publik = Pn.kinerja_publik !== 'TIDAK';
      el.innerHTML = kepala() +
        (adaSaklar ? '<section class="panel" style="margin-bottom:20px' + (publik ? '' : ';border:2px solid var(--kuning)') + '"><div class="baris-saklar" style="padding:0"><span><b>Tab Kinerja Harian di situs publik: ' + (publik ? 'TAMPIL' : 'DISEMBUNYIKAN') + '</b><small>Mati = seluruh tab Kinerja Harian hilang dari situs, apa pun saklar per catatan. Data tetap tersimpan.</small></span><label class="saklar"><input type="checkbox" id="kin-publik"' + (publik ? ' checked' : '') + ' aria-label="Tampilkan tab Kinerja Harian di situs publik"><span></span></label></div></section>' : '') +
        '<div class="grid-kpi">' + R.kpi('Total catatan', 'task_alt', A.angka(semua.length), Object.keys(bulanAda).length + ' bulan') + R.kpi('Bulan ini', 'calendar_month', A.angka(bulanIni), e(R.bulanTahun(bln))) +
        R.kpi('Terhubung SKP', 'assignment', A.angka(semua.filter(function (r) { return parseKaitan(r.kaitan_skp).length; }).length), 'catatan e-Kinerja') +
        R.kpi('Tampil di situs', 'public', A.angka(semua.filter(function (r) { return r.tampil === 'Ya'; }).length), publik ? 'diaktifkan' : 'tab publik sedang mati') + '</div>' +
        '<section class="panel"><div class="alat"><span class="cari"><span class="ms">search</span><input class="input" id="cari" placeholder="Cari kegiatan atau uraian…" value="' + e(f.cari) + '" aria-label="Cari kinerja"></span>' +
        '<select class="input" id="f-bulan" aria-label="Filter bulan"><option value="">Semua bulan</option>' + Object.keys(bulanAda).sort().reverse().map(function (b) { return '<option value="' + b + '"' + (f.bulan === b ? ' selected' : '') + '>' + e(R.bulanTahun(b)) + ' (' + bulanAda[b] + ')</option>'; }).join('') + '</select>' +
        '<select class="input" id="f-skp" aria-label="Filter SKP"><option value="">Semua SKP</option><option value="_tanpa"' + (f.skp === '_tanpa' ? ' selected' : '') + '>Tanpa SKP</option>' + (A.S.cache.skp || []).map(function (s) { return '<option value="' + e(s.id) + '"' + (f.skp === s.id ? ' selected' : '') + '>' + e(labelSkp(s)) + '</option>'; }).join('') + '</select>' +
        '<select class="input" id="f-st" aria-label="Filter tampil"><option value="">Tampil & tersembunyi</option><option value="Ya"' + (f.status === 'Ya' ? ' selected' : '') + '>Tampil di situs</option><option value="Tidak"' + (f.status === 'Tidak' ? ' selected' : '') + '>Disembunyikan</option></select></div>' +
        (rows.length ? '<div class="daftar-item" id="daftar">' + p.rows.map(function (r) { return item(r, ps, pi); }).join('') + '</div>' + p.lebih : A.kosong('task_alt', semua.length ? 'Tidak ada catatan yang cocok.' : 'Belum ada catatan kinerja.')) + '</section>';
      pasangKepala();
      if ($('#b-lebih', el)) $('#b-lebih', el).onclick = function () { st.n += R.PER_HAL; tabCatatan(); };
      var tm; $('#cari', el).oninput = function () { var v = this.value; clearTimeout(tm); tm = setTimeout(function () { f.cari = v; st.n = R.PER_HAL; tabCatatan(); var c = $('#cari', el); c.focus(); c.setSelectionRange(v.length, v.length); }, 300); };
      $('#f-bulan', el).onchange = function () { f.bulan = this.value; st.n = R.PER_HAL; tabCatatan(); };
      $('#f-skp', el).onchange = function () { f.skp = this.value; st.n = R.PER_HAL; tabCatatan(); };
      $('#f-st', el).onchange = function () { f.status = this.value; st.n = R.PER_HAL; tabCatatan(); };
      if ($('#kin-publik', el)) $('#kin-publik', el).onchange = function () {
        var on = this.checked, cb = this;
        A.konfirmasi(on ? 'Tampilkan tab Kinerja Harian?' : 'Sembunyikan tab Kinerja Harian?', on ? 'Catatan yang saklar Tampil-nya aktif kembali terlihat di situs (hanya tanggal, kegiatan, uraian, dan foto).' : 'Seluruh tab Kinerja Harian hilang dari situs publik. Catatan tetap tersimpan dan tetap bisa Anda kelola di sini.', on ? 'Tampilkan' : 'Sembunyikan').then(function (ya) {
          if (!ya) { cb.checked = !on; return; }
          api('pengaturan.simpan', { nilai: { kinerja_publik: on ? 'YA' : 'TIDAK' } }).then(function (r) {
            if (!r.ok) { cb.checked = !on; return toast(r.message, 'galat'); }
            A.S.cache.pengaturan.nilai.kinerja_publik = on ? 'YA' : 'TIDAK';
            toast(on ? 'Tab Kinerja Harian tampil lagi di situs.' : 'Tab Kinerja Harian disembunyikan dari situs.'); tabCatatan();
          });
        });
      };
      $('#b-ekspor', el).onclick = function () {
        var b = this; A.sibuk(b, true);
        A.ekspor('Kinerja-Harian' + (f.bulan ? '-' + f.bulan : '') + '-' + API.hariIniYmd(), [{ nama: 'Kinerja', rows: rows.slice().reverse().map(function (r) {
          var kt = parseKaitan(r.kaitan_skp);
          return { Tanggal: r.tanggal, Hari: API.HARI[new Date(r.tanggal + 'T12:00:00').getDay()] || '', Kegiatan: r.kegiatan, 'Uraian / Output': r.output,
            SKP: kt.map(function (q) { return labelSkp(ps[q.skp]); }).join('; '), Indikator: kt.map(function (q) { return pi[q.iki] ? teksIki(pi[q.iki]) : '(tanpa indikator)'; }).join('; '),
            Status: r.status_kerja || '', Capaian: r.capaian === undefined ? '' : r.capaian, 'Nama bukti': r.bukti_nama || '', 'Tautan bukti': r.bukti_url || '', 'Catatan pribadi': r.catatan_pribadi || '',
            Foto: r.url_foto ? 'Ada' : '', 'Tampil di situs': r.tampil };
        }) }]).then(function () { A.sibuk(b, false); toast('Berkas Excel diunduh. Isinya memuat data privat — simpan baik-baik.'); }).catch(function (x) { A.sibuk(b, false); toast(x.message, 'galat'); });
      };
      R.pasangAksiDaftar(el, 'Kinerja', { tunggal: 'catatan kinerja', ubah: function (r) { formKinerja(r, false, tabCatatan); }, gambarUlang: tabCatatan, setelahTampil: tabCatatan,
        salin: function (r) {
          var hari = API.hariIniYmd(), ok = skpBerlaku(hari).map(function (s) { return s.id; });
          formKinerja({ kegiatan: r.kegiatan, output: r.output, tampil: r.tampil, kaitan_skp: tulisKaitan(parseKaitan(r.kaitan_skp).filter(function (q) { return ok.indexOf(q.skp) > -1; })) }, true, tabCatatan);
        } });
      $('#daftar', el) && $('#daftar', el).addEventListener('click', function (ev) {
        var d = ev.target.closest('[data-dok]');
        if (d) { st.dokAwal = { catatan_ids: [d.closest('.item').dataset.id] }; return bukaTab('dokumen'); }   // v2.2.0
        var b = ev.target.closest('[data-teks]'); if (!b) return;
        var r = semua.filter(function (z) { return z.id === b.closest('.item').dataset.id; })[0];
        if (r) salinTeks(teksEkinerja(r), 'Teks disalin. Tempel ke e-Kinerja BKN.');
      });
    };
    var item = function (r, ps, pi) {
      var kt = parseKaitan(r.kaitan_skp);
      var lenc = kt.length ? kt.map(function (q) {
        var s = ps[q.skp], k = pi[q.iki];
        return '<span class="lencana ' + (k ? 'biru' : 'kuning') + '" title="' + e((s ? s.nama : 'SKP terhapus') + ' · ' + (k ? teksIki(k) : 'belum pilih indikator')) + '">' + e(labelSkp(s)) + (k ? ' · ' + k.aspek : ' · tanpa indikator') + '</span>';
      }).join('') : '<span class="lencana abu">Tanpa SKP</span>';
      return '<div class="item' + (r.tampil !== 'Ya' ? ' tersembunyi' : '') + '" data-id="' + e(r.id) + '"><span class="gambar" style="width:56px;height:56px">' + (r.url_foto ? '<img src="' + e(r.url_foto) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="ms">task_alt</span>') + '</span>' +
        '<span class="badan"><b>' + e(r.kegiatan) + '</b><small class="ek-2baris">' + e(API.tglHari(r.tanggal) + (r.output ? ' · ' + r.output : '')) + '</small>' +
        '<span class="ek-lencana">' + lenc + (r.status_kerja ? '<span class="lencana ' + (WARNA_STATUS[r.status_kerja] || 'abu') + '">' + e(r.status_kerja) + '</span>' : '') + (kt.length && !adaBukti(r) ? '<span class="lencana oranye" title="Belum ada tautan bukti, nama berkas, atau foto">Tanpa bukti</span>' : '') + '</span></span>' +
        '<span class="ujung">' + R.saklarItem(r) + R.tombolMini('data-teks', 'content_paste', 'Salin teks untuk e-Kinerja') + R.tombolMini('data-dok', 'edit_document', 'Buat dokumen dinas dari catatan ini') + R.tombolMini('data-salin', 'content_copy', 'Catat lagi (salin)') + R.tombolMini('data-ubah', 'edit', 'Ubah') + R.tombolMini('data-hapus', 'delete', 'Hapus', true) + '</span></div>';
    };

    /* ---------------- 2. REKAP SKP ---------------- */
    var tabRekap = function () {
      var list = A.S.cache.skp || [];
      if (!list.length) {
        el.innerHTML = kepala() + (A.S.cache.skpGalat === 'setup' ? '' : A.kosong('assignment', 'Belum ada SKP. Tambahkan dulu di tab Kelola SKP.', '<button class="btn btn-utama" type="button" id="ke-skp"><span class="ms">add</span>Tambah SKP</button>'));
        pasangKepala(); if ($('#ke-skp', el)) $('#ke-skp', el).onclick = function () { bukaTab('skp'); };
        return;
      }
      var hari = API.hariIniYmd(), berjalan = function (z) { return z.status !== 'Arsip' && hari >= z.periode_awal && hari <= z.periode_akhir; };
      var s = list.filter(function (z) { return z.id === st.rkSkp; })[0] || list.filter(berjalan)[0] || list.filter(function (z) { return z.status !== 'Arsip'; })[0] || list[0];
      if (st.rkSkp !== s.id || !st.rkDari) { st.rkSkp = s.id; st.rkDari = s.periode_awal; st.rkSampai = hari > s.periode_akhir ? s.periode_akhir : hari < s.periode_awal ? s.periode_awal : hari; }
      var ai = A.S.cache.ai;
      el.innerHTML = kepala() + '<section class="panel" style="margin-bottom:20px"><div class="alat ek-rekap-alat" style="margin:0">' +
        '<select class="input" id="rk-skp" aria-label="Pilih SKP">' + list.map(function (z) { return '<option value="' + e(z.id) + '"' + (z.id === s.id ? ' selected' : '') + '>' + e(z.nama + (z.status === 'Arsip' ? ' (arsip)' : '')) + '</option>'; }).join('') + '</select>' +
        '<label class="ek-tgl"><span>Dari</span><input class="input" type="date" id="rk-dari" value="' + e(st.rkDari) + '" min="' + e(s.periode_awal) + '" max="' + e(s.periode_akhir) + '"></label>' +
        '<label class="ek-tgl"><span>Sampai</span><input class="input" type="date" id="rk-sampai" value="' + e(st.rkSampai) + '" min="' + e(s.periode_awal) + '" max="' + e(s.periode_akhir) + '"></label>' +
        '<button class="btn btn-garis" type="button" id="rk-ekspor"><span class="ms">download</span>Ekspor Excel</button>' +
        (ai && ai.siap ? '<button class="btn btn-navy" type="button" id="rk-laporan"><span class="ms">auto_awesome</span>Draf laporan (AI)</button>' : '') + '</div></section>' +
        '<div id="rk-isi"><div class="grid-kpi"><div class="skeleton" style="height:110px"></div><div class="skeleton" style="height:110px"></div><div class="skeleton" style="height:110px"></div><div class="skeleton" style="height:110px"></div></div><div class="skeleton" style="height:260px"></div></div>';
      pasangKepala();
      $('#rk-skp', el).onchange = function () { st.rkSkp = this.value; st.rkDari = ''; tabRekap(); };
      $('#rk-dari', el).onchange = function () { st.rkDari = this.value || s.periode_awal; muat(); };
      $('#rk-sampai', el).onchange = function () { st.rkSampai = this.value || s.periode_akhir; muat(); };
      var data = null;
      var muat = function () {
        api('ekin.rekap', { skp_id: s.id, dari: st.rkDari, sampai: st.rkSampai }).then(function (r) {
          var w = $('#rk-isi', el); if (!w || !aktif('rekap')) return;
          if (!r.ok) { w.innerHTML = A.kosong('error', r.message); return; }
          data = r.data; isiRekap(w, data);
        });
      };
      $('#rk-ekspor', el).onclick = function () {
        if (!data) return toast('Tunggu rekap selesai dimuat.', 'info');
        var b = this; A.sibuk(b, true);
        A.ekspor('Rekap-' + labelSkp(data.skp).replace(/[^\w.-]+/g, '-') + '-' + data.dari + '-sd-' + data.sampai, [
          { nama: 'Indikator', rows: data.indikator.map(function (k) { return { RHK: k.rhk, Aspek: k.aspek, Indikator: k.indikator, Target: k.target, Satuan: k.satuan, Realisasi: k.realisasi, 'Cara hitung': k.cara === 'bulan' ? 'bulan yang punya catatan' : 'jumlah kolom capaian', 'Persen': k.persen === null ? '' : k.persen, 'Catatan pendukung': k.catatan }; }) },
          { nama: 'Per bulan', rows: data.bulan.map(function (b2) { return { Bulan: R.bulanTahun(b2.bulan), 'Hari kerja (Sen–Jum)': b2.hariKerja, 'Hari terisi': b2.hariTerisi, Catatan: b2.catatan, 'Tanpa bukti': b2.tanpaBukti, 'Tanpa indikator': b2.tanpaIndikator }; }) },
          { nama: 'Catatan', rows: data.catatan.map(function (c) { return { Tanggal: c.tanggal, Kegiatan: c.kegiatan, 'Uraian / Output': c.output, Aspek: c.aspek, Indikator: c.indikator, Status: c.status_kerja, Capaian: c.capaian, 'Nama bukti': c.bukti_nama, 'Tautan bukti': c.bukti_url, Foto: c.foto, 'Tampil di situs': c.tampil }; }) }
        ]).then(function () { A.sibuk(b, false); toast('Rekap diunduh. Isinya memuat data privat — simpan baik-baik.'); }).catch(function (x) { A.sibuk(b, false); toast(x.message, 'galat'); });
      };
      if ($('#rk-laporan', el)) $('#rk-laporan', el).onclick = function () { modalLaporan(s); };
      muat();
    };
    var isiRekap = function (w, d) {
      if (d.belumMulai) { w.innerHTML = A.kosong('event_upcoming', 'Periode SKP ini belum dimulai (mulai ' + API.tgl(d.skp.periode_awal) + ').'); return; }
      var k = d.ringkas;
      w.innerHTML = '<div class="info-kotak" style="margin-bottom:16px"><span class="ms">info</span><span>Rekap ' + e(API.tgl(d.dari)) + ' – ' + e(API.tgl(d.sampai)) + '. Alat bantu pribadi: <b>realisasi resmi tetap diisi di e-Kinerja BKN</b>. Hari kerja = Senin–Jumat, belum dikurangi hari libur & cuti.</span></div>' +
        '<div class="grid-kpi">' + R.kpi('Catatan terkait', 'task_alt', A.angka(k.catatan), 'dalam rentang ini') +
        R.kpi('Hari kerja terisi', 'event_available', A.angka(k.hariTerisi) + '<small style="display:inline;font-size:15px;color:var(--abu)"> / ' + A.angka(k.hariKerja) + '</small>', k.hariKerja ? Math.round(k.hariTerisi / k.hariKerja * 100) + '% hari kerja' : '–') +
        R.kpi('Hari kerja kosong', 'event_busy', A.angka(k.hariKosong), 'belum ada catatan', k.hariKosong > 0) +
        R.kpi('Perlu dilengkapi', 'rule', A.angka(k.tanpaBukti + k.tanpaIndikator), k.tanpaBukti + ' tanpa bukti · ' + k.tanpaIndikator + ' tanpa indikator') + '</div>' +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">flag</span>Capaian per indikator</h2><p>Aspek Waktu: jumlah bulan yang punya catatan. Lainnya: jumlah kolom "capaian" yang Anda isi di catatan.</p></div></div>' +
        '<div class="tabel-wadah"><table class="tabel"><thead><tr><th>Aspek</th><th>Indikator</th><th>Target</th><th>Realisasi</th><th style="min-width:140px">Progres</th><th>Catatan</th></tr></thead><tbody>' +
        d.indikator.map(function (i) {
          var pr = i.persen === null ? null : Math.min(100, i.persen);
          return '<tr><td><span class="lencana biru">' + e(i.aspek) + '</span></td><td style="min-width:220px">' + e(i.indikator) + '<br><small style="color:var(--abu)">RHK: ' + e(i.rhk) + '</small></td><td style="white-space:nowrap">' + e(i.target + ' ' + (i.satuan || '')) + '</td>' +
            '<td style="white-space:nowrap"><b>' + e(String(i.realisasi).replace('.', ',')) + '</b> <small style="color:var(--abu)">' + (i.cara === 'bulan' ? 'bulan' : e(i.satuan || '')) + '</small></td>' +
            '<td>' + (pr === null ? '<small style="color:var(--abu)">target bukan angka</small>' : '<div class="progres"><i style="width:' + pr + '%"></i></div><small style="color:var(--abu)">' + i.persen + '%</small>') + '</td><td>' + A.angka(i.catatan) + '</td></tr>';
        }).join('') + '</tbody></table></div></section>' +
        '<div class="grid-2" style="margin-bottom:20px"><section class="panel"><div class="panel-kepala"><div><h2><span class="ms">calendar_month</span>Per bulan</h2></div></div><div class="tabel-wadah"><table class="tabel"><thead><tr><th>Bulan</th><th>Hari kerja</th><th>Terisi</th><th>Catatan</th><th>Tanpa bukti</th></tr></thead><tbody>' +
        d.bulan.slice().reverse().map(function (b) { return '<tr' + (b.hariTerisi ? '' : ' class="redup"') + '><td style="white-space:nowrap">' + e(R.bulanTahun(b.bulan)) + '</td><td>' + b.hariKerja + '</td><td>' + b.hariTerisi + '</td><td>' + b.catatan + '</td><td>' + (b.tanpaBukti ? '<span class="lencana oranye">' + b.tanpaBukti + '</span>' : '0') + '</td></tr>'; }).join('') + '</tbody></table></div></section>' +
        '<section class="panel"><div class="panel-kepala"><div><h2><span class="ms">event_busy</span>Hari kerja kosong terbaru</h2><p>' + (k.hariKosong ? 'Catat bila memang ada kegiatan. Jangan mengisi tanggal yang tidak ada kegiatannya.' : 'Semua hari kerja dalam rentang ini sudah punya catatan.') + '</p></div></div>' +
        (d.kosongTerakhir.length ? '<div class="ek-chip-daftar">' + d.kosongTerakhir.map(function (t) { return '<button type="button" class="ek-chip" data-catat="' + e(t) + '" title="Catat kegiatan tanggal ini"><span class="ms">add</span>' + e(API.tglHari(t)) + '</button>'; }).join('') + '</div>' : '') + '</section></div>' +
        (d.periksa.length || d.tanpaSkp.length ? '<section class="panel"><div class="panel-kepala"><div><h2><span class="ms">rule</span>Perlu dilengkapi</h2><p>Catatan terkait SKP ini yang belum punya indikator atau bukti' + (d.tanpaSkp.length ? ', serta catatan dalam rentang ini yang belum dikaitkan ke SKP mana pun' : '') + '.</p></div></div><div class="daftar-item">' +
          d.periksa.map(function (p) { return '<div class="item" data-ubahid="' + e(p.id) + '"><span class="badan"><b>' + e(p.kegiatan) + '</b><small>' + e(API.tglHari(p.tanggal)) + '</small></span><span class="ujung"><span class="lencana oranye">' + e(p.masalah) + '</span>' + R.tombolMini('data-ubahrk', 'edit', 'Lengkapi') + '</span></div>'; }).join('') +
          d.tanpaSkp.map(function (p) { return '<div class="item" data-ubahid="' + e(p.id) + '"><span class="badan"><b>' + e(p.kegiatan) + '</b><small>' + e(API.tglHari(p.tanggal)) + '</small></span><span class="ujung"><span class="lencana abu">tanpa SKP</span>' + R.tombolMini('data-ubahrk', 'edit', 'Kaitkan ke SKP') + '</span></div>'; }).join('') + '</div></section>' : '') +
        // v2.2.0: dokumen dinas yang terkait SKP ini pada rentang rekap (server lama tidak mengirim d.dokumen → panel tidak tampil)
        (d.dokumen ? '<section class="panel" style="margin-top:20px"><div class="panel-kepala"><div><h2><span class="ms">edit_document</span>Dokumen dinas</h2><p>' + (d.jumlahDokumen ? A.angka(d.jumlahDokumen) + ' dokumen terkait SKP ini bertanggal dalam rentang rekap.' : 'Belum ada dokumen terkait SKP ini pada rentang rekap.') + '</p></div>' +
          '<span style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-garis btn-kecil" type="button" data-rkdok="laporan"><span class="ms">summarize</span>Laporan dari rekap</button><button class="btn btn-utama btn-kecil" type="button" data-rkdok="narasi"><span class="ms">insights</span>Narasi capaian</button></span></div>' +
          (d.dokumen.length ? '<div class="daftar-item">' + d.dokumen.map(function (x) { return '<div class="item"><span class="badan"><b>' + e(x.judul || x.label) + '</b><small>' + e(x.label + ' · ' + API.tgl(x.tanggal) + (x.nomor ? ' · No. ' + x.nomor : '') + (x.jumlah_catatan ? ' · ' + x.jumlah_catatan + ' catatan' : '')) + '</small></span>' + (x.jumlah_bukti ? '<span class="ujung"><span class="lencana hijau">bukti ' + x.jumlah_bukti + ' catatan</span></span>' : '') + '</div>'; }).join('') + '</div>' : '') + '</section>' : '');
      var segar = function () { tabRekap(); };
      w.addEventListener('click', function (ev) {
        var dk = ev.target.closest('[data-rkdok]');
        if (dk) { st.dokAwal = { jenis: dk.getAttribute('data-rkdok'), skp_id: d.skp.id, dari: d.dari, sampai: d.sampai }; return bukaTab('dokumen'); }   // v2.2.0
        var c = ev.target.closest('[data-catat]');
        if (c) return formKinerja({ tanggal: c.getAttribute('data-catat') }, false, segar);
        var u = ev.target.closest('[data-ubahrk]');
        if (u) {
          var id = u.closest('[data-ubahid]').getAttribute('data-ubahid'), r = (A.S.cache.konten.Kinerja || []).filter(function (z) { return z.id === id; })[0];
          if (r) formKinerja(r, false, segar); else R.daftar('Kinerja', true).then(function (l) { var r2 = l.filter(function (z) { return z.id === id; })[0]; if (r2) formKinerja(r2, false, segar); });
        }
      });
    };
    var modalLaporan = function (s) {
      var hasil = '';
      A.modal({ judul: 'Draf laporan pengawasan (AI)', lebar: true, isi: '<div class="info-kotak kuning" style="margin-bottom:14px"><span class="ms">info</span><span>AI menyusun draf <b>hanya dari catatan yang sudah ada</b> pada rentang ini. Bagian yang datanya tidak ada ditandai <b>[lengkapi: …]</b>. Periksa, lengkapi, dan sesuaikan dengan format instansi sebelum dipakai. Tautan bukti & catatan pribadi tidak dikirim.</span></div>' +
        '<div class="grid-form">' + A.bidang({ k: 'lp_dari', label: 'Dari', tipe: 'date', nilai: st.rkDari, atribut: ' min="' + e(s.periode_awal) + '" max="' + e(s.periode_akhir) + '"' }) + A.bidang({ k: 'lp_sampai', label: 'Sampai', tipe: 'date', nilai: st.rkSampai, atribut: ' min="' + e(s.periode_awal) + '" max="' + e(s.periode_akhir) + '"' }) + '</div>' +
        '<p style="font-size:13px;color:var(--abu-2);margin-top:8px">SKP: <b>' + e(s.nama) + '</b></p><div id="lp-hasil"></div>',
        tombol: [{ teks: 'Tutup' }, { teks: '<span class="ms">auto_awesome</span>Buat draf', kelas: 'btn-utama', aksi: function (m, b) {
          var dari = $('[name=lp_dari]', m.isi).value, sampai = $('[name=lp_sampai]', m.isi).value, w = $('#lp-hasil', m.isi);
          A.sibuk(b, true, 'Menyusun…'); w.innerHTML = '<div class="skeleton" style="height:160px;margin-top:14px"></div>';
          api('ai.bantu', { jenis: 'laporan', skp_id: s.id, dari: dari, sampai: sampai }, { timeout: 180000 }).then(function (r) {
            A.sibuk(b, false);
            if (!r.ok) { w.innerHTML = '<div class="info-kotak merah" style="margin-top:14px"><span class="ms">error</span><span data-p></span></div>'; $('[data-p]', w).textContent = r.message; return; }
            hasil = r.data.teks;
            w.innerHTML = '<div class="bidang" style="margin-top:14px"><label for="lp-teks">Draf (bisa diedit di sini) · ' + e(r.data.jumlah + ' catatan · ' + r.data.penyedia + ' · ' + r.data.model + (r.data.failover ? ' (' + r.data.failover + ')' : '')) + '</label><textarea id="lp-teks" style="min-height:360px;font-size:14px;line-height:1.6"></textarea>' +
              (r.data.terpotong ? '<span class="bantu" style="color:var(--merah)">Jawaban terpotong karena terlalu panjang. Persempit rentang tanggal lalu buat ulang.</span>' : '<span class="bantu">Pemakaian AI hari ini: ' + r.data.pakai + '/' + r.data.batas + '</span>') + '</div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn btn-garis btn-kecil" type="button" id="lp-salin"><span class="ms">content_copy</span>Salin</button><button class="btn btn-garis btn-kecil" type="button" id="lp-unduh"><span class="ms">download</span>Unduh .txt</button></div>';
            $('#lp-teks', w).value = hasil;
            $('#lp-salin', w).onclick = function () { salinTeks($('#lp-teks', w).value, 'Draf laporan disalin.'); };
            $('#lp-unduh', w).onclick = function () { unduhTeks('Draf-Laporan-Pengawasan-' + dari + '-sd-' + sampai + '.txt', $('#lp-teks', w).value); };
          });
          return false;
        } }] });
    };

    /* ---------------- 3. KELOLA SKP ---------------- */
    var tabSkp = function () {
      var list = A.S.cache.skp || [];
      el.innerHTML = kepala() + (A.S.cache.skpGalat === 'setup' ? '' :
        '<div class="info-kotak" style="margin-bottom:20px"><span class="ms">info</span><span>Ada SKP baru (SK baru, Plt. baru, atau tahun baru)? Pakai <b>Salin</b> pada SKP lama lalu ubah periodenya. Catatan lama tetap terhubung ke SKP lamanya. NIP dan data pejabat penilai sengaja tidak disimpan di sini.</span></div>' +
        (list.length ? list.map(kartuSkp).join('') : A.kosong('assignment', 'Belum ada SKP.', '<button class="btn btn-utama" type="button" id="b-skp-kosong"><span class="ms">add</span>Tambah SKP</button>')));
      pasangKepala();
      var tambah = function () { formSkp({}, 'Tambah SKP'); };
      if ($('#b-tambah-skp', el)) $('#b-tambah-skp', el).onclick = tambah;
      if ($('#b-skp-kosong', el)) $('#b-skp-kosong', el).onclick = tambah;
      $$('[data-skp-aksi]', el).forEach(function (b) {
        b.onclick = function () {
          var id = b.closest('[data-skpid]').getAttribute('data-skpid'), s = list.filter(function (z) { return z.id === id; })[0], a = b.getAttribute('data-skp-aksi');
          if (!s) return;
          if (a === 'ubah') formSkp(s, 'Ubah SKP');
          if (a === 'salin') {
            var c = JSON.parse(JSON.stringify(s));
            delete c.id; c.nama = String(s.nama || '') + ' (salinan)'; c.status = 'Aktif';
            c.rhk.forEach(function (r) { delete r.id; r.indikator.forEach(function (k) { delete k.id; k.jumlah_catatan = 0; }); });
            formSkp(c, 'Salin SKP');
          }
          if (a === 'status') {
            var ke = s.status === 'Arsip' ? 'Aktif' : 'Arsip';
            A.sibuk(b, true);
            api('skp.status', { id: s.id, status: ke }).then(function (r) { A.sibuk(b, false); toast(r.message, r.ok ? '' : 'galat'); if (r.ok) muatSkp(true).then(function () { if (aktif('skp')) tabSkp(); }); });
          }
          if (a === 'hapus') A.konfirmasi('Hapus SKP?', '"' + s.nama + '" beserta RHK & indikatornya akan dihapus permanen.', 'Hapus', true).then(function (ya) {
            if (!ya) return;
            api('skp.hapus', { id: s.id }).then(function (r) { toast(r.message, r.ok ? '' : 'galat'); if (r.ok) muatSkp(true).then(function () { if (aktif('skp')) tabSkp(); }); });
          });
        };
      });
    };
    var kartuSkp = function (s) {
      var arsip = s.status === 'Arsip', hari = API.hariIniYmd(), berjalan = hari >= s.periode_awal && hari <= s.periode_akhir;
      return '<section class="panel ek-skp-kartu' + (arsip ? ' arsip' : '') + '" data-skpid="' + e(s.id) + '" style="margin-bottom:16px"><div class="panel-kepala"><div><h2>' + e(s.nama) + '</h2><p>' + e(periodeTeks(s) + ' · ' + s.jabatan + (s.unit_kerja ? ' · ' + s.unit_kerja : '')) + '</p></div>' +
        '<span style="display:flex;gap:6px;flex-wrap:wrap"><span class="lencana ' + (arsip ? 'abu' : 'hijau') + '">' + (arsip ? 'Arsip' : 'Aktif') + '</span>' + (berjalan && !arsip ? '<span class="lencana biru">Periode berjalan</span>' : '') + '<span class="lencana abu">' + e(s.pendekatan) + '</span></span></div>' +
        (s.catatan ? '<p class="ek-skp-catatan">' + e(s.catatan) + '</p>' : '') +
        s.rhk.map(function (r) {
          return '<div class="ek-rhk"><small>RHK ' + e(r.jenis) + (r.rhk_pimpinan ? ' · intervensi: ' + e(r.rhk_pimpinan) : '') + '</small><b>' + e(r.rhk) + '</b><div class="ek-iki-daftar">' +
            r.indikator.map(function (k) { return '<div class="ek-iki"><span class="lencana biru">' + e(k.aspek) + '</span><span class="ek-iki-teks">' + e(k.indikator) + '<small>Target ' + e(k.target + ' ' + (k.satuan || '')) + ' · ' + A.angka(k.jumlah_catatan || 0) + ' catatan</small></span></div>'; }).join('') + '</div></div>';
        }).join('') +
        '<div class="ek-skp-kaki"><small>' + A.angka(s.jumlah_catatan || 0) + ' catatan terhubung</small><span style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="btn btn-garis btn-kecil" type="button" data-skp-aksi="ubah"><span class="ms">edit</span>Ubah</button><button class="btn btn-garis btn-kecil" type="button" data-skp-aksi="salin"><span class="ms">content_copy</span>Salin</button>' +
        '<button class="btn btn-garis btn-kecil" type="button" data-skp-aksi="status"><span class="ms">' + (arsip ? 'unarchive' : 'archive') + '</span>' + (arsip ? 'Aktifkan' : 'Arsipkan') + '</button>' +
        '<button class="btn btn-teks btn-kecil" type="button" data-skp-aksi="hapus"' + (s.jumlah_catatan ? ' disabled title="Dipakai catatan — arsipkan saja"' : '') + ' style="color:var(--merah)"><span class="ms">delete</span>Hapus</button></span></div></section>';
    };
    var formSkp = function (x, judul) {
      var model = JSON.parse(JSON.stringify(x || {}));
      if (!model.rhk || !model.rhk.length) model.rhk = [{ jenis: 'Utama', rhk_pimpinan: '', rhk: '', indikator: [{ aspek: 'Kuantitas', indikator: '', target: '', satuan: '' }] }];
      var b = A.bidang;
      A.modal({ judul: judul, lebar: true, isi: '<form id="f-skp" novalidate><div class="grid-form">' +
        b({ k: 'jabatan', label: 'Jabatan', nilai: model.jabatan, wajib: true, maks: 150, penuh: true, placeholder: 'mis. Kepala Seksi Kepelabuhanan dan Kebandarudaraan' }) +
        b({ k: 'unit_kerja', label: 'Unit kerja', nilai: model.unit_kerja, maks: 150, penuh: true }) +
        b({ k: 'periode_awal', label: 'Awal periode', tipe: 'date', nilai: model.periode_awal, wajib: true }) + b({ k: 'periode_akhir', label: 'Akhir periode', tipe: 'date', nilai: model.periode_akhir, wajib: true }) +
        b({ k: 'pendekatan', label: 'Pendekatan', tipe: 'select', nilai: model.pendekatan || 'Kuantitatif', opsi: ['Kuantitatif', 'Kualitatif'] }) + b({ k: 'status', label: 'Status', tipe: 'select', nilai: model.status || 'Aktif', opsi: ['Aktif', 'Arsip'] }) +
        b({ k: 'nama', label: 'Nama singkat (opsional)', nilai: model.nama, maks: 120, penuh: true, bantu: 'Kosongkan untuk dibuat otomatis: "SKP <tahun> · <jabatan>".' }) +
        b({ k: 'catatan', label: 'Catatan', tipe: 'textarea', nilai: model.catatan, maks: 500, penuh: true, baris: 2 }) + '</div>' +
        '<div class="bagian-form" style="margin-top:20px"><h3><span class="ms">flag</span>Rencana Hasil Kerja &amp; indikator</h3><div class="bidang"><input type="hidden" name="rhk"><span class="galat"></span></div><div id="skp-rhk"></div>' +
        '<button class="btn btn-garis btn-kecil" type="button" id="tambah-rhk"><span class="ms">add</span>Tambah RHK</button></div></form>',
        tombol: [{ teks: 'Batal' }, { teks: '<span class="ms">save</span>Simpan SKP', kelas: 'btn-utama', aksi: function (m) {
          var fm = $('#f-skp', m.isi); baca(fm);
          var v = A.ambil(fm), kirim = { id: model.id || '', nama: v.nama, jabatan: v.jabatan, unit_kerja: v.unit_kerja, periode_awal: v.periode_awal, periode_akhir: v.periode_akhir, pendekatan: v.pendekatan, status: v.status, catatan: v.catatan,
            rhk: model.rhk.map(function (r) { return { id: r.id || '', jenis: r.jenis, rhk_pimpinan: r.rhk_pimpinan, rhk: r.rhk, indikator: r.indikator.map(function (k) { return { id: k.id || '', aspek: k.aspek, indikator: k.indikator, target: k.target, satuan: k.satuan }; }) }; }) };
          return api('skp.simpan', { skp: kirim }).then(function (r) {
            if (!r.ok) { A.tandaiGalat(fm, r.data && r.data.galat); toast(r.data && r.data.galat && r.data.galat.rhk ? r.data.galat.rhk : r.message, 'galat'); return false; }
            A.S.cache.skp = r.data.skp; A.S.cache.skpKotor = false; toast(r.message);
            if (aktif('skp')) tabSkp();
          });
        } }],
        saatBuka: function (m) {
          var fm = $('#f-skp', m.isi), wadah = $('#skp-rhk', m.isi);
          var gambarRhk = function () {
            wadah.innerHTML = model.rhk.map(function (r, i) {
              var jr = 'rhk.' + i + '.';
              return '<div class="rhk-blok" data-i="' + i + '"><div class="rhk-kepala"><b>RHK ' + (i + 1) + '</b>' + (model.rhk.length > 1 ? '<button class="btn btn-teks btn-kecil" type="button" data-aksi="hapus-rhk" data-i="' + i + '"' + (r.indikator.some(function (k) { return k.jumlah_catatan; }) ? ' disabled title="Indikatornya dipakai catatan"' : '') + ' style="color:var(--merah)"><span class="ms">delete</span>Hapus RHK</button>' : '') + '</div>' +
                '<div class="grid-form">' + b({ k: jr + 'jenis', label: 'Jenis', tipe: 'select', nilai: r.jenis || 'Utama', opsi: ['Utama', 'Tambahan'] }) +
                b({ k: jr + 'rhk_pimpinan', label: 'RHK pimpinan yang diintervensi', nilai: r.rhk_pimpinan, maks: 300 }) +
                b({ k: jr + 'rhk', label: 'Rencana hasil kerja', tipe: 'textarea', nilai: r.rhk, wajib: true, maks: 300, penuh: true, baris: 2 }) + '</div>' +
                '<div class="iki-daftar">' + r.indikator.map(function (k, j) {
                  var jk = jr + 'indikator.' + j + '.';
                  return '<div class="iki-baris">' + b({ k: jk + 'aspek', label: 'Aspek', tipe: 'select', nilai: k.aspek || 'Kuantitas', opsi: ASPEK }) + b({ k: jk + 'indikator', label: 'Indikator kinerja individu', nilai: k.indikator, wajib: true, maks: 300 }) +
                    b({ k: jk + 'target', label: 'Target', nilai: k.target, maks: 30, atribut: ' inputmode="decimal"' }) + b({ k: jk + 'satuan', label: 'Satuan', nilai: k.satuan, maks: 40, placeholder: 'Laporan' }) +
                    '<button class="btn btn-ikon mini merah" type="button" data-aksi="hapus-iki" data-i="' + i + '" data-j="' + j + '" aria-label="Hapus indikator"' + (k.jumlah_catatan ? ' disabled title="Dipakai ' + k.jumlah_catatan + ' catatan — tidak bisa dihapus"' : r.indikator.length < 2 ? ' disabled title="Minimal satu indikator"' : '') + '><span class="ms">delete</span></button>' +
                    (k.jumlah_catatan ? '<small class="iki-dipakai">dipakai ' + k.jumlah_catatan + ' catatan</small>' : '') + '</div>';
                }).join('') + '</div><button class="btn btn-teks btn-kecil" type="button" data-aksi="tambah-iki" data-i="' + i + '"><span class="ms">add</span>Tambah indikator</button></div>';
            }).join('');
          };
          wadah.addEventListener('click', function (ev) {
            var t = ev.target.closest('[data-aksi]'); if (!t || t.disabled) return;
            baca(fm);
            var i = +t.getAttribute('data-i'), a = t.getAttribute('data-aksi');
            if (a === 'tambah-iki') model.rhk[i].indikator.push({ aspek: 'Kuantitas', indikator: '', target: '', satuan: '' });
            if (a === 'hapus-iki') model.rhk[i].indikator.splice(+t.getAttribute('data-j'), 1);
            if (a === 'hapus-rhk') model.rhk.splice(i, 1);
            gambarRhk();
          });
          $('#tambah-rhk', m.isi).onclick = function () { baca(fm); model.rhk.push({ jenis: 'Utama', rhk_pimpinan: '', rhk: '', indikator: [{ aspek: 'Kuantitas', indikator: '', target: '', satuan: '' }] }); gambarRhk(); };
          gambarRhk();
        } });
      /** isi formulir → model (ID & jumlah_catatan tetap dari model) */
      function baca(fm) {
        var nilai = function (n) { var x2 = fm.querySelector('[name="' + n + '"]'); return x2 ? x2.value : ''; };
        model.rhk = model.rhk.map(function (r, i) {
          var jr = 'rhk.' + i + '.';
          return { id: r.id, jenis: nilai(jr + 'jenis') || r.jenis, rhk_pimpinan: nilai(jr + 'rhk_pimpinan'), rhk: nilai(jr + 'rhk'),
            indikator: r.indikator.map(function (k, j) { var jk = jr + 'indikator.' + j + '.'; return { id: k.id, jumlah_catatan: k.jumlah_catatan, aspek: nilai(jk + 'aspek') || k.aspek, indikator: nilai(jk + 'indikator'), target: nilai(jk + 'target'), satuan: nilai(jk + 'satuan') }; }) };
        });
      }
    };

    /* ---------------- 4. ASISTEN AI ---------------- */
    function statusAi(ai) {
      var u = ai.urutan || [];
      return 'Pemakaian hari ini: <b>' + ai.pakai + '/' + ai.batas + '</b>' +
        (ai.siap ? ' · <span style="color:var(--hijau)">siap dipakai</span> — ' + e(u.map(function (x) { return x.penyedia; }).join(' → ')) :
          ai.aktif ? ' · <span style="color:var(--merah)">belum ada penyedia aktif yang punya kunci API</span>' : ' · nonaktif');
    }
    var tabAi = function (ai) {
      if (!ai) { el.innerHTML = kepala() + (A.S.cache.skpGalat === 'setup' ? '' : A.kosong('error', 'Status asisten AI tidak bisa dimuat.')); pasangKepala(); return; }
      var b = A.bidang;
      el.innerHTML = kepala() +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">tune</span>Pengaturan</h2><p id="ai-status">' + statusAi(ai) + '</p></div></div>' +
        '<form id="f-ai" novalidate><div class="grid-form">' +
        b({ k: 'AI_AKTIF', label: 'Aktifkan asisten AI', tipe: 'saklar', nilai: ai.aktif, penuh: true, bantu: 'Berlaku untuk semua fitur AI: "Rapikan dengan AI" (formulir catatan), "Draf laporan" (Rekap SKP), asisten Dokumen Dinas, dan "Isi otomatis dari PDF" di menu Sertifikat. Bekerja bila aktif dan minimal satu penyedia di bawah sudah punya kunci API (PDF sertifikat hasil pindai butuh model bertanda 📷).' }) +
        b({ k: 'AI_BATAS_HARIAN', label: 'Batas pemakaian per hari', tipe: 'number', nilai: ai.batas, atribut: ' min="1" max="500"', bantu: 'Dipakai bersama semua fitur AI. Setiap tombol AI yang ditekan dan setiap sertifikat yang dibaca AI dihitung 1 (failover ke penyedia cadangan tidak dihitung lagi). Tombol Uji per penyedia tidak dihitung.' }) +
        '</div><div class="ek-aksi-kanan"><button class="btn btn-garis" type="button" id="ai-tes" title="Kirim 1 permintaan kecil lewat urutan failover (dihitung 1 pemakaian)"><span class="ms">network_check</span>Uji urutan</button><button class="btn btn-utama" type="submit"><span class="ms">save</span>Simpan</button></div></form></section>' +
        '<section class="panel" style="margin-bottom:20px"><div class="panel-kepala"><div><h2><span class="ms">hub</span>Penyedia AI &amp; model</h2><p>Penyedia teratas yang aktif dan punya kunci dipakai lebih dulu; bila gagal atau kuotanya habis, otomatis pindah ke berikutnya. Cukup isi kunci penyedia yang Anda pakai.</p></div></div>' +
        (ai.adaTabel === false ? '<div class="info-kotak kuning"><span class="ms">build</span><span>Sheet <b>Pengaturan_AI</b> belum ada. Jalankan <b>setupAppEnvironment</b> sekali lagi di editor Apps Script, lalu buka tab ini lagi.</span></div>' : '<div id="ai-penyedia"></div>') + '</section>' +
        '<div class="info-kotak"><span class="ms">privacy_tip</span><span><b>Yang dikirim ke penyedia AI:</b> teks catatan kasar yang Anda ketik + daftar indikator SKP (Rapikan), atau kegiatan & uraian catatan pada rentang laporan (Draf laporan). Email, tautan, NIP, NIK, dan nomor telepon disamarkan otomatis; tautan bukti dan catatan pribadi tidak pernah dikirim. AI tidak pernah membuat atau menyimpan catatan sendiri. Paket gratis sebagian penyedia dapat memakai data untuk melatih model — cek kebijakan datanya.</span></div>';
      pasangKepala();
      var fm = $('#f-ai', el);
      var segarStatus = function () { return muatAi(true).then(function (x) { var p = $('#ai-status', el); if (x && p && aktif('ai')) p.innerHTML = statusAi(x); return x; }); };
      fm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var v = A.ambil(fm), btn = $('button[type=submit]', fm);
        A.sibuk(btn, true, 'Menyimpan…');
        api('pengaturan.simpan', { nilai: { AI_AKTIF: v.AI_AKTIF ? 'YA' : 'TIDAK', AI_BATAS_HARIAN: String(v.AI_BATAS_HARIAN || '').trim() } }).then(function (r) {
          A.sibuk(btn, false);
          if (!r.ok) { A.tandaiGalat(fm, r.data && r.data.galat); return toast(r.message, 'galat'); }
          if (A.S.cache.pengaturan) Object.assign(A.S.cache.pengaturan.nilai, r.data || {});
          toast(r.message); segarStatus();
        });
      });
      $('#ai-tes', el).onclick = function () {
        var btn = this; A.sibuk(btn, true, 'Menguji…');
        api('ai.tes', {}, { timeout: 90000 }).then(function (r) { A.sibuk(btn, false); toast(r.message, r.ok ? '' : 'galat'); segarStatus(); });
      };
      var wadah = $('#ai-penyedia', el);
      if (!wadah) return;
      if (!window.AiSetup) { wadah.innerHTML = A.kosong('error', 'Komponen Penyedia AI (assets/ai-setup.js) belum termuat. Muat ulang halaman (Ctrl+F5).'); return; }
      var teks = function (html) { var d = document.createElement('div'); d.innerHTML = String(html || ''); return d.textContent; };
      var ms = function (n) { return '<span class="ms">' + n + '</span>'; };
      window.AiSetup.pasang(wadah, {
        // amplop aplikasi {ok} → amplop komponen {success}. Pemanggilan ke API penyedia diberi waktu lebih panjang.
        api: function (aksi, data) {
          return api(aksi, data, { timeout: aksi === 'ai.uji' || aksi === 'ai.model' ? 90000 : 45000 })
            .then(function (r) { return { success: !!(r && r.ok), data: r && r.data, message: (r && r.message) || '' }; });
        },
        toast: function (pesan, jenis) { toast(pesan, jenis === 'bad' ? 'galat' : jenis === 'warn' ? 'info' : ''); },
        konfirmasi: function (html, op) { op = op || {}; return A.konfirmasi(op.judul || 'Konfirmasi', teks(html), op.ok || 'Ya, lanjutkan', !!op.bahaya); },
        panel: function (x) { var d = A.laci({ judul: x.judul, isi: x.isi, kaki: x.kaki }); d.el.classList.add('ais-vars'); return { el: d.el, tutup: d.tutup }; },
        ikon: function (n) {
          return { naik: ms('arrow_upward'), turun: ms('arrow_downward'), uji: ms('network_check'), ubah: ms('edit'), hapus: ms('delete'),
            tambah: ms('add'), muat: ms('refresh'), tautan: ms('open_in_new'), info: ms('info') }[n] || '';
        },
        saatBerubah: function () { segarStatus(); }
      });
    };

    /* ---------------- 5. DOKUMEN DINAS (v2.2.0, assets/admin-dokumen.js) ---------------- */
    var tabDokumen = function () {
      el.innerHTML = kepala() + '<div id="ek-dok"></div>';
      pasangKepala();
      var wadah = $('#ek-dok', el);
      if (!A.dokumen) { wadah.innerHTML = A.kosong('error', 'Komponen Dokumen Dinas (assets/admin-dokumen.js) belum termuat. Muat ulang halaman (Ctrl+F5).'); return; }
      var awal = st.dokAwal; st.dokAwal = null;
      A.dokumen.render(wadah, { aktif: function () { return aktif('dokumen'); }, skp: A.S.cache.skp || [], catatan: A.S.cache.konten.Kinerja || [], awal: awal,
        segarCatatan: function () { A.S.cache.skpKotor = true; R.daftar('Kinerja', true).catch(function () {}); },
        bukaAsistenAi: function () { bukaTab('ai'); } });   // v2.2.1: tombol di status "mode template" → tab Asisten AI
    };

    /* ---------------- muat awal ---------------- */
    Promise.all([R.daftar('Kinerja'), muatSkp(), muatAi(), muatPengaturan()]).then(function () {
      if (!aktif()) return;
      gambar();
      if (param && param[0] === 'baru') formKinerja({}, false, gambar);
    }).catch(function (x) { R.galatModul(el, x); });
  } };
  /** v2.0.0 (gas-scale-turbo2): data menu ini diambil lebih dulu saat browser senggang / kursor mendekat → 1 panggilan gabungan */
  A.MODUL.kinerja.pramuat = function () { return Promise.all([R.daftar('Kinerja'), muatSkp(), muatAi(), muatPengaturan()]); };
})();
