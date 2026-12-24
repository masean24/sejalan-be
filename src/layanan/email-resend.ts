import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { bacaEnv } from '../basisdata/env.js';
import { GalatAplikasi } from '../kontrak/umum.js';

export interface HasilKirimEmailResend {
  terkirim: boolean;
  idEmail: string | null;
  alasan?: string;
}

export function cekStatusResend(): {
  aktif: boolean;
  pengirim: string;
  domainBalas: string;
} {
  const env = bacaEnv();
  return {
    aktif: Boolean(env.resendApiKey && env.resendFromEmail),
    pengirim: env.resendFromEmail || 'onboarding@resend.dev',
    domainBalas: env.resendReplyDomain,
  };
}

/**
 * Mengirim email nyata ke vendor melalui Resend REST API (tanpa dependensi tambahan).
 * Menambahkan penanda thread `[SEJALAN:<rencanaId>]` di subjek dan Reply-To agar
 * balasan email vendor otomatis terhubung kembali ke rencana yang tepat.
 */
export async function kirimEmailVendorResend(params: {
  rencanaId: string;
  pesanId: string;
  emailTujuan: string;
  vendorNama: string;
  subjek: string;
  isiTeks: string;
  putaran: number;
}): Promise<HasilKirimEmailResend> {
  const env = bacaEnv();
  if (!env.resendApiKey) {
    return {
      terkirim: false,
      idEmail: null,
      alasan:
        'RESEND_API_KEY belum diisi di environment server. Pesan tetap masuk ke Portal Cosplay Vendor secara instan.',
    };
  }

  const tagRencana = `[SEJALAN:${params.rencanaId.slice(0, 8)}]`;
  const subjekLengkap = params.subjek.includes('[SEJALAN:')
    ? params.subjek
    : `${params.subjek} ${tagRencana}`;

  const replyTo = env.resendReplyDomain
    ? `balas+${params.rencanaId}@${env.resendReplyDomain}`
    : undefined;

  const muatan: Record<string, unknown> = {
    from: env.resendFromEmail || 'Sejalan <onboarding@resend.dev>',
    to: [params.emailTujuan],
    subject: subjekLengkap,
    text: `${params.isiTeks}\n\n---\nDikirim melalui Sejalan (Putaran #${params.putaran}). Balas langsung email ini untuk merespons pasangan.`,
    headers: {
      'X-Sejalan-Rencana-Id': params.rencanaId,
      'X-Sejalan-Putaran': String(params.putaran),
    },
  };
  if (replyTo) muatan.reply_to = replyTo;

  // Resend menolak kiriman ganda dengan kunci yang sama, misalnya setelah percobaan pertama kehabisan waktu
  const sidikTujuan = createHash('sha256')
    .update(params.emailTujuan.trim().toLowerCase())
    .digest('hex')
    .slice(0, 16);

  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `pesan-${params.pesanId}-${sidikTujuan}`,
      },
      body: JSON.stringify(muatan),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    // Jaringan putus atau terlalu lama. Pesan sudah tercatat, jadi hasilnya dilaporkan, bukan dilempar.
    return { terkirim: false, idEmail: null, alasan: 'Layanan email tidak menjawab.' };
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    return {
      terkirim: false,
      idEmail: null,
      alasan: `Resend menolak pengiriman (${res.status}): ${detail.slice(0, 180)}`,
    };
  }

  const json = (await res.json().catch(() => ({}))) as { id?: string };
  return {
    terkirim: true,
    // Tidak boleh null: website membaca email tanpa nomor sebagai email yang gagal dikirim.
    idEmail: json.id ?? 'terkirim-tanpa-nomor',
  };
}

const TOLERANSI_WEBHOOK_DETIK = 5 * 60;

export interface HeaderWebhookEmail {
  rahasia?: string;
  svixId?: string;
  svixTimestamp?: string;
  svixSignature?: string;
}

function samaPersis(a: string, b: string): boolean {
  const kiri = Buffer.from(a);
  const kanan = Buffer.from(b);
  return kiri.length === kanan.length && timingSafeEqual(kiri, kanan);
}

