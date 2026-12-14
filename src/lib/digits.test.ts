import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanWhatsAppPhone,
  formatCurrency,
  formatCurrencyAmountsInText,
  formatDateAr,
  formatDateTimeAr,
  formatEditableNumberInput,
  formatNumberEn,
  formatTimeAr,
  parseSafeNumber,
  parseStrictNumber,
  stripNumericCommas,
  toEnglishDigits,
} from '../types/clinic';
import {
  isPhoneLikeIdentifier,
  normalizePhoneForClinicAuth,
} from './subscription';

const EASTERN_ARABIC_DIGITS_REGEX = /[\u0660-\u0669\u06F0-\u06F9]/;

test('toEnglishDigits converts Eastern Arabic and Extended Arabic-Indic digits to 0-9', () => {
  assert.equal(toEnglishDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(toEnglishDigits('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
  assert.equal(toEnglishDigits('السن ٦٤ نخر بمبلغ ١٥٠,٠٠٠ ل.س'), 'السن 64 نخر بمبلغ 150,000 ل.س');
  assert.equal(toEnglishDigits(null), '');
});

test('Arabic date, time, currency, and number formatters never output Eastern Arabic digits and group thousands', () => {
  const sampleIso = '2026-12-14T19:57:00.000Z';

  const dateText = formatDateAr(sampleIso);
  const timeText = formatTimeAr(sampleIso);
  const dateTimeText = formatDateTimeAr(sampleIso);
  const sypText = formatCurrency(150000, 'ل.س');
  const usdText = formatCurrency(45.5, 'USD');
  const numText = formatNumberEn(1234567.89);

  for (const text of [dateText, timeText, dateTimeText, sypText, usdText, numText]) {
    assert.equal(
      EASTERN_ARABIC_DIGITS_REGEX.test(text),
      false,
      `Expected Western digits only, got: ${text}`
    );
    assert.match(text, /[0-9]/);
  }

  assert.match(dateText, /2026/);
  assert.equal(sypText, '150,000 ل.س');
  assert.equal(usdText, '45.50 USD');
  assert.equal(formatCurrency(1000, 'ل.س'), '1,000 ل.س');
  assert.equal(formatCurrency(25500, 'ل.س'), '25,500 ل.س');
  assert.equal(formatCurrency(1250000, 'ل.س'), '1,250,000 ل.س');
  assert.equal(formatCurrency(1250.5, 'USD'), '1,250.50 USD');
  assert.equal(formatCurrency(-25500, 'ل.س'), '-25,500 ل.س');
  assert.equal(formatCurrency(-1250.25, 'USD'), '-1,250.25 USD');
  assert.equal(formatCurrency(-0.00000001, 'ل.س'), '0 ل.س');
});

test('stripNumericCommas, parseStrictNumber, parseSafeNumber, and formatEditableNumberInput handle commas cleanly', () => {
  assert.equal(stripNumericCommas('1,250,000'), '1250000');
  assert.equal(stripNumericCommas('١٢,٥٠٠.٥٠'), '12500.50');
  assert.equal(parseStrictNumber('25,500'), 25500);
  assert.equal(parseStrictNumber('1,250.50'), 1250.5);
  assert.equal(parseStrictNumber('١,٠٠٠'), 1000);
  assert.equal(Number.isNaN(parseStrictNumber('')), true);
  assert.equal(parseSafeNumber('1,250,000', 0), 1250000);
  assert.equal(parseSafeNumber('', 0), 0);

  assert.equal(formatEditableNumberInput('1000'), '1,000');
  assert.equal(formatEditableNumberInput('25500'), '25,500');
  assert.equal(formatEditableNumberInput('1250000'), '1,250,000');
  assert.equal(formatEditableNumberInput('1250.'), '1,250.');
  assert.equal(formatEditableNumberInput('1250.50'), '1,250.50');
  assert.equal(formatEditableNumberInput('١٢٥٠٠.٥'), '12,500.5');
  assert.equal(formatEditableNumberInput(15000), '15,000');
  assert.equal(formatEditableNumberInput(''), '');
});

test('formatCurrencyAmountsInText formats AI financial amounts while preserving dates, teeth, and phones', () => {
  const sample =
    'بتاريخ 2026-12-13 للسن 36 (هاتف 0949936706): المتبقي 25500 ل.س، ودفعة 1250.5 USD، وقيمة $2500، وصافي الربح 1250000 ليرة سورية.';
  const out = formatCurrencyAmountsInText(sample);
  assert.ok(out.includes('2026-12-13'));
  assert.ok(out.includes('للسن 36'));
  assert.ok(out.includes('0949936706'));
  assert.ok(out.includes('25,500 ل.س'));
  assert.ok(out.includes('1,250.5 USD'));
  assert.ok(out.includes('$2,500'));
  assert.ok(out.includes('1,250,000 ليرة سورية'));
});

test('Phone normalization handles Eastern Arabic digits cleanly', () => {
  assert.equal(cleanWhatsAppPhone('٠٠٩٦٣٩٤٩٩٣٦٧٠٦'), '963949936706');
  assert.equal(normalizePhoneForClinicAuth('٠٩٤٩٩٣٦٧٠٦'), '963949936706');
  assert.equal(isPhoneLikeIdentifier('٠٩٤٩٩٣٦٧٠٦'), true);
});
