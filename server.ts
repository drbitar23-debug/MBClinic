import 'dotenv/config';
import express from 'express';
import type {Request, Response} from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createClient} from '@supabase/supabase-js';
import type {SupabaseClient} from '@supabase/supabase-js';
import {GoogleGenAI, Type} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL_FALLBACKS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
] as const;

function toEnglishDigits(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

function groupPlainDecimalToken(token: string): string {
  const raw = toEnglishDigits(token).replace(/,/g, '');
  const dotIdx = raw.indexOf('.');
  if (dotIdx === -1) {
    return raw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const intPart = raw.slice(0, dotIdx);
  const decPart = raw.slice(dotIdx + 1);
  return `${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decPart}`;
}

function formatCurrencyAmountsInText(text: string): string {
  const normalized = toEnglishDigits(text);
  let formatted = normalized.replace(
    /(^|[^\d.\-])(\d+(?:,\d{3})*(?:\.\d+)?)(\s*(?:ل\.س|ليرة(?:\s+سورية)?|USD|دولار(?:\s+أمريكي)?|\$))/g,
    (_m, prefix: string, num: string, unit: string) =>
      `${prefix}${groupPlainDecimalToken(num)}${unit}`
  );
  formatted = formatted.replace(
    /(\$\s*)(\d+(?:,\d{3})*(?:\.\d+)?)(?![\d.])/g,
    (_m, prefix: string, num: string) =>
      `${prefix}${groupPlainDecimalToken(num)}`
  );
  return formatted;
}

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL || 'https://qqeaiwwmurwxqycfbrqh.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_P3AxVd5JTtakFxaVmFxIoQ_tinEmgo2';

const VALID_TOOTH_NUMBERS = new Set<number>([
  11, 12, 13, 14, 15, 16, 17, 18,
  21, 22, 23, 24, 25, 26, 27, 28,
  31, 32, 33, 34, 35, 36, 37, 38,
  41, 42, 43, 44, 45, 46, 47, 48,
  51, 52, 53, 54, 55,
  61, 62, 63, 64, 65,
  71, 72, 73, 74, 75,
  81, 82, 83, 84, 85,
]);

const VALID_CONDITIONS = new Set<string>([
  'healthy',
  'caries',
  'filling',
  'crown',
  'missing',
  'rct',
  'implant',
]);

interface VerifiedClinicCaller {
  userId: string;
  email: string | null;
  role: 'owner' | 'staff';
  clinicId: string | null;
  canUseAi: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: SupabaseClient<any>;
}

interface PricingOptionInput {
  id: string;
  name: string;
  category: string;
  patient_price: number;
  currency: string;
}

interface ChatHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ParsedGeminiError {
  status: number | null;
  apiStatus: string;
  message: string;
}

function parseGeminiError(err: unknown): ParsedGeminiError {
  const errObj =
    err && typeof err === 'object' ? (err as Record<string, unknown>) : {};
  let status = typeof errObj.status === 'number' ? errObj.status : null;
  let apiStatus = '';
  let message = err instanceof Error ? err.message : String(err ?? '');

  const jsonStart = message.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(message.slice(jsonStart)) as {
        error?: {code?: number; status?: string; message?: string};
      };
      if (parsed?.error) {
        if (typeof parsed.error.code === 'number') {
          status = parsed.error.code;
        }
        if (typeof parsed.error.status === 'string') {
          apiStatus = parsed.error.status;
        }
        if (typeof parsed.error.message === 'string') {
          message = parsed.error.message;
        }
      }
    } catch {
      // Non-JSON error message
    }
  }

  return {status, apiStatus, message};
}

function isAuthGeminiError(parsed: ParsedGeminiError): boolean {
  const upperMsg = parsed.message.toUpperCase();
  const upperStatus = parsed.apiStatus.toUpperCase();
  return (
    parsed.status === 401 ||
    parsed.status === 403 ||
    upperStatus === 'PERMISSION_DENIED' ||
    upperStatus === 'UNAUTHENTICATED' ||
    upperMsg.includes('API_KEY_INVALID') ||
    upperMsg.includes('API KEY NOT VALID')
  );
}

