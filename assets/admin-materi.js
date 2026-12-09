/*
 * admin-materi.js — v2.5.0 (nama berawalan admin- agar tidak disimpan service worker situs publik)
 * Mengambil TEKS dari berkas materi webinar di browser admin, tanpa server:
 *   PDF (pdf.js), Word .docx, PowerPoint .pptx (berkas ZIP berisi XML), teks .txt / .md.
 * Teks inilah yang disimpan ke server (berkas .txt privat) dan dibaca asisten AI untuk menulis laporan webinar.
 *
 * API (window.MateriBaca):
 *   baca(file)          → Promise<{ teks, sumber:'pdf'|'docx'|'pptx'|'txt', mime, halaman, kata }>
 *                         gagal → Error dengan pesan yang bisa langsung ditampilkan
 *   jenisDari(nama,mime)→ 'pdf' | 'docx' | 'pptx' | 'txt' | 'lama' (.doc/.ppt) | ''
 *   teksDocx(bytes) / teksPptx(bytes) / bukaZip(bytes) → dipakai uji
 * Batas: berkas ≤ 50 MB, PDF ≤ 300 halaman, PowerPoint ≤ 300 slide. ZIP64 tidak didukung (berkas Office biasa bukan ZIP64).
 * Unzip memakai DecompressionStream('deflate-raw') bawaan browser (Chrome/Edge 80+, Firefox 113+, Safari 16.4+).
 */
