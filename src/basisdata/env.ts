export interface KonfigurasiEnv {
  port: number;
  supabaseUrl: string;
  supabasePublishableKey: string;
  supabaseSecretKey: string;
  asalWebsite: string[];
  agnesApiKey: string;
  agnesBaseUrl: string;
  googleApiKey: string;
  modelUtama: string;
  modelCadangan: string;
  modelPencarian: string;
  tavilyApiKey: string;
  resendApiKey: string;
  resendFromEmail: string;
  resendReplyDomain: string;
  resendWebhookSecret: string;
  alertWebhookUrl: string;
}

function envIsi(kunci: string, bawaan = ''): string {
  const nilai = process.env[kunci]?.trim();
  return nilai && nilai.length > 0 ? nilai : bawaan;
}

function parsePort(mentah: string, bawaan = 8787): number {
  const angka = Number(mentah);
  return Number.isInteger(angka) && angka >= 1 && angka <= 65_535 ? angka : bawaan;
}

export function bacaEnv(): KonfigurasiEnv {
  const asalMentah = envIsi('ASAL_WEBSITE', 'http://localhost:3000');
  const asalWebsite = asalMentah
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0 && item !== '*');

  const modelCadangan = envIsi('MODEL_CADANGAN', 'gemini-3.8-flash');

  return {
    port: parsePort(envIsi('PORT', '8787')),
    supabaseUrl: envIsi('SUPABASE_URL'),
    supabasePublishableKey: envIsi('SUPABASE_PUBLISHABLE_KEY'),
    supabaseSecretKey: envIsi('SUPABASE_SECRET_KEY'),
    asalWebsite: asalWebsite.length > 0 ? asalWebsite : ['http://localhost:3000'],
    agnesApiKey: envIsi('AGNES_API_KEY'),
    agnesBaseUrl: envIsi('AGNES_BASE_URL', 'https://apihub.agnes-ai.com/v1'),
    googleApiKey: envIsi('GOOGLE_API_KEY'),
    modelUtama: envIsi('MODEL_UTAMA', 'agnes-3.0-flash'),
    modelCadangan,
    modelPencarian: envIsi('MODEL_PENCARIAN', modelCadangan),
    tavilyApiKey: envIsi('TAVILY_API_KEY'),
    resendApiKey: envIsi('RESEND_API_KEY'),
    resendFromEmail: envIsi('RESEND_FROM_EMAIL'),
    resendReplyDomain: envIsi('RESEND_REPLY_DOMAIN'),
    resendWebhookSecret: envIsi('RESEND_WEBHOOK_SECRET'),
    alertWebhookUrl: envIsi('ALERT_WEBHOOK_URL'),
  };
}
