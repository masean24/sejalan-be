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

export function bacaEnv(): KonfigurasiEnv {
  const asalMentah = process.env.ASAL_WEBSITE ?? 'http://localhost:3000';
  const asalWebsite = asalMentah
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item !== '*');

  return {
    port: Number(process.env.PORT ?? 8787),
    supabaseUrl: process.env.SUPABASE_URL ?? '',
    supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
    supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? '',
    asalWebsite: asalWebsite.length > 0 ? asalWebsite : ['http://localhost:3000'],
    agnesApiKey: process.env.AGNES_API_KEY ?? '',
    agnesBaseUrl: process.env.AGNES_BASE_URL ?? 'https://apihub.agnes-ai.com/v1',
    googleApiKey: process.env.GOOGLE_API_KEY ?? '',
    modelUtama: process.env.MODEL_UTAMA ?? 'agnes-3.0-flash',
    modelCadangan: process.env.MODEL_CADANGAN ?? 'gemini-3.8-flash',
    modelPencarian:
      process.env.MODEL_PENCARIAN ?? process.env.MODEL_CADANGAN ?? 'gemini-3.8-flash',
    tavilyApiKey: process.env.TAVILY_API_KEY ?? '',
    resendApiKey: process.env.RESEND_API_KEY ?? '',
    resendFromEmail: process.env.RESEND_FROM_EMAIL ?? '',
    resendReplyDomain: process.env.RESEND_REPLY_DOMAIN ?? '',
    resendWebhookSecret: process.env.RESEND_WEBHOOK_SECRET ?? '',
    alertWebhookUrl: process.env.ALERT_WEBHOOK_URL ?? '',
  };
}
