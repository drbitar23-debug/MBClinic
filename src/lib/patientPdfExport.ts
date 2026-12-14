import html2canvas from 'html2canvas';
import {jsPDF} from 'jspdf';
import {
  Appointment,
  Clinic,
  ClinicSettings,
  DentalChartEntry,
  formatCurrency,
  formatDateAr,
  formatNumberEn,
  Patient,
  TOOTH_CONDITIONS,
  ToothCondition,
  toEnglishDigits,
} from '../types/clinic';

export interface PdfTreatmentLineItem {
  description: string;
  sublabel: string;
  price: number;
  currency: 'ل.س' | 'USD';
}

export interface PdfFinancialSummary {
  subtotalSyp: number;
  subtotalUsd: number;
  discountPercent: number;
  discountValueSyp: number;
  discountValueUsd: number;
  discountedTotalSyp: number;
  discountedTotalUsd: number;
  totalPaidSyp: number;
  totalPaidUsd: number;
  remainingSyp: number;
  remainingUsd: number;
}

export interface PatientPdfReportParams {
  patient: Patient;
  clinic: Clinic | null;
  clinicSettings: ClinicSettings | null;
  clinicDisplayName: string;
  chartEntries: DentalChartEntry[];
  items: PdfTreatmentLineItem[];
  appointments?: Appointment[];
  financialSummary: PdfFinancialSummary | null; // null when !canManagePayments
}

function escapeHtml(value: string | null | undefined): string {
  if (!value) return '';
  return toEnglishDigits(String(value))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface AccountStatementPaymentItem {
  date: string;
  amount: number;
  currency: 'ل.س' | 'USD';
}

export interface AccountStatementParams {
  patientName: string;
  payments?: AccountStatementPaymentItem[];
  financialSummary: PdfFinancialSummary;
}

export const ACCOUNT_STATEMENT_APPRECIATION =
  'شكراً لتسديدكم وتواصلكم الدائم معنا، ونسعد دائماً بخدمتكم.';

export const ACCOUNT_STATEMENT_AUDIT_NOTE =
  'يرجى تدقيق الحساب خلال مدة 24 ساعة';

export function formatStatementPaymentDate(rawDate: string | null | undefined): string {
  if (!rawDate) return '—';
  const trimmed = toEnglishDigits(rawDate).trim();
  if (!trimmed) return '—';
  const formatted = formatDateAr(trimmed);
  if (formatted !== '—') return toEnglishDigits(formatted);
  return trimmed;
}

export function formatPairText(sypVal: number, usdVal: number): string {
  const hasSyp = Math.abs(sypVal) > 0.001;
  const hasUsd = Math.abs(usdVal) > 0.001;
  if (hasSyp && hasUsd) {
    return toEnglishDigits(
      `${formatCurrency(sypVal, 'ل.س')} + ${formatCurrency(usdVal, 'USD')}`
    );
  }
  if (hasUsd) {
    return toEnglishDigits(formatCurrency(usdVal, 'USD'));
  }
  return toEnglishDigits(formatCurrency(sypVal, 'ل.س'));
}

export function buildAccountStatementText(
  params: AccountStatementParams
): string {
  const {patientName, payments = [], financialSummary} = params;
  const lines: string[] = [
    'كشف حساب',
    `اسم المريض: ${patientName}`,
    '',
    'الدفعات المستلمة:',
  ];

  if (payments.length === 0) {
    lines.push('لا توجد دفعات مسجلة حتى الآن.');
  } else {
    payments.forEach((pay, idx) => {
      const dateStr = formatStatementPaymentDate(pay.date);
      const amountStr = formatCurrency(pay.amount, pay.currency);
      lines.push(`${idx + 1}. ${dateStr} — ${amountStr}`);
    });
  }

  lines.push(
    '',
    `الإجمالي: ${formatPairText(
      financialSummary.subtotalSyp,
      financialSummary.subtotalUsd
    )}`
  );

  if (financialSummary.discountPercent > 0) {
    lines.push(
      `الحسم (${financialSummary.discountPercent}%): ${formatPairText(
        financialSummary.discountValueSyp,
        financialSummary.discountValueUsd
      )}`
    );
  }

  lines.push(
    `مجموع المدفوع: ${formatPairText(
      financialSummary.totalPaidSyp,
      financialSummary.totalPaidUsd
    )}`,
    `المتبقي: ${formatPairText(
      financialSummary.remainingSyp,
      financialSummary.remainingUsd
    )}`,
    '',
    ACCOUNT_STATEMENT_APPRECIATION,
    ACCOUNT_STATEMENT_AUDIT_NOTE
  );

  return toEnglishDigits(lines.join('\n'));
}

function rasterizeImageUrlToPng(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 2500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        const natW = img.naturalWidth || size;
        const natH = img.naturalHeight || size;
        const scale = Math.min(size / natW, size / natH);
        const drawW = natW * scale;
        const drawH = natH * scale;
        const dx = (size - drawW) / 2;
        const dy = (size - drawH) / 2;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, dx, dy, drawW, drawH);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };

    img.src = url;
  });
}

