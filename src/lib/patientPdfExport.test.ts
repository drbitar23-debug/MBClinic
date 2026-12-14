import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAccountStatementPdfHtml,
  buildAccountStatementText,
  buildPatientPdfHtml,
  buildPatientWhatsAppSummaryText,
  buildSimplePdfTreatmentRows,
  computeSinglePageA4Placement,
} from './patientPdfExport';
import type {Clinic, ClinicSettings, DentalChartEntry, Patient} from '../types/clinic';

const samplePatient: Patient = {
  id: 'p-1',
  clinic_id: 'c-1',
  full_name: 'أحمد العلي',
  phone: '+963933112233',
  gender: 'male',
  birth_date: '1994-03-15',
  medical_history: 'لا يوجد أمراض مزمنة',
  notes: 'يرجى متابعة جلسة التلبيس بعد أسبوع',
  created_at: '2026-05-10T10:00:00Z',
};

const sampleClinic: Clinic = {
  id: 'c-1',
  name: 'عيادة النخبة لطب الأسنان',
  phone: '+963944112233',
  address: 'دمشق - المزة',
  created_at: '2026-01-01T10:00:00Z',
};

const sampleSettings: ClinicSettings = {
  clinic_id: 'c-1',
  usd_to_syp: 15000,
  clinic_display_name: 'عيادة النخبة لطب الأسنان',
  clinic_address: 'دمشق - المزة',
  whatsapp_number: '+963944112233',
};

const sampleChart: DentalChartEntry[] = [
  {
    id: 'ch-1',
    clinic_id: 'c-1',
    patient_id: 'p-1',
    tooth_number: 46,
    condition: 'rct',
    surface: 'O,M',
    notes: 'جلسة معالجة عصب مكتملة',
    updated_at: '2026-12-10T10:00:00Z',
  },
  {
    id: 'ch-2',
    clinic_id: 'c-1',
    patient_id: 'p-1',
    tooth_number: 14,
    condition: 'filling',
    surface: 'D',
    notes: 'حشوة تجميلية',
    updated_at: '2026-12-11T10:00:00Z',
  },
];

test('buildSimplePdfTreatmentRows produces clean tooth + treatment rows without duplicating billed teeth', () => {
  const rows = buildSimplePdfTreatmentRows(
    [
      {
        description: '46 - علاج عصب',
        sublabel: 'جلسة أولى',
        price: 50,
        currency: 'USD',
      },
    ],
    sampleChart
  );

  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, '46 - علاج عصب');
  assert.equal(rows[0].costText, '50$');
  assert.equal(rows[1].title, '14 - حشوة');
  assert.equal(rows[1].costText, '—');
});

test('buildPatientPdfHtml omits visual dental chart diagram and tables, keeps required sections, English digits, and no exchange rate', () => {
  const html = buildPatientPdfHtml(
    {
      patient: samplePatient,
      clinic: sampleClinic,
      clinicSettings: sampleSettings,
      clinicDisplayName: 'عيادة النخبة لطب الأسنان',
      chartEntries: sampleChart,
      items: [
        {
          description: '46 - علاج عصب',
          sublabel: '',
          price: 50,
          currency: 'USD',
        },
        {
          description: 'تنظيف وتلميع الأسنان',
          sublabel: 'جلسة وقائية',
          price: 300000,
          currency: 'ل.س',
        },
      ],
      financialSummary: {
        subtotalSyp: 300000,
        subtotalUsd: 50,
        discountPercent: 10,
        discountValueSyp: 30000,
        discountValueUsd: 5,
        discountedTotalSyp: 270000,
        discountedTotalUsd: 45,
        totalPaidSyp: 150000,
        totalPaidUsd: 25,
        remainingSyp: 120000,
        remainingUsd: 20,
      },
    },
    'data:image/png;base64,AAA',
    '2026-12-13T10:00:00Z'
  );

  // Required sections
  assert.ok(html.includes('عيادة النخبة لطب الأسنان'));
  assert.ok(html.includes('+963944112233'));
  assert.ok(html.includes('دمشق - المزة'));
  assert.ok(html.includes('أحمد العلي'));
  assert.ok(html.includes('الملاحظات'));
  assert.ok(html.includes('46 - علاج عصب'));
  assert.ok(html.includes('50$'));
  assert.ok(html.includes('14 - حشوة'));
  assert.ok(html.includes('الملخص المالي'));
  assert.ok(html.includes('الحسم (10%)'));
  assert.ok(html.includes('المدفوع'));
  assert.ok(html.includes('المتبقي'));
  assert.ok(
    html.includes(
      'شكراً لزيارتكم وثقتكم بعيادتنا. نسعد دائماً بخدمتكم ونتمنى لكم دوام الصحة والابتسامة الجميلة.'
    )
  );

  // Visual dental chart graphic & dense tables removed
  assert.equal(html.includes('الفك العلوي'), false);
  assert.equal(html.includes('الفك السفلي'), false);
  assert.equal(html.includes('<table'), false);

  // No clinic exchange rate anywhere
  assert.equal(html.includes('سعر الصرف'), false);
  assert.equal(html.includes('15,000'), false);
  assert.equal(html.includes('15000'), false);

  // No Eastern Arabic digits
  assert.equal(/[٠-٩۰-۹]/.test(html), false);
});