/** Skema tanda tangan Svix yang dipakai Resend: HMAC-SHA256 atas `id.timestamp.body`. */
function tandaTanganSvixSah(header: HeaderWebhookEmail, bodyMentah: string, rahasia: string): boolean {
  const { svixId, svixTimestamp, svixSignature } = header;
  if (!svixId || !svixTimestamp || !svixSignature) return false;

  const waktuKirim = Number(svixTimestamp);
  const selisihDetik = Math.abs(Date.now() / 1000 - waktuKirim);
  if (!Number.isInteger(waktuKirim) || selisihDetik > TOLERANSI_WEBHOOK_DETIK) return false;

  const kunci = Buffer.from(rahasia.replace(/^whsec_/, ''), 'base64');
  if (kunci.length === 0) return false;
  const seharusnya = createHmac('sha256', kunci)
    .update(`${svixId}.${svixTimestamp}.${bodyMentah}`)
    .digest('base64');
  return svixSignature
    .split(' ')
    .some((bagian) => bagian.startsWith('v1,') && samaPersis(bagian.slice(3), seharusnya));
}

/**
 * Memverifikasi webhook email masuk: tanda tangan Svix dari Resend, atau header rahasia
 * `x-sejalan-webhook-secret` untuk penerus email lain. Tanpa `RESEND_WEBHOOK_SECRET` semuanya ditolak.
 */
export function verifikasiRahasiaWebhookEmail(
  header: HeaderWebhookEmail,
  bodyMentah: string,
): boolean {
  const { resendWebhookSecret } = bacaEnv();
  if (!resendWebhookSecret) return false;
  if (header.rahasia && samaPersis(header.rahasia, resendWebhookSecret)) return true;
  return tandaTanganSvixSah(header, bodyMentah, resendWebhookSecret);
}

function teksDariHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Mengambil isi email masuk dari Resend, karena webhook-nya hanya membawa nomor email. */
export async function ambilIsiEmailMasukResend(emailId: string): Promise<string> {
  const { resendApiKey } = bacaEnv();
  let alasan = 'RESEND_API_KEY belum diisi';
  if (resendApiKey) {
    try {
      const res = await fetch(
        `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
        {
          headers: { Authorization: `Bearer ${resendApiKey}` },
          signal: AbortSignal.timeout(12_000),
        },
      );
      if (res.ok) {
        const email = (await res.json()) as { text?: string | null; html?: string | null };
        return email.text?.trim() || teksDariHtml(email.html ?? '');
      }
      alasan = `Resend menjawab ${res.status}`;
    } catch {
      alasan = 'Resend tidak menjawab';
    }
  }
  // Galat 5xx membuat Resend mencoba mengirim webhook ini lagi nanti
  throw new GalatAplikasi('KESALAHAN_SERVER', 'Isi email vendor belum bisa diambil.', 502, alasan);
}

/**
 * Mengekstrak UUID rencana dari alamat `to` (mis. `balas+<uuid>@domain`) atau subjek `[SEJALAN:<prefix>]`.
 */
export function ekstrakRencanaDariEmailMasuk(params: {
  rencana_id?: string;
  to?: string | string[];
  subject?: string;
}): { rencanaIdPenuh?: string; prefixRencana?: string } {
  if (params.rencana_id) {
    return { rencanaIdPenuh: params.rencana_id };
  }
  const daftarTo = Array.isArray(params.to) ? params.to : params.to ? [params.to] : [];
  for (const alamat of daftarTo) {
    const cocokUuid = alamat.match(
      /balas\+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})@/i,
    );
    if (cocokUuid?.[1]) {
      return { rencanaIdPenuh: cocokUuid[1] };
    }
  }
  const cocokTag = params.subject?.match(/\[SEJALAN:([0-9a-f-]{8,36})\]/i);
  if (cocokTag?.[1]) {
    return cocokTag[1].length === 36
      ? { rencanaIdPenuh: cocokTag[1] }
      : { prefixRencana: cocokTag[1].toLowerCase() };
  }
  return {};
}