async function resolveSafeLogoPng(
  customLogoUrl: string | null | undefined
): Promise<string | null> {
  const candidates = customLogoUrl
    ? [customLogoUrl, '/pwa-192x192.png']
    : ['/pwa-192x192.png', '/icon.svg'];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate.startsWith('data:image/png') || candidate.startsWith('data:image/jpeg')) {
      return candidate;
    }

    let sourceUrl = candidate;
    if (!candidate.startsWith('data:')) {
      try {
        const res = await fetch(candidate, {mode: 'cors'});
        if (res.ok) {
          const blob = await res.blob();
          sourceUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || candidate));
            reader.onerror = () => resolve(candidate);
            reader.readAsDataURL(blob);
          });
        }
      } catch {
        // Fall through to direct rasterization attempt
      }
    }

    const png = await rasterizeImageUrlToPng(sourceUrl);
    if (png) return png;
  }

  return null;
}

export function buildPatientWhatsAppSummaryText(params: {
  patient: Patient;
  clinicDisplayName: string;
  clinicPhone?: string | null;
  clinicAddress?: string | null;
  chartEntriesCount: number;
  financialSummary: PdfFinancialSummary | null;
  pdfPublicUrl?: string | null;
}): string {
  const lines: string[] = [
    `مرحباً ${params.patient.full_name}،`,
    `نرسل لكم ملخص التقرير السني من ${params.clinicDisplayName}.`,
    'شكراً لزيارتكم وثقتكم بعيادتنا. نسعد دائماً بخدمتكم ونتمنى لكم دوام الصحة والابتسامة الجميلة.',
  ];

  if (params.chartEntriesCount > 0) {
    lines.push(`عدد الأسنان الموثقة في المخطط: ${params.chartEntriesCount}`);
  }

  if (params.financialSummary) {
    lines.push(
      `إجمالي المعالجات: ${formatPairText(
        params.financialSummary.subtotalSyp,
        params.financialSummary.subtotalUsd
      )}`
    );
    if (params.financialSummary.discountPercent > 0) {
      lines.push(
        `حسم (${params.financialSummary.discountPercent}%): ${formatPairText(
          params.financialSummary.discountValueSyp,
          params.financialSummary.discountValueUsd
        )}`,
        `الإجمالي بعد الحسم: ${formatPairText(
          params.financialSummary.discountedTotalSyp,
          params.financialSummary.discountedTotalUsd
        )}`
      );
    }
    lines.push(
      `المدفوع: ${formatPairText(
        params.financialSummary.totalPaidSyp,
        params.financialSummary.totalPaidUsd
      )}`,
      `المتبقي: ${formatPairText(
        params.financialSummary.remainingSyp,
        params.financialSummary.remainingUsd
      )}`
    );
  }

  if (params.pdfPublicUrl) {
    lines.push(`رابط تحميل ملف التقرير (PDF): ${params.pdfPublicUrl}`);
  } else {
    lines.push('تم تجهيز ملف التقرير الطبي بصيغة PDF لإرفاقه في هذه المحادثة.');
  }

  if (params.clinicAddress || params.clinicPhone) {
    const contactParts = [params.clinicAddress, params.clinicPhone].filter(Boolean);
    lines.push(contactParts.join(' · '));
  }

  return toEnglishDigits(lines.join('\n'));
}