function isTransientRetryableError(parsed: ParsedGeminiError): boolean {
  const lower = parsed.message.toLowerCase();
  const upperStatus = parsed.apiStatus.toUpperCase();
  return (
    parsed.status === 503 ||
    parsed.status === 500 ||
    parsed.status === 502 ||
    parsed.status === 504 ||
    parsed.status === 429 ||
    upperStatus === 'UNAVAILABLE' ||
    upperStatus === 'RESOURCE_EXHAUSTED' ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('unavailable') ||
    lower.includes('temporarily') ||
    lower.includes('timeout') ||
    lower.includes('fetch failed')
  );
}

function formatGeminiErrorForClient(err: unknown): {
  httpStatus: number;
  message: string;
} {
  const parsed = parseGeminiError(err);
  const upperStatus = parsed.apiStatus.toUpperCase();
  const lower = parsed.message.toLowerCase();

  if (isAuthGeminiError(parsed)) {
    return {
      httpStatus: 503,
      message:
        'خدمة الذكاء الاصطناعي غير متاحة حالياً بسبب إعدادات مفتاح الربط على الخادم.',
    };
  }
  if (
    parsed.status === 429 ||
    upperStatus === 'RESOURCE_EXHAUSTED' ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      httpStatus: 429,
      message:
        'تم تجاوز الحد المؤقت للطلبات، يرجى الانتظار بضع ثوانٍ ثم المحاولة مجدداً.',
    };
  }
  if (
    parsed.status === 503 ||
    upperStatus === 'UNAVAILABLE' ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('unavailable')
  ) {
    return {
      httpStatus: 503,
      message: 'الخدمة مشغولة حالياً، يرجى المحاولة بعد ثوانٍ.',
    };
  }
  if (parsed.status === 400 || upperStatus === 'INVALID_ARGUMENT') {
    return {
      httpStatus: 502,
      message: 'تعذر معالجة الطلب حالياً، يرجى إعادة الصياغة والمحاولة مجدداً.',
    };
  }
  return {
    httpStatus: 502,
    message: 'تعذر الاتصال بالمساعد الذكي حالياً، يرجى المحاولة بعد قليل.',
  };
}

async function generateWithFallbackAndRetry(
  endpointLabel: string,
  invokeForModel: (
    model: string
  ) => ReturnType<GoogleGenAI['models']['generateContent']>
) {
  let lastError: unknown = null;

  for (const model of GEMINI_MODEL_FALLBACKS) {
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await invokeForModel(model);
      } catch (err) {
        lastError = err;
        const parsed = parseGeminiError(err);
        console.error(
          `[Gemini:${endpointLabel}] model=${model} attempt=${attempt} status=${
            parsed.status ?? 'unknown'
          } apiStatus=${parsed.apiStatus || 'none'} msg=${parsed.message}`
        );

        if (isAuthGeminiError(parsed)) {
          throw err;
        }

        if (isTransientRetryableError(parsed) && attempt < maxAttempts) {
          await delayMs(500);
          continue;
        }

        break;
      }
    }
  }

  throw lastError ?? new Error('All Gemini fallback models failed.');
}

async function verifyCaller(req: Request): Promise<VerifiedClinicCaller | null> {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1]?.trim();
  if (!token) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = createClient<any>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const {data: userData, error: userErr} = await client.auth.getUser(token);
  if (userErr || !userData?.user) {
    return null;
  }

  const {data: profile} = await client
    .from('profiles')
    .select('*')
    .eq('id', userData.user.id)
    .maybeSingle();

  const role: 'owner' | 'staff' =
    profile?.role === 'owner' ? 'owner' : 'staff';

  const perms =
    profile &&
    typeof profile.permissions === 'object' &&
    profile.permissions !== null
      ? (profile.permissions as Record<string, unknown>)
      : null;

  const canUseAi =
    role === 'owner'
      ? true
      : perms && typeof perms.can_use_ai === 'boolean'
      ? perms.can_use_ai
      : true;

  return {
    userId: userData.user.id,
    email: typeof userData.user.email === 'string' ? userData.user.email : null,
    role,
    clinicId: typeof profile?.clinic_id === 'string' ? profile.clinic_id : null,
    canUseAi,
    client,
  };
}

interface ResolvedSubscriptionPlan {
  code: string;
  status: 'lifetime' | 'trial' | 'active';
  planLabel: string;
  durationDays: number | null;
  isLifetime: boolean;
}

