import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

/**
 * Supabase tiruan untuk tes: Postgres sungguhan di dalam proses (PGlite) dengan semua migrasi proyek,
 * ditambah penerjemah kecil dari permintaan REST supabase-js ke SQL. RLS, izin tabel, trigger, dan fungsi
 * SQL berjalan apa adanya. Hanya bentuk kueri yang dipakai proyek ini yang didukung; sisanya dilempar galat.
 */

export const URL_UJI = 'http://supabase.test';
export const KUNCI_SERVER_UJI = 'kunci-server-uji';
export const KUNCI_PUBLIK_UJI = 'kunci-publik-uji';

const PERSIAPAN = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

const FOLDER_MIGRASI = new URL('../../supabase/migrations/', import.meta.url);
const OPERATOR: Record<string, string> = { eq: '=', gte: '>=', lte: '<=', gt: '>', lt: '<', ilike: 'ilike' };

function namaSql(nama: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(nama)) throw new Error(`Nama tidak didukung: ${nama}`);
  return `"${nama}"`;
}

function syarat(kolom: string, ekspresi: string, nilai: unknown[]): string {
  if (ekspresi.startsWith('not.')) return `not (${syarat(kolom, ekspresi.slice(4), nilai)})`;
  const titik = ekspresi.indexOf('.');
  const operator = ekspresi.slice(0, titik);
  const isi = ekspresi.slice(titik + 1);
  if (operator === 'is' && isi === 'null') return `t.${namaSql(kolom)} is null`;
  const tambah = (n: string) => `$${nilai.push(n)}`;
  if (operator === 'in') {
    const daftar = isi.slice(1, -1).split(',').map((n) => tambah(n.replace(/^"|"$/g, '')));
    return `t.${namaSql(kolom)}::text in (${daftar.join(',')})`;
  }
  const sql = OPERATOR[operator];
  if (!sql) throw new Error(`Operator tidak didukung: ${ekspresi}`);
  return `t.${namaSql(kolom)} ${sql} ${tambah(isi)}`;
}

function bagianWhere(params: URLSearchParams, nilai: unknown[]): string {
  const khusus = new Set(['select', 'order', 'limit', 'on_conflict', 'columns', 'offset']);
  const daftar: string[] = [];
  for (const [kunci, isi] of params) {
    if (khusus.has(kunci)) continue;
    if (kunci === 'or') {
      const pilihan = isi.slice(1, -1).split(',').map((p) => {
        const titik = p.indexOf('.');
        return syarat(p.slice(0, titik), p.slice(titik + 1), nilai);
      });
      daftar.push(`(${pilihan.join(' or ')})`);
    } else {
      daftar.push(syarat(kunci, isi, nilai));
    }
  }
  return daftar.length > 0 ? ` where ${daftar.join(' and ')}` : '';
}

function daftarKolom(pilihan: string): string {
  return pilihan
    .split(',')
    .map((k) => k.trim())
    .map((k) => {
      if (k === '*') return 't.*';
      if (k === 'biaya(*)') {
        return `(select coalesce(json_agg(b), '[]') from public.biaya b where b.penawaran_id = t.id) as biaya`;
      }
      return `t.${namaSql(k)}`;
    })
    .join(', ');
}