function formatCompactCost(price: number, currency: 'ل.س' | 'USD'): string {
  const safeVal = Number.isFinite(price) ? Math.round(price * 100) / 100 : 0;
  const hasDecimals = Math.abs(safeVal % 1) > 1e-6;
  const formatted = formatNumberEn(safeVal, {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  if (currency === 'USD') {
    return `${formatted}$`;
  }
  return `${formatted} ل.س`;
}

function cleanTreatmentDescription(desc: string): string {
  return toEnglishDigits(desc)
    .replace(/^\[(USD|ل\.س)\]\s*/i, '')
    .trim();
}

function stripConditionEnglish(label: string): string {
  return label.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

export interface SimplePdfTreatmentRow {
  title: string;
  detail: string;
  costText: string;
}

export function buildSimplePdfTreatmentRows(
  items: PdfTreatmentLineItem[],
  chartEntries: DentalChartEntry[]
): SimplePdfTreatmentRow[] {
  const rows: SimplePdfTreatmentRow[] = [];
  const cleanedItemDescriptions: string[] = [];

  for (const item of items) {
    const cleanDesc = cleanTreatmentDescription(item.description);
    cleanedItemDescriptions.push(cleanDesc);
    rows.push({
      title: cleanDesc || 'معالجة سنية',
      detail: item.sublabel?.trim() || '',
      costText: formatCompactCost(item.price, item.currency),
    });
  }

  const sortedChartEntries = [...chartEntries].sort(
    (a, b) => Number(a.tooth_number) - Number(b.tooth_number)
  );

  for (const entry of sortedChartEntries) {
    const condKey = (entry.condition as ToothCondition) || 'healthy';
    if (condKey === 'healthy' && !entry.notes?.trim()) continue;
    const toothStr = String(entry.tooth_number);
    const toothPattern = new RegExp(`(^|\\D)${toothStr}(\\D|$)`);
    const alreadyInItems = cleanedItemDescriptions.some((d) =>
      toothPattern.test(d)
    );
    if (alreadyInItems) continue;

    const meta = TOOTH_CONDITIONS[condKey] || TOOTH_CONDITIONS.healthy;
    const condArabic = stripConditionEnglish(meta.label);
    const surfaceText = entry.surface
      ? entry.surface
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .join(',')
      : '';
    const detailParts = [
      surfaceText ? `الأسطح: ${surfaceText}` : '',
      entry.notes?.trim() || '',
    ].filter(Boolean);

    rows.push({
      title: `${toothStr} - ${condArabic}`,
      detail: detailParts.join(' · '),
      costText: '—',
    });
  }

  return rows;
}

export function computeSinglePageA4Placement(
  canvasWidth: number,
  canvasHeight: number,
  pageWidthMm: number = 210,
  pageHeightMm: number = 297
): {
  offsetX: number;
  offsetY: number;
  drawWidthMm: number;
  drawHeightMm: number;
} {
  if (canvasWidth <= 0 || canvasHeight <= 0) {
    return {offsetX: 0, offsetY: 0, drawWidthMm: pageWidthMm, drawHeightMm: pageHeightMm};
  }
  const widthScale = pageWidthMm / canvasWidth;
  const heightScale = pageHeightMm / canvasHeight;
  const scale = Math.min(widthScale, heightScale);
  const drawWidthMm = canvasWidth * scale;
  const drawHeightMm = canvasHeight * scale;
  const offsetX = (pageWidthMm - drawWidthMm) / 2;
  return {
    offsetX,
    offsetY: 0,
    drawWidthMm,
    drawHeightMm,
  };
}

export function buildPatientPdfHtml(
  params: PatientPdfReportParams,
  resolvedLogo: string | null = null,
  todayIso: string = new Date().toISOString()
): string {
  const {
    patient,
    clinic,
    clinicSettings,
    clinicDisplayName,
    chartEntries,
    items,
    financialSummary,
  } = params;

  const clinicPhone = clinicSettings?.whatsapp_number || clinic?.phone || '';
  const clinicAddress = clinicSettings?.clinic_address || clinic?.address || '';
  const todayFormatted = formatDateAr(todayIso);

  const treatmentRows = buildSimplePdfTreatmentRows(items, chartEntries);
  const denseMode = treatmentRows.length > 10;
  const rowPad = denseMode ? '6px 10px' : '8px 12px';
  const rowGap = denseMode ? '4px' : '6px';
  const rowFont = denseMode ? '12px' : '13px';

  const treatmentsHtml =
    treatmentRows.length === 0
      ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;text-align:center;color:#64748b;font-size:12.5px;">لا توجد معالجات مسجلة حالياً.</div>`
      : `<div style="display:flex;flex-direction:column;gap:${rowGap};">${treatmentRows
          .map(
            (row) => `
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;padding:${rowPad};display:flex;align-items:center;justify-content:space-between;gap:10px;page-break-inside:avoid;">
              <div style="min-width:0;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;">
                <span style="font-size:${rowFont};font-weight:700;color:#0f172a;">${escapeHtml(row.title)}</span>
                ${
                  row.detail
                    ? `<span style="font-size:11px;color:#64748b;">${escapeHtml(row.detail)}</span>`
                    : ''
                }
              </div>
              <div style="min-width:116px;padding-right:12px;border-right:1.5px solid #cbd5e1;display:flex;align-items:center;justify-content:flex-end;flex-shrink:0;white-space:nowrap;">
                <span dir="ltr" style="font-family:'IBM Plex Mono',monospace;font-size:${rowFont};font-weight:700;color:#0f766e;">${escapeHtml(row.costText)}</span>
              </div>
            </div>
          `
          )
          .join('')}</div>`;

  const hasDiscount = Boolean(
    financialSummary && financialSummary.discountPercent > 0
  );
  const hasRemainingBalance = Boolean(
    financialSummary &&
      (Math.abs(financialSummary.remainingSyp) > 0.001 ||
        Math.abs(financialSummary.remainingUsd) > 0.001)
  );
  const summaryCols = hasDiscount ? 4 : 3;

  const financialSectionHtml = financialSummary
    ? `
      <div style="margin-top:14px;page-break-inside:avoid;">
        <div style="font-size:14px;font-weight:700;color:#0f172a;margin-bottom:8px;padding-bottom:4px;border-bottom:1.5px solid #e2e8f0;">
          الملخص المالي
        </div>
        <div style="display:grid;grid-template-columns:repeat(${summaryCols},minmax(0,1fr));gap:8px;">
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;">
            <div style="font-size:11px;font-weight:600;color:#64748b;">الإجمالي</div>
            <div style="font-size:13.5px;font-weight:700;color:#0f172a;margin-top:3px;">${escapeHtml(formatPairText(financialSummary.subtotalSyp, financialSummary.subtotalUsd))}</div>
          </div>
          ${
            hasDiscount
              ? `
          <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:10px 12px;">
            <div style="font-size:11px;font-weight:600;color:#0f766e;">الحسم (${escapeHtml(String(financialSummary.discountPercent))}%)</div>
            <div style="font-size:13px;font-weight:700;color:#115e59;margin-top:3px;">${escapeHtml(formatPairText(financialSummary.discountValueSyp, financialSummary.discountValueUsd))}</div>
          </div>`
              : ''
          }
          <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:10px 12px;">
            <div style="font-size:11px;font-weight:600;color:#047857;">المدفوع</div>
            <div style="font-size:14px;font-weight:700;color:#065f46;margin-top:3px;">${escapeHtml(formatPairText(financialSummary.totalPaidSyp, financialSummary.totalPaidUsd))}</div>
          </div>
          <div style="background:${hasRemainingBalance ? '#fff1f2' : '#ecfdf5'};border:1px solid ${hasRemainingBalance ? '#fecdd3' : '#a7f3d0'};border-radius:10px;padding:10px 12px;">
            <div style="font-size:11px;font-weight:600;color:${hasRemainingBalance ? '#be123c' : '#047857'};">المتبقي</div>
            <div style="font-size:14px;font-weight:700;color:${hasRemainingBalance ? '#9f1239' : '#065f46'};margin-top:3px;">${escapeHtml(formatPairText(financialSummary.remainingSyp, financialSummary.remainingUsd))}</div>
          </div>
        </div>
      </div>
    `
    : '';

  const logoHtml = resolvedLogo
    ? `<img src="${resolvedLogo}" alt="شعار العيادة" style="width:100%;height:100%;object-fit:contain;padding:4px;" />`
    : `<span style="font-size:17px;font-weight:700;color:#0f766e;">MB</span>`;

  const contactLineParts = [
    clinicPhone
      ? `الهاتف / واتساب: <span dir="ltr" style="font-family:'IBM Plex Mono',monospace;font-weight:600;">${escapeHtml(clinicPhone)}</span>`
      : '',
    clinicAddress ? `العنوان: ${escapeHtml(clinicAddress)}` : '',
  ].filter(Boolean);

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@500;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif;
      direction: rtl;
    }
    #pdf-root {
      width: 794px;
      background: #ffffff;
      padding: 24px 28px;
      color: #0f172a;
      page-break-inside: avoid;
      break-inside: avoid;
    }
  </style>
</head>
<body>
  <div id="pdf-root">
    <!-- 1. Clinic Header -->
    <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding-bottom:12px;border-bottom:2px solid #0d9488;page-break-inside:avoid;">
      <div style="display:flex;align-items:center;gap:12px;min-width:0;">
        <div style="width:56px;height:56px;border-radius:12px;border:1px solid #cbd5e1;background:#f8fafc;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;">
          ${logoHtml}
        </div>
        <div style="min-width:0;">
          <div style="font-size:19px;font-weight:700;color:#0f172a;line-height:1.25;">${escapeHtml(clinicDisplayName)}</div>
          ${
            contactLineParts.length > 0
              ? `<div style="font-size:12px;color:#475569;margin-top:3px;line-height:1.4;">${contactLineParts.join(' &nbsp;·&nbsp; ')}</div>`
              : ''
          }
        </div>
      </div>
      <div style="text-align:left;flex-shrink:0;">
        <div style="font-size:13.5px;font-weight:700;color:#0f766e;">تقرير المريض</div>
        <div style="font-size:11.5px;color:#64748b;margin-top:3px;">${escapeHtml(todayFormatted)}</div>
      </div>
    </div>

    <!-- 2. Brief Patient Info & Notes -->
    <div style="margin-top:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;page-break-inside:avoid;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-size:12.5px;">
        <div><span style="color:#64748b;">المريض:</span> <strong style="color:#0f172a;font-size:13.5px;">${escapeHtml(patient.full_name)}</strong></div>
        <div><span style="color:#64748b;">الهاتف:</span> <strong dir="ltr" style="font-family:'IBM Plex Mono',monospace;color:#0f172a;">${escapeHtml(patient.phone || '—')}</strong></div>
        <div><span style="color:#64748b;">الجنس:</span> <strong style="color:#0f172a;">${patient.gender === 'female' ? 'أنثى' : 'ذكر'}</strong></div>
        ${
          patient.birth_date
            ? `<div><span style="color:#64748b;">الميلاد:</span> <strong style="color:#0f172a;">${escapeHtml(formatDateAr(patient.birth_date))}</strong></div>`
            : ''
        }
      </div>
      <div style="margin-top:8px;padding-top:8px;border-top:1px dashed #cbd5e1;font-size:12px;color:#334155;line-height:1.55;">
        <strong>الملاحظات:</strong> ${escapeHtml(patient.notes?.trim() || 'لا توجد ملاحظات مسجلة.')}
        ${
          patient.medical_history?.trim()
            ? `<span style="margin-right:10px;color:#92400e;"><strong>· التاريخ الطبي:</strong> ${escapeHtml(patient.medical_history)}</span>`
            : ''
        }
      </div>
    </div>

    <!-- 3. Simple Treatments List Only -->
    <div style="margin-top:14px;">
      <div style="font-size:14px;font-weight:700;color:#0f172a;margin-bottom:8px;padding-bottom:4px;border-bottom:1.5px solid #e2e8f0;">
        قائمة المعالجات (${escapeHtml(formatNumberEn(treatmentRows.length))})
      </div>
      ${treatmentsHtml}
    </div>

    ${financialSectionHtml}

    <!-- 4. Appreciation Line -->
    <div style="margin-top:14px;background:#f0fdfa;border:1px solid #99f6e4;border-right:4px solid #0d9488;border-radius:10px;padding:10px 14px;font-size:12.5px;font-weight:600;color:#115e59;line-height:1.6;text-align:center;page-break-inside:avoid;">
      شكراً لزيارتكم وثقتكم بعيادتنا. نسعد دائماً بخدمتكم ونتمنى لكم دوام الصحة والابتسامة الجميلة.
    </div>

    <!-- Footer -->
    <div style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;font-size:11px;color:#64748b;">
      <span>${escapeHtml(clinicDisplayName)}</span>
      <span>تاريخ الإصدار: ${escapeHtml(todayFormatted)}</span>
    </div>
  </div>
</body>
</html>`;
}

export function buildAccountStatementPdfHtml(
  params: AccountStatementParams
): string {
  const {patientName, payments = [], financialSummary} = params;
  const hasDiscount = financialSummary.discountPercent > 0;
  const hasRemainingBalance =
    Math.abs(financialSummary.remainingSyp) > 0.001 ||
    Math.abs(financialSummary.remainingUsd) > 0.001;

  const subtotalText = escapeHtml(
    formatPairText(financialSummary.subtotalSyp, financialSummary.subtotalUsd)
  );
  const discountText = hasDiscount
    ? escapeHtml(
        formatPairText(
          financialSummary.discountValueSyp,
          financialSummary.discountValueUsd
        )
      )
    : '';
  const paidText = escapeHtml(
    formatPairText(financialSummary.totalPaidSyp, financialSummary.totalPaidUsd)
  );
  const remainingText = escapeHtml(
    formatPairText(financialSummary.remainingSyp, financialSummary.remainingUsd)
  );

  const paymentRowsHtml =
    payments.length === 0
      ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;text-align:center;color:#64748b;font-size:12.5px;">لا توجد دفعات مسجلة حتى الآن.</div>`
      : `<div style="display:flex;flex-direction:column;gap:6px;">${payments
          .map((pay) => {
            const dateLabel = escapeHtml(formatStatementPaymentDate(pay.date));
            const amtLabel = escapeHtml(
              toEnglishDigits(formatCurrency(pay.amount, pay.currency))
            );
            return `
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
              <span style="font-size:13px;font-weight:600;color:#475569;font-family:'IBM Plex Mono','IBM Plex Sans Arabic',sans-serif;">${dateLabel}</span>
              <strong style="font-size:14px;font-weight:700;color:#065f46;font-family:'IBM Plex Mono','IBM Plex Sans Arabic',sans-serif;">${amtLabel}</strong>
            </div>`;
          })
          .join('')}</div>`;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@500;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif;
      direction: rtl;
    }
    #pdf-root {
      width: 794px;
      background: #ffffff;
      padding: 36px 42px;
      color: #0f172a;
      page-break-inside: avoid;
      break-inside: avoid;
    }
  </style>