function resolveSubscriptionCode(rawCode: string): ResolvedSubscriptionPlan | null {
  const code = rawCode.trim().toUpperCase();
  if (!code || code.length > 64) return null;

  const lifetimeEnv = (process.env.OWNER_LIFETIME_CODE || '').trim().toUpperCase();
  if (lifetimeEnv && code === lifetimeEnv) {
    return {
      code,
      status: 'lifetime',
      planLabel: 'دائم مدى الحياة',
      durationDays: null,
      isLifetime: true,
    };
  }

  const customMapRaw = (process.env.SUBSCRIPTION_CODES || '').trim();
  if (customMapRaw) {
    for (const pair of customMapRaw.split(',')) {
      const [rawKey, rawDuration] = pair.split(':').map((s) => s.trim());
      if (!rawKey || !rawDuration) continue;
      if (rawKey.toUpperCase() === code) {
        if (rawDuration.toLowerCase() === 'lifetime') {
          return {
            code,
            status: 'lifetime',
            planLabel: 'دائم مدى الحياة',
            durationDays: null,
            isLifetime: true,
          };
        }
        const days = Number(rawDuration);
        if (Number.isFinite(days) && days > 0) {
          const isTrial = days <= 30 && code.includes('TRIAL');
          return {
            code,
            status: isTrial ? 'trial' : 'active',
            planLabel: isTrial
              ? `تجربة ${days} يوم`
              : days >= 360
              ? 'اشتراك سنوي'
              : `اشتراك ${days} يوم`,
            durationDays: Math.round(days),
            isLifetime: false,
          };
        }
      }
    }
  }

  const trialCodes = new Set([
    'TRIAL30',
    'TRIAL-30',
    'MB-TRIAL-30',
    'FREE30',
    'MB-FREE-30',
  ]);
  if (trialCodes.has(code)) {
    return {
      code,
      status: 'trial',
      planLabel: 'تجربة 30 يوم',
      durationDays: 30,
      isLifetime: false,
    };
  }

  const annualCodes = new Set([
    'ANNUAL365',
    'ANNUAL-365',
    'YEAR365',
    'MB-YEAR-365',
    'MB-365',
    'PRO365',
  ]);
  if (annualCodes.has(code)) {
    return {
      code,
      status: 'active',
      planLabel: 'اشتراك سنوي',
      durationDays: 365,
      isLifetime: false,
    };
  }

  const monthlyCodes = new Set(['MONTH30', 'MB-MONTH-30', 'RENEW30']);
  if (monthlyCodes.has(code)) {
    return {
      code,
      status: 'active',
      planLabel: 'اشتراك شهري (30 يوم)',
      durationDays: 30,
      isLifetime: false,
    };
  }

  return null;
}

function sanitizePricingOptions(raw: unknown): PricingOptionInput[] {
  if (!Array.isArray(raw)) return [];
  const safe: PricingOptionInput[] = [];
  for (const entry of raw.slice(0, 120)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.slice(0, 80) : '';
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 140) : '';
    const category =
      typeof obj.category === 'string' ? obj.category.slice(0, 40) : 'treatment';
    const price = Number(obj.patient_price);
    const currency =
      obj.currency === 'USD' || obj.currency === '$' ? 'USD' : 'ل.س';
    if (!name) continue;
    safe.push({
      id,
      name,
      category,
      patient_price: Number.isFinite(price) && price >= 0 ? price : 0,
      currency,
    });
  }
  return safe;
}

function sanitizeClinicContextForRole(
  rawContext: unknown,
  role: 'owner' | 'staff'
): Record<string, unknown> {
  if (!rawContext || typeof rawContext !== 'object') {
    return {};
  }
  const source = rawContext as Record<string, unknown>;
  const safeBase: Record<string, unknown> = {
    clinicName: source.clinicName ?? null,
    todayDate: source.todayDate ?? null,
    tomorrowDate: source.tomorrowDate ?? null,
    currentUserRole: role,
    appointmentsSummary: source.appointmentsSummary ?? null,
    patientsWithBalances: source.patientsWithBalances ?? null,
    inventorySummary: source.inventorySummary ?? null,
    labOrdersSummary: source.labOrdersSummary ?? null,
    pricingCatalog: sanitizePricingOptions(source.pricingCatalog),
  };

  if (role === 'owner') {
    safeBase.ownerFinancials = source.ownerFinancials ?? null;
    safeBase.exchangeRateUsdToSyp = source.exchangeRateUsdToSyp ?? null;
  }

  return safeBase;
}