export async function buatSupabaseUji(opsi: { sampaiMigrasi?: string } = {}) {
  const db = await PGlite.create();
  await db.exec(PERSIAPAN);
  const semuaMigrasi = readdirSync(FOLDER_MIGRASI).filter((n) => n.endsWith('.sql')).sort();
  const jalankanMigrasi = async (nama: string) =>
    db.exec(readFileSync(new URL(nama, FOLDER_MIGRASI), 'utf8'));
  for (const nama of semuaMigrasi) {
    if (opsi.sampaiMigrasi && nama > opsi.sampaiMigrasi) break;
    await jalankanMigrasi(nama);
  }

  async function layani(permintaan: Request): Promise<Response> {
    const url = new URL(permintaan.url);
    const token = (permintaan.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    const peran =
      token === KUNCI_SERVER_UJI ? 'service_role' : token === KUNCI_PUBLIK_UJI ? 'anon' : 'authenticated';
    const sebagai = peran === 'authenticated' ? token : '';
    const params = url.searchParams;
    const prefer = permintaan.headers.get('prefer') ?? '';
    const teks = ['GET', 'HEAD'].includes(permintaan.method) ? '' : await permintaan.text();
    const nilai: unknown[] = [];

    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1];
    const tabel = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
    if (!rpc && !tabel) throw new Error(`Jalur tidak didukung: ${url.pathname}`);

    let sql: string;
    if (rpc) {
      const argumen = Object.entries(JSON.parse(teks) as Record<string, unknown>).map(
        ([nama, isi]) => `${namaSql(nama)} => $${nilai.push(isi)}`,
      );
      sql = `select public.${namaSql(rpc)}(${argumen.join(', ')}) as hasil`;
    } else {
      const asal = `public.${namaSql(tabel!)}`;
      const kolom = daftarKolom(params.get('select') ?? '*');
      if (permintaan.method === 'GET' || permintaan.method === 'HEAD') {
        const urut = params.get('order')?.split('.');
        sql =
          `select ${kolom} from ${asal} t${bagianWhere(params, nilai)}` +
          (urut ? ` order by t.${namaSql(urut[0]!)} ${urut[1] === 'desc' ? 'desc' : 'asc'}` : '') +
          (params.get('limit') ? ` limit ${Number(params.get('limit'))}` : '');
      } else if (permintaan.method === 'DELETE') {
        sql = `delete from ${asal} t${bagianWhere(params, nilai)}`;
      } else {
        const isi = JSON.parse(teks) as Record<string, unknown> | Array<Record<string, unknown>>;
        const baris = Array.isArray(isi) ? isi : [isi];
        const kolomIsi = [...new Set(baris.flatMap((b) => Object.keys(b)))].map(namaSql);
        nilai.push(JSON.stringify(baris));
        const sumber = `json_populate_recordset(null::${asal}, $1::json) j`;
        if (permintaan.method === 'PATCH') {
          const set = kolomIsi.map((k) => `${k} = j.${k}`).join(', ');
          sql = `update ${asal} t set ${set} from ${sumber}${bagianWhere(params, nilai)}`;
        } else {
          sql = `insert into ${asal} as t (${kolomIsi.join(', ')}) select ${kolomIsi.map((k) => `j.${k}`).join(', ')} from ${sumber}`;
          if (prefer.includes('merge-duplicates')) {
            const bentrok = params.get('on_conflict')!.split(',').map(namaSql).join(', ');
            sql += ` on conflict (${bentrok}) do update set ${kolomIsi.map((k) => `${k} = excluded.${k}`).join(', ')}`;
          }
        }
      }
      const tulis = !['GET', 'HEAD'].includes(permintaan.method);
      if (tulis && prefer.includes('return=representation')) sql += ` returning ${kolom}`;
      sql = tulis
        ? prefer.includes('return=representation')
          ? `with h as (${sql}) select to_json(h) as baris from h`
          : sql
        : `select to_json(h) as baris from (${sql}) h`;
    }

    try {
      const hasil = await db.transaction(async (trx) => {
        await trx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sebagai]);
        await trx.exec(`set local role ${peran}`);
        return trx.query<Record<string, unknown>>(sql, nilai);
      });
      if (rpc) return Response.json(hasil.rows[0]?.hasil ?? null);
      const data = hasil.rows.map((r) => r.baris);
      if (permintaan.method === 'HEAD') {
        return new Response(null, { status: 200, headers: { 'content-range': `*/${data.length}` } });
      }
      if (permintaan.headers.get('accept')?.includes('vnd.pgrst.object')) {
        if (data.length !== 1) {
          return Response.json(
            { code: 'PGRST116', message: 'Cannot coerce', details: `The result contains ${data.length} rows` },
            { status: 406 },
          );
        }
        return Response.json(data[0]);
      }
      const adaIsi = permintaan.method === 'GET' || prefer.includes('return=representation');
      return adaIsi ? Response.json(data) : new Response(null, { status: 204 });
    } catch (galat) {
      const { code, message } = galat as { code?: string; message: string };
      return Response.json({ code, message }, { status: code === '42501' ? 403 : 400 });
    }
  }

  return {
    db,
    fetch: (masukan: RequestInfo | URL, init?: RequestInit) => layani(new Request(masukan, init)),
    migrasiSisa: async () => {
      for (const nama of semuaMigrasi) {
        if (opsi.sampaiMigrasi && nama > opsi.sampaiMigrasi) await jalankanMigrasi(nama);
      }
    },
    tambahPengguna: async (...ids: string[]) => {
      for (const id of ids) await db.query('insert into auth.users (id) values ($1)', [id]);
    },
  };
}