test('computeSinglePageA4Placement scales tall reports strictly onto 1 single A4 page', () => {
  // Normal short report (794px wide x 900px tall -> fits inside 210x297mm)
  const fitNormal = computeSinglePageA4Placement(1588, 1800);
  assert.equal(fitNormal.drawWidthMm, 210);
  assert.ok(fitNormal.drawHeightMm <= 297);
  assert.equal(fitNormal.offsetX, 0);

  // Extra tall report with many treatments (e.g. 1588px wide x 3200px tall)
  const fitTall = computeSinglePageA4Placement(1588, 3200);
  assert.equal(fitTall.drawHeightMm, 297);
  assert.ok(fitTall.drawWidthMm < 210);
  assert.ok(fitTall.offsetX > 0);
});

test('WhatsApp summary excludes exchange rate and uses English digits', () => {
  const waText = buildPatientWhatsAppSummaryText({
    patient: samplePatient,
    clinicDisplayName: 'عيادة النخبة لطب الأسنان',
    clinicPhone: '+963944112233',
    clinicAddress: 'دمشق - المزة',
    chartEntriesCount: 2,
    financialSummary: {
      subtotalSyp: 0,
      subtotalUsd: 50,
      discountPercent: 0,
      discountValueSyp: 0,
      discountValueUsd: 0,
      discountedTotalSyp: 0,
      discountedTotalUsd: 50,
      totalPaidSyp: 0,
      totalPaidUsd: 25,
      remainingSyp: 0,
      remainingUsd: 25,
    },
  });

  assert.equal(waText.includes('سعر الصرف'), false);
  assert.equal(/[٠-٩۰-۹]/.test(waText), false);
});