(function (akar, buat) {
  if (typeof module === 'object' && module.exports) module.exports = buat();
  else akar.MateriBaca = buat();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAKS_BYTE = 50 * 1024 * 1024, MAKS_HAL = 300;
  var MIME = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain'
  };

  function galat(pesan) { return new Error(pesan); }
  function jenisDari(nama, mime) {
    var n = String(nama || '').toLowerCase(), m = String(mime || '').toLowerCase();
    if (/\.pdf$/.test(n) || m === MIME.pdf) return 'pdf';
    if (/\.docx$/.test(n) || m === MIME.docx) return 'docx';
    if (/\.pptx$/.test(n) || m === MIME.pptx) return 'pptx';
    if (/\.(txt|md|markdown)$/.test(n) || /^text\/(plain|markdown)$/.test(m)) return 'txt';
    if (/\.(doc|ppt|pps|ppsx|odt|odp|rtf|key|pages)$/.test(n)) return 'lama';
    return '';
  }

  /* ------------------------------ ZIP ------------------------------ */
  function u16(b, i) { return b[i] | (b[i + 1] << 8); }
  function u32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0; }
  /** bytes (Uint8Array) → { nama: { metode, ukuran, mulai, panjang } } dari direktori pusat ZIP */
  function bukaZip(b) {
    var i = b.length - 22, batas = Math.max(0, b.length - 65557);
    while (i >= batas && u32(b, i) !== 0x06054b50) i--;
    if (i < batas) throw galat('Berkas bukan dokumen Office yang valid (struktur ZIP tidak ditemukan). Simpan ulang berkasnya, atau ubah ke PDF.');
    var n = u16(b, i + 10), p = u32(b, i + 16), isi = {};
    for (var k = 0; k < n; k++) {
      if (u32(b, p) !== 0x02014b50) throw galat('Struktur berkas Office rusak. Simpan ulang berkasnya, atau ubah ke PDF.');
      var metode = u16(b, p + 10), kecil = u32(b, p + 20), besar = u32(b, p + 24), ln = u16(b, p + 28), le = u16(b, p + 30), lk = u16(b, p + 32), off = u32(b, p + 42);
      var nama = '';
      for (var j = 0; j < ln; j++) nama += String.fromCharCode(b[p + 46 + j]);
      if (u32(b, off) === 0x04034b50) isi[nama] = { metode: metode, ukuran: besar, mulai: off + 30 + u16(b, off + 26) + u16(b, off + 28), panjang: kecil };
      p += 46 + ln + le + lk;
    }
    return isi;
  }
  function inflate(data) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(galat('Browser ini belum bisa membuka berkas Word/PowerPoint. Pakai Chrome atau Edge terbaru, atau ubah berkasnya ke PDF.'));
    var aliran = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(aliran).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }
  /** teks satu berkas di dalam ZIP (UTF-8) */
  function ambilZip(b, peta, nama) {
    var e = peta[nama];
    if (!e) return Promise.resolve(null);
    var data = b.subarray(e.mulai, e.mulai + e.panjang);
    var jadi = e.metode === 0 ? Promise.resolve(data) : e.metode === 8 ? inflate(data) : Promise.reject(galat('Metode kompresi berkas tidak didukung. Ubah berkasnya ke PDF.'));
    return jadi.then(function (u) { return new TextDecoder('utf-8').decode(u); });
  }

  /* ------------------------------ XML → teks ------------------------------ */
  var ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function entitas(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (m, k) {
      if (k[0] === '#') { var c = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); try { return String.fromCodePoint(c); } catch (z) { return ''; } }
      return ENT[k.toLowerCase()] || m;
    });
  }
  /** paragraf XML Office → baris teks. pfx = 'w' (Word) atau 'a' (DrawingML/PowerPoint) */
  function paragrafXml(xml, pfx) {
    var akhir = '</' + pfx + ':p>', out = [];
    String(xml).split(akhir).forEach(function (bag) {
      var re = new RegExp('<' + pfx + ':t(?:\\s[^>]*)?>([\\s\\S]*?)</' + pfx + ':t>|<' + pfx + ':tab\\s*/>|<' + pfx + ':br\\s*/>|<' + pfx + ':cr\\s*/>', 'g'), m, s = '';
      while ((m = re.exec(bag))) {
        if (m[1] !== undefined) s += entitas(m[1]);
        else if (/tab/.test(m[0])) s += '\t';
        else s += '\n';
      }
      s = s.replace(/[ \t]+/g, ' ').trim();
      if (s) out.push(s);
    });
    return out;
  }
  function teksDocx(b) {
    var peta = bukaZip(b);
    if (!peta['word/document.xml']) return Promise.reject(galat('Berkas Word tidak memuat isi dokumen (word/document.xml).'));
    var bagian = ['word/document.xml'].concat(Object.keys(peta).filter(function (n) { return /^word\/(footnotes|endnotes)\.xml$/.test(n); }));
    return Promise.all(bagian.map(function (n) { return ambilZip(b, peta, n); })).then(function (xs) {
      var baris = paragrafXml(xs[0], 'w'), catatan = [];
      xs.slice(1).forEach(function (x) { catatan = catatan.concat(paragrafXml(x || '', 'w')); });
      return { teks: baris.join('\n') + (catatan.length ? '\n\nCatatan kaki:\n' + catatan.join('\n') : ''), halaman: 0 };
    });
  }
  function teksPptx(b) {
    var peta = bukaZip(b), nomor = function (n) { return +(String(n).match(/(\d+)\.xml$/) || [0, 0])[1]; };
    var slide = Object.keys(peta).filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/.test(n); }).sort(function (x, y) { return nomor(x) - nomor(y); });
    if (!slide.length) return Promise.reject(galat('Berkas PowerPoint tidak memuat slide.'));
    var pakai = slide.slice(0, MAKS_HAL);
    return Promise.all(pakai.map(function (n) {
      var rel = n.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
      return Promise.all([ambilZip(b, peta, n), ambilZip(b, peta, rel)]).then(function (x) {
        var catatanNama = x[1] ? (String(x[1]).match(/Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/) || [])[1] : '';
        return (catatanNama ? ambilZip(b, peta, 'ppt/notesSlides/' + catatanNama) : Promise.resolve(null)).then(function (cat) {
          var isi = paragrafXml(x[0], 'a');
          var nt = cat ? paragrafXml(cat, 'a').filter(function (s) { return !/^\d+$/.test(s); }) : [];
          return { isi: isi, catatan: nt };
        });
      });
    })).then(function (hasil) {
      var bag = [];
      hasil.forEach(function (h, i) {
        if (!h.isi.length && !h.catatan.length) return;
        bag.push('[Slide ' + nomor(pakai[i]) + ']\n' + h.isi.join('\n') + (h.catatan.length ? '\nCatatan pembicara: ' + h.catatan.join(' ') : ''));
      });
      if (slide.length > MAKS_HAL) bag.push('[… ' + (slide.length - MAKS_HAL) + ' slide berikutnya tidak dibaca]');
      return { teks: bag.join('\n\n'), halaman: slide.length };
    });
  }

  /* ------------------------------ PDF ------------------------------ */
  var pdfSiap = null;
  function muatPdf() {
    var A = typeof window !== 'undefined' ? window.API : null;
    if (typeof window !== 'undefined' && window.pdfjsLib) { if (A && A.LIB) window.pdfjsLib.GlobalWorkerOptions.workerSrc = A.LIB.pdfjsWorker; return Promise.resolve(window.pdfjsLib); }
    if (!A || !A.muatSkrip) return Promise.reject(galat('Pustaka PDF tidak tersedia.'));
    if (!pdfSiap) pdfSiap = A.muatSkrip(A.LIB.pdfjs).then(function () {
      if (!window.pdfjsLib) throw galat('pdf.js tidak tersedia.');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = A.LIB.pdfjsWorker;
      return window.pdfjsLib;
    }).catch(function (x) { pdfSiap = null; throw galat('Pustaka PDF gagal dimuat (periksa koneksi): ' + x.message); });
    return pdfSiap;
  }
  function susunHalaman(items) {
    if (typeof window !== 'undefined' && window.SertBaca && window.SertBaca.susunTeks) return window.SertBaca.susunTeks([items]);
    return (items || []).map(function (it) { return it.str + (it.hasEOL ? '\n' : ''); }).join('');
  }
  function rapikan(t) { return typeof window !== 'undefined' && window.SertBaca && window.SertBaca.rapikan ? window.SertBaca.rapikan(t) : t; }
  function teksPdf(b) {
    return muatPdf().then(function (lib) { return lib.getDocument({ data: b, isEvalSupported: false }).promise; }).then(function (doc) {
      var n = Math.min(MAKS_HAL, doc.numPages), bag = [], urut = Promise.resolve();
      for (var i = 1; i <= n; i++) (function (k) {
        urut = urut.then(function () { return doc.getPage(k); }).then(function (pg) { return pg.getTextContent(); }).then(function (tc) {
          var t = rapikan(susunHalaman(tc.items)).trim();
          if (t) bag.push('[Halaman ' + k + ']\n' + t);
        });
      })(i);
      return urut.then(function () {
        var total = doc.numPages;
        try { doc.destroy(); } catch (z) { }
        if (total > MAKS_HAL) bag.push('[… ' + (total - MAKS_HAL) + ' halaman berikutnya tidak dibaca]');
        return { teks: bag.join('\n\n'), halaman: total };
      });
    }, function (x) {
      if (x && /password/i.test(x.name + ' ' + x.message)) throw galat('PDF ini dikunci kata sandi. Buka kuncinya dulu, atau tempel teksnya.');
      throw x && /Pustaka PDF|pdf\.js/.test(x.message) ? x : galat('PDF tidak bisa dibuka: ' + (x && x.message ? x.message : 'berkas rusak') + '.');
    });
  }

  /* ------------------------------ PINTU ------------------------------ */
  function bytesDari(file) {
    if (file.arrayBuffer) return file.arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
    return new Promise(function (ok, gagal) {
      var fr = new FileReader();
      fr.onload = function () { ok(new Uint8Array(fr.result)); };
      fr.onerror = function () { gagal(galat('Berkas tidak bisa dibaca.')); };
      fr.readAsArrayBuffer(file);
    });
  }
  function baca(file) {
    var jenis = jenisDari(file && file.name, file && file.type);
    if (jenis === 'lama') return Promise.reject(galat('Format lama (.doc/.ppt/dll.) belum bisa dibaca. Simpan dulu sebagai PDF, .docx, atau .pptx.'));
    if (!jenis) return Promise.reject(galat('Jenis berkas tidak didukung. Gunakan PDF, Word (.docx), PowerPoint (.pptx), atau teks (.txt).'));
    if (file.size > MAKS_BYTE) return Promise.reject(galat('Berkas ' + (file.size / 1048576).toFixed(1).replace('.', ',') + ' MB terlalu besar (maks. 50 MB). Ubah ke PDF yang lebih kecil, atau tempel teksnya.'));
    return bytesDari(file).then(function (b) {
      if (jenis === 'txt') return { teks: new TextDecoder('utf-8').decode(b), halaman: 0 };
      if (jenis === 'docx') return teksDocx(b);
      if (jenis === 'pptx') return teksPptx(b);
      return teksPdf(b);
    }).then(function (h) {
      var teks = String(h.teks || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      var kata = (teks.match(/[A-Za-zÀ-ɏ]{2,}/g) || []).length;
      if (kata < 15) throw galat((jenis === 'pdf' ? 'PDF ini hampir tidak berisi teks (kemungkinan hasil pindaian atau gambar). ' : 'Berkas ini hampir tidak berisi teks. ') + 'Tempel teks materinya secara manual.');
      return { teks: teks, sumber: jenis, mime: MIME[jenis] || file.type || '', halaman: h.halaman || 0, kata: kata };
    });
  }
  return { baca: baca, jenisDari: jenisDari, bukaZip: bukaZip, teksDocx: teksDocx, teksPptx: teksPptx, MIME: MIME, MAKS_BYTE: MAKS_BYTE };
});