</head>
<body>
  <div id="pdf-root">
    <div style="border:1.5px solid #cbd5e1;border-radius:16px;padding:24px 28px;background:#ffffff;page-break-inside:avoid;">
      <div style="padding-bottom:12px;border-bottom:2px solid #0d9488;text-align:center;">
        <div style="font-size:24px;font-weight:700;color:#0f172a;">كشف حساب</div>
      </div>

      <div style="margin-top:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span style="font-size:14px;font-weight:600;color:#64748b;">اسم المريض</span>
        <strong style="font-size:16px;font-weight:700;color:#0f172a;">${escapeHtml(patientName)}</strong>
      </div>

      <div style="margin-top:16px;">
        <div style="font-size:13.5px;font-weight:700;color:#0f172a;margin-bottom:8px;">الدفعات المستلمة (${escapeHtml(formatNumberEn(payments.length))})</div>
        ${paymentRowsHtml}
      </div>

      <div style="margin-top:16px;display:flex;flex-direction:column;gap:8px;">
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <span style="font-size:14px;font-weight:600;color:#475569;">الإجمالي</span>
          <strong style="font-size:15.5px;font-weight:700;color:#0f172a;font-family:'IBM Plex Mono','IBM Plex Sans Arabic',sans-serif;">${subtotalText}</strong>
        </div>

        ${
          hasDiscount
            ? `
        <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <span style="font-size:14px;font-weight:600;color:#0f766e;">الحسم (${escapeHtml(String(financialSummary.discountPercent))}%)</span>
          <strong style="font-size:15.5px;font-weight:700;color:#115e59;font-family:'IBM Plex Mono','IBM Plex Sans Arabic',sans-serif;">${discountText}</strong>
        </div>`
            : ''
        }

        <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <span style="font-size:14px;font-weight:600;color:#047857;">مجموع المدفوع</span>
          <strong style="font-size:15.5px;font-weight:700;color:#065f46;font-family:'IBM Plex Mono','IBM Plex Sans Arabic',sans-serif;">${paidText}</strong>
        </div>

        <div style="background:${hasRemainingBalance ? '#fff1f2' : '#ecfdf5'};border:1.5px solid ${hasRemainingBalance ? '#fecdd3' : '#a7f3d0'};border-radius:12px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <span style="font-size:15px;font-weight:700;color:${hasRemainingBalance ? '#be123c' : '#047857'};">المتبقي</span>
          <strong style="font-size:17.5px;font-weight:700;color:${hasRemainingBalance ? '#9f1239' : '#065f46'};font-family:'IBM Plex Mono','IBM Plex Sans Arabic',sans-serif;">${remainingText}</strong>
        </div>
      </div>

      <div style="margin-top:16px;background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:10px 14px;font-size:13px;font-weight:600;color:#115e59;text-align:center;line-height:1.6;">
        ${escapeHtml(ACCOUNT_STATEMENT_APPRECIATION)}
      </div>

      <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #cbd5e1;font-size:12px;font-weight:600;color:#475569;text-align:center;">
        ${escapeHtml(ACCOUNT_STATEMENT_AUDIT_NOTE)}
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function renderHtmlToSinglePageA4Pdf(
  htmlDoc: string,
  filename: string
): Promise<{file: File; blob: Blob; filename: string}> {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '794px';
  iframe.style.height = '1123px';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentDocument;
    if (!doc) {
      throw new Error('تعذر تهيئة مستند PDF.');
    }
    doc.open();
    doc.write(htmlDoc);
    doc.close();

    await new Promise<void>((resolve) => {
      const done = () => setTimeout(resolve, 180);
      if (doc.readyState === 'complete') {
        done();
      } else {
        iframe.onload = done;
        setTimeout(done, 700);
      }
    });

    if (doc.fonts?.ready) {
      await Promise.race([
        doc.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    }

    const rootEl = doc.getElementById('pdf-root') || doc.body;
    const canvas = await html2canvas(rootEl, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      windowWidth: 794,
    });

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageWidthMm = pdf.internal.pageSize.getWidth();
    const pageHeightMm = pdf.internal.pageSize.getHeight();
    const {offsetX, offsetY, drawWidthMm, drawHeightMm} =
      computeSinglePageA4Placement(
        canvas.width,
        canvas.height,
        pageWidthMm,
        pageHeightMm
      );

    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(
      imgData,
      'PNG',
      offsetX,
      offsetY,
      drawWidthMm,
      drawHeightMm,
      undefined,
      'FAST'
    );

    const blob = pdf.output('blob');
    const file = new File([blob], filename, {type: 'application/pdf'});

    return {file, blob, filename};
  } finally {
    document.body.removeChild(iframe);
  }
}

function sanitizePdfPatientName(fullName: string): string {
  return (
    fullName
      .trim()
      .replace(/[^\p{L}\p{N}_-]+/gu, '_')
      .replace(/^_+|_+$/g, '') || 'مريض'
  );
}

export async function generatePatientPdfReport(
  params: PatientPdfReportParams
): Promise<{file: File; blob: Blob; filename: string}> {
  const {patient, clinicSettings} = params;

  const customLogo = clinicSettings?.clinic_logo_url || null;
  const resolvedLogo = await resolveSafeLogoPng(customLogo);
  const htmlDoc = buildPatientPdfHtml(params, resolvedLogo);
  const filename = `تقرير_${sanitizePdfPatientName(patient.full_name)}.pdf`;

  return renderHtmlToSinglePageA4Pdf(htmlDoc, filename);
}

export async function generateAccountStatementPdf(
  params: AccountStatementParams
): Promise<{file: File; blob: Blob; filename: string}> {
  const htmlDoc = buildAccountStatementPdfHtml(params);
  const filename = `كشف_حساب_${sanitizePdfPatientName(params.patientName)}.pdf`;

  return renderHtmlToSinglePageA4Pdf(htmlDoc, filename);
}

export function downloadPdfBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