function parseJsonSafe(rawText: string | undefined): Record<string, unknown> | null {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const clean = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(clean);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '1mb'}));

  app.post('/api/ai/parse-tooth', async (req: Request, res: Response) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        res.status(401).json({
          error: 'يرجى تسجيل الدخول لاستخدام ميزة التحليل الصوتي والذكي.',
        });
        return;
      }
      if (!caller.canUseAi) {
        res.status(403).json({
          error: 'لا تملك صلاحية استخدام المساعد الذكي أو الإدخال الصوتي.',
        });
        return;
      }

      const body = req.body as Record<string, unknown> | undefined;
      const transcript =
        typeof body?.transcript === 'string'
          ? toEnglishDigits(body.transcript).trim()
          : '';
      if (!transcript) {
        res.status(400).json({
          error: 'يرجى التحدث أو كتابة وصف المعالجة ورقم السن أولاً.',
        });
        return;
      }
      if (transcript.length > 500) {
        res.status(400).json({
          error: 'النص المدخل طويل جداً، يرجى اختصار وصف السن والمعالجة.',
        });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'خدمة الذكاء الاصطناعي غير مفعلة حالياً لعدم توفر مفتاح GEMINI_API_KEY على الخادم.',
        });
        return;
      }

      const pricingOptions = sanitizePricingOptions(body?.pricingOptions);
      const pricingText =
        pricingOptions.length > 0
          ? pricingOptions
              .map(
                (p) =>
                  `- id="${p.id}" | name="${p.name}" | category="${p.category}" | price=${p.patient_price} ${p.currency}`
              )
              .join('\n')
          : 'لا توجد بنود تسعير معرفة.';

      const systemInstruction = `أنت محلل طبي سني متخصص لقراءة عبارات أطباء الأسنان بالعربية العامية أو الفصحى وتحويلها إلى سجل مخطط أسنان بنظام FDI.
- أرقام الأسنان الدائمة الصالحة (FDI): 11-18، 21-28، 31-38، 41-48.
- أرقام الأسنان اللبنية للأطفال الصالحة (FDI): 51-55، 61-65، 71-75، 81-85.
- حالات السن الصالحة فقط هي:
  * caries: تسوس، نخر، سوسة
  * filling: حشوة، حشو، ضوئية، كومبوزيت، أملغم، ترميم
  * crown: تاج، تلبيس، زيركون، بورسلين، إيماكس، فينير، جسر
  * rct: عصب، معالجة لبية، سحب عصب، قناة جذر
  * missing: قلع، خلع، مفقود
  * implant: زراعة، زرع، غرسة
  * healthy: سليم
- الأسطح الصالحة (surface): قائمة مفصولة بفواصل من الأحرف اللاتينية O, M, D, B, L فقط أو null.
- إذا ذكرت قائمة أسعار العيادة، طابق أقرب بند متوافق وأعد matchedPricingId و price و currency الخاصة به بدقة. إذا لم يطابق أي بند أعد matchedPricingId = null.
- أرجع JSON فقط مطابق للمخطط المطلوب.`;

      const prompt = `النص المدخل من الطبيب:
"${transcript}"

قائمة تسعير العيادة المتاحة:
${pricingText}`;

      const response = await generateWithFallbackAndRetry('parse-tooth', (model) =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              toothNumber: {
                type: Type.INTEGER,
                nullable: true,
                description:
                  'رقم السن بنظام FDI (11-48 للأسنان الدائمة أو 51-85 للأسنان اللبنية) أو null إذا لم يُذكر رقم صالح',
              },
              condition: {
                type: Type.STRING,
                enum: [
                  'healthy',
                  'caries',
                  'filling',
                  'crown',
                  'missing',
                  'rct',
                  'implant',
                ],
                description: 'الحالة السريرية للسن',
              },
              surface: {
                type: Type.STRING,
                nullable: true,
                description: 'أسطح السن مثل O أو M,O أو null',
              },
              treatmentName: {
                type: Type.STRING,
                description: 'اسم المعالجة أو الإجراء المقترح بالعربية',
              },
              matchedPricingId: {
                type: Type.STRING,
                nullable: true,
                description: 'معرف بند التسعير المطابق من القائمة أو null',
              },
              price: {
                type: Type.NUMBER,
                nullable: true,
                description: 'سعر المريض من قائمة التسعير أو null',
              },
              currency: {
                type: Type.STRING,
                enum: ['ل.س', 'USD'],
                description: 'العملة',
              },
              confidenceNote: {
                type: Type.STRING,
                description: 'ملاحظة قصيرة بالعربية لتوضيح ما تم فهمه',
              },
            },
            required: ['condition', 'treatmentName', 'currency', 'confidenceNote'],
          },
        },
        })
      );

      const parsed = parseJsonSafe(response.text);
      if (!parsed) {
        res.status(502).json({
          error: 'تعذر تفسير استجابة الذكاء الاصطناعي، يرجى إعادة الصياغة.',
        });
        return;
      }

      const rawTooth =
        parsed.toothNumber !== null && parsed.toothNumber !== undefined
          ? Number(parsed.toothNumber)
          : null;
      const validTooth =
        rawTooth !== null && VALID_TOOTH_NUMBERS.has(rawTooth) ? rawTooth : null;

      const rawCondition =
        typeof parsed.condition === 'string' ? parsed.condition : 'caries';
      const validCondition = VALID_CONDITIONS.has(rawCondition)
        ? rawCondition
        : 'caries';

      const matchedById =
        typeof parsed.matchedPricingId === 'string' && parsed.matchedPricingId
          ? pricingOptions.find((p) => p.id === parsed.matchedPricingId)
          : undefined;

      const rawSurface =
        typeof parsed.surface === 'string'
          ? parsed.surface
              .toUpperCase()
              .split(/[,،\s]+/)
              .filter((s) => ['O', 'M', 'D', 'B', 'L'].includes(s))
              .join(',')
          : null;

      res.json({
        toothNumber: validTooth,
        condition: validCondition,
        surface: rawSurface || null,
        treatmentName: toEnglishDigits(
          matchedById?.name ||
            (typeof parsed.treatmentName === 'string' &&
            parsed.treatmentName.trim()
              ? parsed.treatmentName.trim()
              : 'معالجة سنية')
        ),
        matchedPricingId: matchedById?.id || null,
        price:
          matchedById !== undefined
            ? matchedById.patient_price
            : typeof parsed.price === 'number' && Number.isFinite(parsed.price)
            ? parsed.price
            : null,
        currency:
          matchedById?.currency ||
          (parsed.currency === 'USD' ? 'USD' : 'ل.س'),
        confidenceNote: toEnglishDigits(
          typeof parsed.confidenceNote === 'string'
            ? parsed.confidenceNote
            : 'يرجى مراجعة التفاصيل قبل الحفظ.'
        ),
      });
    } catch (err) {
      console.error('[AI parse-tooth error]', err);
      const formatted = formatGeminiErrorForClient(err);
      res.status(formatted.httpStatus).json({error: formatted.message});
    }
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        res.status(401).json({
          error: 'يرجى تسجيل الدخول لاستخدام المساعد الذكي للعيادة.',
        });
        return;
      }
      if (!caller.canUseAi) {
        res.status(403).json({
          error: 'عذراً، صلاحية استخدام المساعد الذكي غير مفعلة لحسابك.',
        });
        return;
      }

      const body = req.body as Record<string, unknown> | undefined;
      const question =
        typeof body?.question === 'string' ? body.question.trim() : '';
      if (!question) {
        res.status(400).json({error: 'يرجى كتابة سؤالك أولاً.'});
        return;
      }
      if (question.length > 2000) {
        res.status(400).json({
          error: 'الرسالة طويلة جداً، يرجى اختصار السؤال.',
        });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'خدمة الذكاء الاصطناعي غير مفعلة حالياً لعدم توفر مفتاح GEMINI_API_KEY على الخادم.',
        });
        return;
      }

      const rawHistory = Array.isArray(body?.history) ? body.history : [];
      const history: ChatHistoryTurn[] = [];
      for (const item of rawHistory.slice(-10)) {
        if (!item || typeof item !== 'object') continue;
        const h = item as Record<string, unknown>;
        if (
          (h.role === 'user' || h.role === 'model') &&
          typeof h.text === 'string' &&
          h.text.trim()
        ) {
          history.push({role: h.role, text: h.text.trim().slice(0, 1500)});
        }
      }

      const safeContext = sanitizeClinicContextForRole(
        body?.clinicContext,
        caller.role
      );

      const privacyDirective =
        caller.role === 'owner'
          ? `المستخدم الحالي هو مالك العيادة (Owner). يمكنك الإجابة على جميع الأسئلة المتعلقة بالمواعيد، الدفعات المتبقية، المخزون والنواقص، وكذلك الوارد الإجمالي، تكاليف المخابر والمشتريات، وصافي المرابح استناداً إلى قسم ownerFinancials في البيانات المرفقة.`
          : `تنبيه خصوصية صارم — المستخدم الحالي هو موظف/عضو فريق (Staff) وليس مالك العيادة:
- يُمنع منعاً باتاً الإفصاح عن أو تقدير أو مناقشة: المرابح / صافي الربح، إجمالي الوارد / دخل العيادة الكلي، تكلفة المخبر (lab_cost)، تكاليف/فواتير المشتريات، رأس المال، أو إعدادات النظام وسعر الصرف.
- إذا سأل المستخدم عن المرابح أو الوارد أو تكلفة المخبر أو المشتريات أو رأس المال أو إعدادات المالك، يجب أن تعتذر بأدب وبوضوح بالعربية وتقول: "عذراً، المعلومات المتعلقة بالمرابح والوارد وتكاليف المخابر وإعدادات النظام مخصصة لمالك العيادة فقط." ولا تذكر أي أرقام مالية إجمالية أو تكاليف.`;

      const systemInstruction = `أنت المساعد الذكي لعيادة طب الأسنان (Arabic RTL). أجب دائماً باللغة العربية الواضحة والمهنية وبشكل مختصر ومنظم.
${privacyDirective}

قواعد عامة صارمة:
1. اعتمد فقط على بيانات العيادة الحقيقية المرفقة في السياق ولا تخترع أسماء أو أرقام غير موجودة.
2. لا تقم أبداً بتعديل أو حذف أو حفظ أي سجل في قاعدة البيانات مباشرة؛ إذا طلب المستخدم إضافة معالجة سن، وجّهه لاستخدام بطاقة التأكيد ("تأكيد وإضافة للمخطط") أو حدد التفاصيل المقترحة دون تنفيذ تلقائي.
3. بالنسبة لنواقص المخزون، انتبه أن العنصر يُعد ناقصاً فقط عندما تكون الكمية أقل من الحد الأدنى (quantity < min_threshold).
4. عند عرض التواريخ والأوقات أو المبالغ، اعرضها بشكل منسق ومقروء بالعربية مع الحفاظ على الأرقام والعملات بوضوح، والتزم دائماً بوضع فاصلة الآلاف كل 3 أرقام لجميع المبالغ والأرقام المالية والمحاسبية (مثال: 1,000 أو 25,500 أو 1,250,000 أو 1,250.50).
5. التزم دائماً باستخدام الأرقام الإنجليزية الغربية (0123456789) فقط في جميع الأرقام والأسعار والتواريخ والأوقات وأرقام الهواتف والأسنان والترقيم، ولا تستخدم الأرقام العربية الشرقية (٠١٢٣٤٥٦٧٨٩) نهائياً.`;

      const contents = [
        {
          role: 'user' as const,
          parts: [
            {
              text: `بيانات العيادة الحالية (JSON):\n${JSON.stringify(
                safeContext
              )}`,
            },
          ],
        },
        {
          role: 'model' as const,
          parts: [
            {
              text: 'تم استلام بيانات العيادة وفق صلاحيات المستخدم. تفضل بسؤالك.',
            },
          ],
        },
        ...history.map((turn) => ({
          role: turn.role,
          parts: [{text: turn.text}],
        })),
        {
          role: 'user' as const,
          parts: [{text: question}],
        },
      ];

      const response = await generateWithFallbackAndRetry('chat', (model) =>
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
          },
        })
      );

      const answer = formatCurrencyAmountsInText(
        toEnglishDigits((response.text || '').trim())
      );
      if (!answer) {
        res.status(502).json({
          error: 'لم يتمكن المساعد من توليد إجابة، يرجى إعادة المحاولة.',
        });
        return;
      }

      res.json({answer, role: caller.role});
    } catch (err) {
      console.error('[AI chat error]', err);
      const formatted = formatGeminiErrorForClient(err);
      res.status(formatted.httpStatus).json({error: formatted.message});
    }
  });

  app.post('/api/subscription/verify-code', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const rawCode = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!rawCode) {
      res.status(400).json({
        valid: false,
        error: 'يرجى إدخال كود الدخول / الاشتراك أولاً.',
      });
      return;
    }

    const plan = resolveSubscriptionCode(rawCode);
    if (!plan) {
      res.status(400).json({
        valid: false,
        error:
          'كود الاشتراك غير صالح. تواصل مع خدمة العملاء عبر واتساب (+963949936706) للحصول على كود التفعيل.',
      });
      return;
    }

    res.json({
      valid: true,
      plan,
    });
  });

  app.post('/api/subscription/activate', async (req: Request, res: Response) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        res.status(401).json({
          error: 'يرجى تسجيل الدخول أولاً لتفعيل أو تجديد الاشتراك.',
        });
        return;
      }
      if (!caller.clinicId) {
        res.status(400).json({
          error: 'لا توجد عيادة مرتبطة بهذا الحساب حالياً.',
        });
        return;
      }
      if (caller.role !== 'owner') {
        res.status(403).json({
          error: 'تفعيل أو تجديد اشتراك العيادة متاح لمالك العيادة فقط.',
        });
        return;
      }

      const body = req.body as Record<string, unknown> | undefined;
      const rawCode = typeof body?.code === 'string' ? body.code.trim() : '';
      const plan = resolveSubscriptionCode(rawCode);
      if (!plan) {
        res.status(400).json({
          error:
            'كود التفعيل غير صالح. تواصل مع خدمة العملاء عبر واتساب (+963949936706) للحصول على كود صحيح.',
        });
        return;
      }

      const now = new Date();
      let baseStartMs = now.getTime();
      let startedAtIso = now.toISOString();

      // Check existing subscription to preserve remaining active days when renewing
      const {data: existingSettings} = await caller.client
        .from('clinic_settings')
        .select('*')
        .eq('clinic_id', caller.clinicId)
        .maybeSingle();

      const existingObj = existingSettings as Record<string, unknown> | null;
      if (
        !plan.isLifetime &&
        existingObj &&
        typeof existingObj.subscription_expires_at === 'string'
      ) {
        const existingExpiryMs = new Date(
          existingObj.subscription_expires_at
        ).getTime();
        if (!Number.isNaN(existingExpiryMs) && existingExpiryMs > baseStartMs) {
          baseStartMs = existingExpiryMs;
        }
        if (typeof existingObj.subscription_started_at === 'string') {
          startedAtIso = existingObj.subscription_started_at;
        }
      }

      const expiresAtIso =
        plan.isLifetime || plan.durationDays === null
          ? null
          : new Date(
              baseStartMs + plan.durationDays * 24 * 60 * 60 * 1000
            ).toISOString();

      const subscriptionRecord = {
        is_lifetime: plan.isLifetime,
        subscription_status: plan.status,
        subscription_plan_label: plan.planLabel,
        subscription_code_used: plan.code,
        subscription_started_at: startedAtIso,
        subscription_expires_at: expiresAtIso,
      };

      const candidatePayload: Record<string, unknown> = {
        clinic_id: caller.clinicId,
        ...subscriptionRecord,
        updated_at: now.toISOString(),
      };
      const optionalCols = Object.keys(subscriptionRecord);

      for (let attempt = 0; attempt <= optionalCols.length; attempt += 1) {
        const remainingKeys = Object.keys(candidatePayload).filter(
          (k) => k !== 'clinic_id' && k !== 'updated_at'
        );
        if (remainingKeys.length === 0) break;

        const {error} = await caller.client
          .from('clinic_settings')
          .upsert(candidatePayload, {onConflict: 'clinic_id'});

        if (!error) break;
        const msg = (error.message || '').toLowerCase();
        const isMissingCol =
          error.code === '42703' ||
          error.code === 'PGRST204' ||
          msg.includes('column') ||
          msg.includes('schema cache');
        if (!isMissingCol) break;

        const missingCol = optionalCols.find(
          (col) => col in candidatePayload && msg.includes(col)
        );
        if (missingCol) {
          delete candidatePayload[missingCol];
        } else {
          const fallbackDrop = optionalCols.find((col) => col in candidatePayload);
          if (!fallbackDrop) break;
          delete candidatePayload[fallbackDrop];
        }
      }

      res.json({
        success: true,
        subscription: subscriptionRecord,
      });
    } catch (err) {
      console.error('[Subscription activate error]', err);
      res.status(500).json({
        error: 'حدث خطأ أثناء تفعيل كود الاشتراك، يرجى المحاولة مجدداً.',
      });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*path}', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MB Clinic server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
