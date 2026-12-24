import { createHmac, timingSafeEqual } from 'node:crypto';
import { bacaEnv } from '../basisdata/env.js';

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

  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        'Content-Type': 'application/json',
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

/**
 * Memverifikasi rahasia webhook inbound (mendukung header `x-sejalan-webhook-secret`
 * atau tanda tangan HMAC `x-webhook-signature` jika `RESEND_WEBHOOK_SECRET` diatur).
 */
export function verifikasiRahasiaWebhookEmail(
  headerRahasia: string | undefined,
  headerSignature: string | undefined,
  bodyMentah: string,
): boolean {
  const env = bacaEnv();
  if (!env.resendWebhookSecret) return true;

  if (headerRahasia && headerRahasia.length === env.resendWebhookSecret.length) {
    const sama = timingSafeEqual(
      Buffer.from(headerRahasia),
      Buffer.from(env.resendWebhookSecret),
    );
    if (sama) return true;
  }

  if (headerSignature) {
    const expected = createHmac('sha256', env.resendWebhookSecret)
      .update(bodyMentah)
      .digest('hex');
    const bersih = headerSignature.replace(/^sha256=/i, '').trim();
    if (bersih.length === expected.length) {
      return timingSafeEqual(Buffer.from(bersih), Buffer.from(expected));
    }
  }

  return false;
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
