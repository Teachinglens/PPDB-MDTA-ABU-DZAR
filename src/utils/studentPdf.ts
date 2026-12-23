import { jsPDF } from 'jspdf';
import { differenceInYears, parseISO } from 'date-fns';
import { LOGO_BASE64 } from '../constants/logo';

export interface PrintableStudent {
  id?: string;
  registrationNumber?: string;
  fullName?: string;
  nik?: string;
  gender?: string;
  birthPlace?: string;
  birthDate?: string;
  sdClass?: string;
  fatherName?: string;
  motherName?: string;
  parentName?: string;
  phoneNumber?: string;
  address?: string;
  academicYear?: string;
  hasPhoto?: boolean;
  status?: 'pending' | 'accepted' | 'rejected' | string;
  createdAt?: any;
}

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function formatDateIndonesian(dateStr?: string): string {
  if (!dateStr) return '-';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    if (month >= 0 && month < 12) {
      return `${day} ${MONTHS_ID[month]} ${year}`;
    }
  }
  return dateStr;
}

function formatTimestampIndonesian(ts: any): string {
  if (!ts) return '-';
  try {
    const d: Date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (Number.isNaN(d.getTime())) return '-';
    return `${d.getDate()} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()}`;
  } catch {
    return '-';
  }
}

function calculateAgeText(birthDate?: string): string {
  if (!birthDate) return '-';
  try {
    const age = differenceInYears(new Date(), parseISO(birthDate));
    return Number.isFinite(age) && age >= 0 ? `${age} Tahun` : '-';
  } catch {
    return '-';
  }
}

function detectImageFormat(dataUrl: string): 'JPEG' | 'PNG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/png')) return 'PNG';
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'JPEG';
}

function getStatusMeta(status?: string): {
  label: string;
  bg: [number, number, number];
  fg: [number, number, number];
  border: [number, number, number];
} {
  switch (status) {
    case 'accepted':
      return {
        label: 'DITERIMA',
        bg: [209, 250, 229],
        fg: [6, 95, 70],
        border: [16, 185, 129],
      };
    case 'rejected':
      return {
        label: 'DITOLAK',
        bg: [254, 226, 226],
        fg: [153, 27, 27],
        border: [239, 68, 68],
      };
    default:
      return {
        label: 'MENUNGGU',
        bg: [254, 243, 199],
        fg: [146, 64, 14],
        border: [245, 158, 11],
      };
  }
}

function drawSectionHeader(doc: jsPDF, title: string, x: number, y: number, w: number) {
  doc.setFillColor(236, 253, 245); // emerald-50
  doc.rect(x, y, w, 7.2, 'F');
  doc.setFillColor(5, 150, 105); // emerald-600
  doc.rect(x, y, 2.2, 7.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(6, 95, 70);
  doc.text(title, x + 5, y + 4.9);
}

function drawTwoColRow(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  left: { label: string; value: string; mono?: boolean },
  right: { label: string; value: string; mono?: boolean },
  striped: boolean
) {
  const half = w / 2;
  const labelW = 34;

  if (striped) {
    doc.setFillColor(249, 250, 251);
    doc.rect(x, y, w, h, 'F');
  }

  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.25);
  doc.rect(x, y, half, h);
  doc.rect(x + half, y, half, h);

  // Left cell
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 128);
  doc.text(left.label, x + 3, y + 5.2);

  doc.setFont(left.mono ? 'courier' : 'helvetica', left.mono ? 'bold' : 'normal');
  doc.setFontSize(left.mono ? 8.8 : 9);
  doc.setTextColor(17, 24, 39);
  const leftVal = doc.splitTextToSize(left.value || '-', half - labelW - 5)[0] || '-';
  doc.text(`: ${leftVal}`, x + labelW, y + 5.3);

  // Right cell
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 128);
  doc.text(right.label, x + half + 3, y + 5.2);

  doc.setFont(right.mono ? 'courier' : 'helvetica', right.mono ? 'bold' : 'normal');
  doc.setFontSize(right.mono ? 8.8 : 9);
  doc.setTextColor(17, 24, 39);
  const rightVal = doc.splitTextToSize(right.value || '-', half - labelW - 5)[0] || '-';
  doc.text(`: ${rightVal}`, x + half + labelW, y + 5.3);
}