test('buildAccountStatementText and buildAccountStatementPdfHtml contain itemized payments, totals, appreciation, 24h note, and ONLY strict minimal scope', () => {
  const withDiscountSummary = {
    subtotalSyp: 300000,
    subtotalUsd: 100,
    discountPercent: 10,
    discountValueSyp: 30000,
    discountValueUsd: 10,
    discountedTotalSyp: 270000,
    discountedTotalUsd: 90,
    totalPaidSyp: 150000,
    totalPaidUsd: 50,
    remainingSyp: 120000,
    remainingUsd: 40,
  };

  const samplePayments = [
    {date: '2026-12-05T10:00:00Z', amount: 150000, currency: 'ل.س' as const},
    {date: '2026-12-12T14:30:00Z', amount: 50, currency: 'USD' as const},
  ];

  const text = buildAccountStatementText({
    patientName: 'أحمد العلي',
    payments: samplePayments,
    financialSummary: withDiscountSummary,
  });
  const html = buildAccountStatementPdfHtml({
    patientName: 'أحمد العلي',
    payments: samplePayments,
    financialSummary: withDiscountSummary,
  });

  for (const output of [text, html]) {
    assert.ok(output.includes('كشف حساب'));
    assert.ok(output.includes('اسم المريض'));
    assert.ok(output.includes('أحمد العلي'));
    assert.ok(output.includes('الدفعات المستلمة'));
    assert.ok(output.includes('150,000 ل.س'));
    assert.ok(output.includes('50 USD'));
    assert.ok(output.includes('2026'));
    assert.ok(output.includes('5'));
    assert.ok(output.includes('12'));
    assert.ok(output.includes('الإجمالي'));
    assert.ok(output.includes('300,000 ل.س + 100 USD'));
    assert.ok(output.includes('الحسم (10%)'));
    assert.ok(output.includes('30,000 ل.س + 10 USD'));
    assert.ok(output.includes('مجموع المدفوع'));
    assert.ok(output.includes('150,000 ل.س + 50 USD'));
    assert.ok(output.includes('المتبقي'));
    assert.ok(output.includes('120,000 ل.س + 40 USD'));
    assert.ok(
      output.includes(
        'شكراً لتسديدكم وتواصلكم الدائم معنا، ونسعد دائماً بخدمتكم.'
      )
    );
    assert.ok(output.includes('يرجى تدقيق الحساب خلال مدة 24 ساعة'));

    // Strictly excluded content
    const visibleText = output
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    assert.equal(visibleText.includes('الملاحظات'), false);
    assert.equal(visibleText.includes('سعر الصرف'), false);
    assert.equal(visibleText.includes('مخطط الأسنان'), false);
    assert.equal(visibleText.includes('علاج عصب'), false);
    assert.equal(visibleText.includes('46'), false);
    assert.equal(visibleText.includes('شكراً لزيارتكم'), false);
    assert.equal(visibleText.includes('دمشق'), false);
    assert.equal(/[٠-٩۰-۹]/.test(output), false);
  }

  // Discount row omitted when discountPercent === 0
  const noDiscountText = buildAccountStatementText({
    patientName: 'سارة محمد',
    payments: [],
    financialSummary: {
      ...withDiscountSummary,
      discountPercent: 0,
      discountValueSyp: 0,
      discountValueUsd: 0,
    },
  });
  const noDiscountHtml = buildAccountStatementPdfHtml({
    patientName: 'سارة محمد',
    payments: [],
    financialSummary: {
      ...withDiscountSummary,
      discountPercent: 0,
      discountValueSyp: 0,
      discountValueUsd: 0,
    },
  });
  assert.equal(noDiscountText.includes('الحسم'), false);
  assert.equal(noDiscountHtml.includes('الحسم'), false);
  assert.ok(noDiscountText.includes('لا توجد دفعات مسجلة حتى الآن.'));
  assert.ok(noDiscountHtml.includes('لا توجد دفعات مسجلة حتى الآن.'));
});

test('Account statement and PDF report format large and decimal financial amounts with thousands commas', () => {
  const statement = buildAccountStatementText({
    patientName: 'كريم الحسن',
    payments: [
      {date: '2026-12-10T10:00:00Z', amount: 1250000, currency: 'ل.س'},
      {date: '2026-12-11T10:00:00Z', amount: 1250.5, currency: 'USD'},
    ],
    financialSummary: {
      subtotalSyp: 2500000,
      subtotalUsd: 1500.75,
      discountPercent: 0,
      discountValueSyp: 0,
      discountValueUsd: 0,
      discountedTotalSyp: 2500000,
      discountedTotalUsd: 1500.75,
      totalPaidSyp: 1250000,
      totalPaidUsd: 1250.5,
      remainingSyp: 1250000,
      remainingUsd: 250.25,
    },
  });

  assert.ok(statement.includes('1,250,000 ل.س'));
  assert.ok(statement.includes('1,250.50 USD'));
  assert.ok(statement.includes('2,500,000 ل.س + 1,500.75 USD'));
  assert.ok(statement.includes('250.25 USD'));

  const rows = buildSimplePdfTreatmentRows(
    [
      {
        description: '36 - زرعة سنية',
        sublabel: '',
        price: 1250.5,
        currency: 'USD',
      },
      {
        description: 'تنظيف',
        sublabel: '',
        price: 25500,
        currency: 'ل.س',
      },
    ],
    []
  );
  assert.equal(rows[0].costText, '1,250.50$');
  assert.equal(rows[1].costText, '25,500 ل.س');
});