export type StudentPdfVariant = 'admin' | 'accepted';

/**
 * Generates a polished, systematic, single-page A4 PDF sheet for MDTA Abu Dzar:
 * - 'admin': Biodata & Bukti Pendaftaran Siswa Baru (for panitia archives)
 * - 'accepted': Surat Keterangan Diterima (for parents to print after acceptance)
 * Always includes the uploaded madrasah letterhead logo (if set) and student's 3x4 photo.
 */
export function generateAdminStudentPdf(
  student: PrintableStudent,
  photoDataUrl: string | null,
  customLogoDataUrl?: string | null,
  variant: StudentPdfVariant = 'admin'
): void {
  const isAcceptedLetter = variant === 'accepted';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182 mm

  // Subtle decorative top & bottom brand bars
  doc.setFillColor(5, 150, 105);
  doc.rect(0, 0, pageW, 4, 'F');
  doc.setFillColor(217, 119, 6);
  doc.rect(0, 4, pageW, 1, 'F');

  // --- KOP SURAT ---
  const logoX = marginX;
  const logoY = 11.5;
  const logoSize = 23;
  const resolvedLogo =
    customLogoDataUrl && customLogoDataUrl.startsWith('data:image/')
      ? customLogoDataUrl
      : LOGO_BASE64 && LOGO_BASE64.length > 250
        ? LOGO_BASE64
        : null;

  if (resolvedLogo) {
    try {
      doc.addImage(resolvedLogo, detectImageFormat(resolvedLogo), logoX, logoY, logoSize, logoSize);
    } catch {
      drawFallbackEmblem(doc, logoX, logoY, logoSize);
    }
  } else {
    drawFallbackEmblem(doc, logoX, logoY, logoSize);
  }

  // Center letterhead text
  const headerCenterX = 102;
  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('YAYASAN ABU DZAR AL-GHIFFARY', headerCenterX, 15.5, { align: 'center' });

  doc.setTextColor(31, 41, 55);
  doc.setFontSize(8.8);
  doc.text('MADRASAH DINIYAH TAKMILIYAH AWALIYAH', headerCenterX, 20.3, { align: 'center' });

  doc.setTextColor(5, 150, 105);
  doc.setFontSize(17.5);
  doc.text('ABU DZAR', headerCenterX, 27.6, { align: 'center' });

  doc.setTextColor(75, 85, 99);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('Jl. Raya Serang Km. 3 Komp. Cigadung Mandiri RT 01/10', headerCenterX, 32, { align: 'center' });
  doc.text('Email: mdta.abudzar@gmail.com', headerCenterX, 35.6, { align: 'center' });

  // Right status badge box
  const statusMeta = getStatusMeta(student.status);
  const badgeX = pageW - marginX - 30;
  const badgeY = 14;
  const badgeW = 30;
  const badgeH = 18;
  doc.setFillColor(...statusMeta.bg);
  doc.setDrawColor(...statusMeta.border);
  doc.setLineWidth(0.4);
  doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(...statusMeta.fg);
  doc.text('STATUS PENDAFTARAN', badgeX + badgeW / 2, badgeY + 5.8, { align: 'center' });

  doc.setFontSize(9.2);
  doc.text(statusMeta.label, badgeX + badgeW / 2, badgeY + 12.2, { align: 'center' });

  // Double separator line
  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.9);
  doc.line(marginX, 40, pageW - marginX, 40);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.3);
  doc.line(marginX, 41.4, pageW - marginX, 41.4);

  // --- DOCUMENT TITLE ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(17, 24, 39);
  doc.text(
    isAcceptedLetter ? 'SURAT KETERANGAN DITERIMA' : 'BIODATA & BUKTI PENDAFTARAN SISWA BARU',
    pageW / 2,
    48.5,
    { align: 'center' }
  );

  const regNumber = student.registrationNumber || '-';
  const createdDate = formatTimestampIndonesian(student.createdAt);
  const yearPart = student.academicYear ? `   •   TA ${student.academicYear}` : '';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(75, 85, 99);
  doc.text(`No. Registrasi: ${regNumber}${yearPart}   •   Tgl. Daftar: ${createdDate}`, pageW / 2, 53.5, {
    align: 'center',
  });

  if (isAcceptedLetter) {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(167, 243, 208);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, 56.5, contentW, 8.2, 1.8, 1.8, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(6, 95, 70);
    doc.text(
      'Berdasarkan hasil verifikasi Panitia PSB MDTA ABU DZAR, calon siswa di bawah ini dinyatakan DITERIMA sebagai siswa baru.',
      pageW / 2,
      61.6,
      { align: 'center' }
    );
  }

  // --- HERO SUMMARY CARD + PAS FOTO 3x4 ---
  const heroY = isAcceptedLetter ? 67.5 : 59.5;
  const heroH = 49.5;
  doc.setFillColor(249, 250, 251);
  doc.setDrawColor(209, 250, 229);
  doc.setLineWidth(0.45);
  doc.roundedRect(marginX, heroY, contentW, heroH, 3, 3, 'FD');

  // Photo box on right (exact 3:4 aspect ratio)
  const photoW = 32;
  const photoH = 42.67;
  const photoX = marginX + contentW - photoW - 5;
  const photoY = heroY + (heroH - photoH) / 2;

  // White mat frame behind photo
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(209, 213, 219);
  doc.setLineWidth(0.35);
  doc.rect(photoX - 1, photoY - 1, photoW + 2, photoH + 2, 'FD');

  if (photoDataUrl) {
    try {
      doc.addImage(photoDataUrl, detectImageFormat(photoDataUrl), photoX, photoY, photoW, photoH);
    } catch {
      drawPhotoPlaceholder(doc, photoX, photoY, photoW, photoH);
    }
  } else {
    drawPhotoPlaceholder(doc, photoX, photoY, photoW, photoH);
  }

  doc.setDrawColor(156, 163, 175);
  doc.setLineWidth(0.25);
  doc.rect(photoX, photoY, photoW, photoH);

  // Student highlight details on left
  const infoX = marginX + 6;
  const infoMaxW = photoX - infoX - 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(5, 150, 105);
  doc.text('NAMA LENGKAP CALON SISWA', infoX, heroY + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(17, 24, 39);
  const nameLines = doc.splitTextToSize((student.fullName || '-').toUpperCase(), infoMaxW).slice(0, 2);
  doc.text(nameLines, infoX, heroY + 15);

  const afterNameY = nameLines.length > 1 ? heroY + 26.5 : heroY + 22;

  // Registration & NIK chip row
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.setLineWidth(0.3);
  doc.roundedRect(infoX, afterNameY, 44, 8, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(6, 95, 70);
  doc.text('NO. REG', infoX + 2.5, afterNameY + 3.2);
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.2);
  doc.text(regNumber, infoX + 2.5, afterNameY + 6.7);

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(209, 213, 219);
  doc.roundedRect(infoX + 47, afterNameY, infoMaxW - 47, 8, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(107, 114, 128);
  doc.text('NIK (NOMOR INDUK KEPENDUDUKAN)', infoX + 49.5, afterNameY + 3.2);
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(17, 24, 39);
  doc.text(student.nik || '-', infoX + 49.5, afterNameY + 6.7);

  // Quick 3-stat strip at bottom of hero card
  const stripY = heroY + 37.5;
  const colW = infoMaxW / 3;
  const quickItems = [
    { label: 'JENIS KELAMIN', value: student.gender || '-' },
    { label: 'USIA SAAT INI', value: calculateAgeText(student.birthDate) },
    { label: 'KELAS DI SD', value: student.sdClass || '-' },
  ];
  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.25);
  doc.line(infoX, stripY - 2, infoX + infoMaxW, stripY - 2);

  quickItems.forEach((item, idx) => {
    const cx = infoX + idx * colW;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(107, 114, 128);
    doc.text(item.label, cx, stripY + 2.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(17, 24, 39);
    doc.text(item.value, cx, stripY + 7);
  });

  // --- SECTION A: DATA PRIBADI CALON SISWA ---
  let y = isAcceptedLetter ? 121.5 : 115;
  drawSectionHeader(doc, 'A.  DATA PRIBADI CALON SISWA', marginX, y, contentW);
  y += 7.2;

  const rowH = 8.2;
  drawTwoColRow(
    doc, marginX, y, contentW, rowH,
    { label: 'Nama Lengkap', value: student.fullName || '-' },
    { label: 'Jenis Kelamin', value: student.gender || '-' },
    false
  );
  y += rowH;

  drawTwoColRow(
    doc, marginX, y, contentW, rowH,
    { label: 'NIK', value: student.nik || '-', mono: true },
    { label: 'No. Registrasi', value: regNumber, mono: true },
    true
  );
  y += rowH;

  drawTwoColRow(
    doc, marginX, y, contentW, rowH,
    { label: 'Tempat Lahir', value: student.birthPlace || '-' },
    { label: 'Tanggal Lahir', value: formatDateIndonesian(student.birthDate) },
    false
  );
  y += rowH;

  drawTwoColRow(
    doc, marginX, y, contentW, rowH,
    { label: 'Kelas di SD', value: student.sdClass || '-' },
    { label: 'Usia', value: calculateAgeText(student.birthDate) },
    true
  );
  y += rowH + 6.5;

  // --- SECTION B: DATA ORANG TUA / WALI & KONTAK ---
  drawSectionHeader(doc, 'B.  DATA ORANG TUA / WALI & KONTAK', marginX, y, contentW);
  y += 7.2;

  drawTwoColRow(
    doc, marginX, y, contentW, rowH,
    { label: 'Nama Ayah', value: student.fatherName || '-' },
    { label: 'Nama Ibu', value: student.motherName || '-' },
    false
  );
  y += rowH;

  drawTwoColRow(
    doc, marginX, y, contentW, rowH,
    { label: 'Nama Wali / Ortu', value: student.parentName || student.fatherName || '-' },
    { label: 'No. HP / WhatsApp', value: student.phoneNumber || '-', mono: true },
    true
  );
  y += rowH;

  // Full-width Address row
  const addrLines = doc.splitTextToSize(student.address || '-', contentW - 40).slice(0, 3);
  const addrH = Math.max(12, addrLines.length * 4.8 + 6);
  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.25);
  doc.rect(marginX, y, contentW, addrH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 128);
  doc.text('Alamat Lengkap', marginX + 3, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text(':', marginX + 34, y + 5.5);
  doc.text(addrLines, marginX + 37, y + 5.5);
  y += addrH + 6.5;

  // --- SECTION C: CHECKLIST VERIFIKASI BERKAS ---
  drawSectionHeader(doc, 'C.  CHECKLIST VERIFIKASI BERKAS PENDAFTARAN', marginX, y, contentW);
  y += 7.2;

  const checkBoxH = 17;
  doc.setFillColor(249, 250, 251);
  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.25);
  doc.rect(marginX, y, contentW, checkBoxH, 'FD');

  const checklist = [
    { label: 'Fotokopi Akte Kelahiran', checked: false },
    { label: 'Fotokopi Kartu Keluarga (KK)', checked: false },
    { label: 'Pas Foto Digital 3×4 (BG Merah)', checked: Boolean(photoDataUrl) },
    { label: 'Pas Foto Cetak 3×4 BG Merah (2 lbr)', checked: false },
  ];

  checklist.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const bx = marginX + 5 + col * (contentW / 2);
    const by = y + 3.6 + row * 7.2;

    doc.setFillColor(item.checked ? 5 : 255, item.checked ? 150 : 255, item.checked ? 105 : 255);
    doc.setDrawColor(item.checked ? 5 : 156, item.checked ? 150 : 163, item.checked ? 105 : 175);
    doc.setLineWidth(0.35);
    doc.rect(bx, by, 3.8, 3.8, 'FD');

    if (item.checked) {
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.5);
      doc.line(bx + 0.8, by + 2, bx + 1.6, by + 2.9);
      doc.line(bx + 1.6, by + 2.9, bx + 3.1, by + 1.0);
    }

    doc.setFont('helvetica', item.checked ? 'bold' : 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(item.checked ? 6 : 55, item.checked ? 95 : 65, item.checked ? 70 : 81);
    const suffix = item.checked ? ' (Terlampir)' : '';
    doc.text(`${item.label}${suffix}`, bx + 6, by + 3.1);
  });
  y += checkBoxH;

  // --- SIGNATURE BLOCK ---
  const today = new Date();
  const todayFormatted = `${today.getDate()} ${MONTHS_ID[today.getMonth()]} ${today.getFullYear()}`;
  const sigY = Math.min(Math.max(y + 5, 236), 243);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(55, 65, 81);

  // Left: Panitia
  doc.text('Mengetahui,', marginX + 35, sigY + 4.5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text('Panitia PSB MDTA Abu Dzar', marginX + 35, sigY + 9, { align: 'center' });
  doc.setDrawColor(107, 114, 128);
  doc.setLineWidth(0.3);
  doc.line(marginX + 8, sigY + 28, marginX + 62, sigY + 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(107, 114, 128);
  doc.text('( ........................................... )', marginX + 35, sigY + 32.2, { align: 'center' });

  // Right: Orang Tua / Wali
  const rightCenterX = pageW - marginX - 36;
  doc.setFontSize(8.8);
  doc.setTextColor(55, 65, 81);
  doc.text(`Dicetak pada: ${todayFormatted}`, rightCenterX, sigY + 4.5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text('Orang Tua / Wali Calon Siswa', rightCenterX, sigY + 9, { align: 'center' });
  doc.setDrawColor(107, 114, 128);
  doc.setLineWidth(0.3);
  doc.line(rightCenterX - 28, sigY + 28, rightCenterX + 28, sigY + 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(17, 24, 39);
  const signerName = student.parentName || student.fatherName || '........................';
  doc.text(`( ${signerName} )`, rightCenterX, sigY + 32.2, { align: 'center' });

  // --- FOOTER ---
  const footerY = 282;
  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.3);
  doc.line(marginX, footerY, pageW - marginX, footerY);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.2);
  doc.setTextColor(107, 114, 128);
  doc.text(
    isAcceptedLetter
      ? 'Surat ini adalah bukti penerimaan resmi. Harap dibawa saat daftar ulang ke kantor MDTA ABU DZAR.'
      : 'Dokumen ini dicetak melalui sistem PSB Online MDTA ABU DZAR sebagai arsip resmi pendaftaran siswa baru.',
    marginX,
    footerY + 4.8
  );
  doc.setFont('helvetica', 'bold');
  doc.text('Halaman 1 / 1', pageW - marginX, footerY + 4.8, { align: 'right' });

  // Bottom brand bar
  doc.setFillColor(5, 150, 105);
  doc.rect(0, pageH - 3.5, pageW, 3.5, 'F');

  const safeReg = (student.registrationNumber || 'SISWA').replace(/[^a-zA-Z0-9_-]/g, '');
  doc.save(
    isAcceptedLetter
      ? `Surat_Keterangan_Diterima_${safeReg}.pdf`
      : `Formulir_Pendaftaran_${safeReg}.pdf`
  );
}

function drawFallbackEmblem(doc: jsPDF, x: number, y: number, size: number) {
  doc.setFillColor(5, 150, 105);
  doc.roundedRect(x, y, size, size, 3.5, 3.5, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.6);
  doc.roundedRect(x + 1.8, y + 1.8, size - 3.6, size - 3.6, 2.2, 2.2, 'S');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('MDTA', x + size / 2, y + size / 2 - 1, { align: 'center' });
  doc.setFontSize(6.2);
  doc.text('ABU DZAR', x + size / 2, y + size / 2 + 3.5, { align: 'center' });
}

function drawPhotoPlaceholder(doc: jsPDF, x: number, y: number, w: number, h: number) {
  doc.setFillColor(220, 38, 38); // passport red background guide
  doc.rect(x, y, w, h, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('PAS FOTO', x + w / 2, y + h / 2 - 2, { align: 'center' });
  doc.setFontSize(9);
  doc.text('3 × 4', x + w / 2, y + h / 2 + 3, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text('(BG Merah)', x + w / 2, y + h / 2 + 7.5, { align: 'center' });
}
