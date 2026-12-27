export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      aturan_kpr: {
        Row: {
          batas_gaji: number
          batas_harga_rumah: number | null
          berlaku_mulai: string
          bunga_bp: number
          diambil_pada: string
          dibuat: string
          id: string
          jenis: Database["public"]["Enums"]["jenis_kpr"]
          status: Database["public"]["Enums"]["status_data"]
          status_nikah: string
          sumber_url: string
          tenor_maks_tahun: number
          uang_muka_min_bp: number
          wilayah: string
        }
        ComputedFields: never
        Insert: {
          batas_gaji: number
          batas_harga_rumah?: number | null
          berlaku_mulai: string
          bunga_bp: number
          diambil_pada: string
          dibuat?: string
          id?: string
          jenis?: Database["public"]["Enums"]["jenis_kpr"]
          status?: Database["public"]["Enums"]["status_data"]
          status_nikah: string
          sumber_url: string
          tenor_maks_tahun: number
          uang_muka_min_bp: number
          wilayah: string
        }
        Update: {
          batas_gaji?: number
          batas_harga_rumah?: number | null
          berlaku_mulai?: string
          bunga_bp?: number
          diambil_pada?: string
          dibuat?: string
          id?: string
          jenis?: Database["public"]["Enums"]["jenis_kpr"]
          status?: Database["public"]["Enums"]["status_data"]
          status_nikah?: string
          sumber_url?: string
          tenor_maks_tahun?: number
          uang_muka_min_bp?: number
          wilayah?: string
        }
        Relationships: []
      }
      biaya: {
        Row: {
          dibuat: string
          id: string
          jenis: string
          kutipan: string
          nilai: number | null
          penawaran_id: string
          perlu_ditanyakan: boolean
        }
        ComputedFields: never
        Insert: {
          dibuat?: string
          id?: string
          jenis: string
          kutipan: string
          nilai?: number | null
          penawaran_id: string
          perlu_ditanyakan?: boolean
        }
        Update: {
          dibuat?: string
          id?: string
          jenis?: string
          kutipan?: string
          nilai?: number | null
          penawaran_id?: string
          perlu_ditanyakan?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "biaya_penawaran_id_fkey"
            columns: ["penawaran_id"]
            isOneToOne: false
            referencedRelation: "penawaran"
            referencedColumns: ["id"]
          },
        ]
      }
      harga: {
        Row: {
          catatan: string
          diambil_pada: string
          dibuat: string
          harga_maks: number
          harga_min: number
          id: string
          kategori: Database["public"]["Enums"]["kategori_vendor"]
          kota_kab: string
          nama_item: string
          satuan: string
          status: Database["public"]["Enums"]["status_data"]
          sumber_url: string
        }
        ComputedFields: never
        Insert: {
          catatan?: string
          diambil_pada: string
          dibuat?: string
          harga_maks: number
          harga_min: number
          id?: string
          kategori: Database["public"]["Enums"]["kategori_vendor"]
          kota_kab: string
          nama_item: string
          satuan: string
          status?: Database["public"]["Enums"]["status_data"]
          sumber_url: string
        }
        Update: {
          catatan?: string
          diambil_pada?: string
          dibuat?: string
          harga_maks?: number
          harga_min?: number
          id?: string
          kategori?: Database["public"]["Enums"]["kategori_vendor"]
          kota_kab?: string
          nama_item?: string
          satuan?: string
          status?: Database["public"]["Enums"]["status_data"]
          sumber_url?: string
        }
        Relationships: []
      }
      masukan: {
        Row: {
          batas_rahasia: number | null
          bisa_ditawar: string[]
          dibuat: string
          diubah: string
          id: string
          pihak_id: string
          wajib: string[]
        }
        ComputedFields: never
        Insert: {
          batas_rahasia?: number | null
          bisa_ditawar?: string[]
          dibuat?: string
          diubah?: string
          id?: string
          pihak_id: string
          wajib?: string[]
        }
        Update: {
          batas_rahasia?: number | null
          bisa_ditawar?: string[]
          dibuat?: string
          diubah?: string
          id?: string
          pihak_id?: string
          wajib?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "masukan_pihak_id_fkey"
            columns: ["pihak_id"]
            isOneToOne: true
            referencedRelation: "pihak"
            referencedColumns: ["id"]
          },
        ]
      }
      pemakaian: {
        Row: {
          atur_ulang: number
          dibuat: string
          id: string
          panggilan_ai: number
          pemilik: string
          pesan_terkirim: number
          tanggal: string
        }
        ComputedFields: never
        Insert: {
          atur_ulang?: number
          dibuat?: string
          id?: string
          panggilan_ai?: number
          pemilik: string
          pesan_terkirim?: number
          tanggal?: string
        }
        Update: {
          atur_ulang?: number
          dibuat?: string
          id?: string
          panggilan_ai?: number
          pemilik?: string
          pesan_terkirim?: number
          tanggal?: string
        }
        Relationships: []
      }
      penawaran: {
        Row: {
          dibuat: string
          diterima_pada: string
          id: string
          isi_asli: string
          kategori: Database["public"]["Enums"]["kategori_vendor"]
          pesan_id: string | null
          rencana_id: string
          sumber: string
          vendor_nama: string
        }
        ComputedFields: never
        Insert: {
          dibuat?: string
          diterima_pada?: string
          id?: string
          isi_asli: string
          kategori?: Database["public"]["Enums"]["kategori_vendor"]
          pesan_id?: string | null
          rencana_id: string
          sumber?: string
          vendor_nama: string
        }
        Update: {
          dibuat?: string
          diterima_pada?: string
          id?: string
          isi_asli?: string
          kategori?: Database["public"]["Enums"]["kategori_vendor"]
          pesan_id?: string | null
          rencana_id?: string
          sumber?: string
          vendor_nama?: string
        }
        Relationships: [
          {
            foreignKeyName: "penawaran_pesan_id_fkey"
            columns: ["pesan_id"]
            isOneToOne: false
            referencedRelation: "pesan_vendor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "penawaran_rencana_id_fkey"
            columns: ["rencana_id"]
            isOneToOne: false
            referencedRelation: "rencana"
            referencedColumns: ["id"]
          },
        ]
      }
      persetujuan: {
        Row: {
          catatan: string
          dibuat: string
          id: string
          keputusan: Database["public"]["Enums"]["keputusan"]
          objek: Database["public"]["Enums"]["objek_setuju"]
          objek_id: string | null
          pihak_id: string
          rencana_id: string
          versi: number
        }
        ComputedFields: never
        Insert: {
          catatan?: string
          dibuat?: string
          id?: string
          keputusan: Database["public"]["Enums"]["keputusan"]
          objek: Database["public"]["Enums"]["objek_setuju"]
          objek_id?: string | null
          pihak_id: string
          rencana_id: string
          versi: number
        }
        Update: {
          catatan?: string
          dibuat?: string
          id?: string
          keputusan?: Database["public"]["Enums"]["keputusan"]
          objek?: Database["public"]["Enums"]["objek_setuju"]
          objek_id?: string | null
          pihak_id?: string
          rencana_id?: string
          versi?: number
        }
        Relationships: [
          {
            foreignKeyName: "persetujuan_pihak_id_fkey"
            columns: ["pihak_id"]
            isOneToOne: false
            referencedRelation: "pihak"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "persetujuan_rencana_id_fkey"
            columns: ["rencana_id"]
            isOneToOne: false
            referencedRelation: "rencana"
            referencedColumns: ["id"]
          },
        ]
      }
      pesan_vendor: {
        Row: {
          dibuat: string
          dikirim_pada: string | null
          id: string
          isi: string
          jumlah_tamu: number
          kelompok_id: string | null
          kunci_idempoten: string | null
          rencana_id: string
          status: string
          vendor_id: string
          versi_rencana: number
        }
        ComputedFields: never
        Insert: {
          dibuat?: string
          dikirim_pada?: string | null
          id?: string
          isi: string
          jumlah_tamu?: number
          kelompok_id?: string | null
          kunci_idempoten?: string | null
          rencana_id: string
          status?: string
          vendor_id: string
          versi_rencana: number
        }
        Update: {
          dibuat?: string
          dikirim_pada?: string | null
          id?: string
          isi?: string
          jumlah_tamu?: number
          kelompok_id?: string | null
          kunci_idempoten?: string | null
          rencana_id?: string
          status?: string
          vendor_id?: string
          versi_rencana?: number
        }
        Relationships: [
          {
            foreignKeyName: "pesan_vendor_rencana_id_fkey"
            columns: ["rencana_id"]
            isOneToOne: false
            referencedRelation: "rencana"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pesan_vendor_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor"
            referencedColumns: ["id"]
          },
        ]
      }
      pihak: {
        Row: {
          berlaku_sampai: string | null
          dibuat: string
          id: string
          kode_hash: string | null
          nama: string
          peran: Database["public"]["Enums"]["peran_pihak"]
          rencana_id: string
        }
        ComputedFields: never
        Insert: {
          berlaku_sampai?: string | null
          dibuat?: string
          id?: string
          kode_hash?: string | null
          nama: string
          peran: Database["public"]["Enums"]["peran_pihak"]
          rencana_id: string
        }
        Update: {
          berlaku_sampai?: string | null
          dibuat?: string
          id?: string
          kode_hash?: string | null
          nama?: string
          peran?: Database["public"]["Enums"]["peran_pihak"]
          rencana_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pihak_rencana_id_fkey"
            columns: ["rencana_id"]
            isOneToOne: false
            referencedRelation: "rencana"
            referencedColumns: ["id"]
          },
        ]
      }
      profil_dana: {
        Row: {
          cicilan_lain: number
          dana_darurat: number
          dibuat: string
          diubah: string
          gaji_gabungan: number
          id: string
          rencana_id: string
          setoran_bulanan: number
          tabungan: number
        }
        ComputedFields: never
        Insert: {
          cicilan_lain?: number
          dana_darurat?: number
          dibuat?: string
          diubah?: string
          gaji_gabungan?: number
          id?: string
          rencana_id: string
          setoran_bulanan?: number
          tabungan?: number
        }
        Update: {
          cicilan_lain?: number
          dana_darurat?: number
          dibuat?: string
          diubah?: string
          gaji_gabungan?: number
          id?: string
          rencana_id?: string
          setoran_bulanan?: number
          tabungan?: number
        }
        Relationships: [
          {
            foreignKeyName: "profil_dana_rencana_id_fkey"
            columns: ["rencana_id"]
            isOneToOne: true
            referencedRelation: "rencana"
            referencedColumns: ["id"]
          },
        ]
      }
      rencana: {
        Row: {
          batas_tunggu_bulan: number
          biaya_gedung: number
          dibuat: string
          diubah: string
          harga_per_tamu: number
          id: string
          jumlah_susun_ulang: number
          kebutuhan_lain: number
          kedaluwarsa: string
          kota_kab: string
          pemilik: string
          status: Database["public"]["Enums"]["status_rencana"]
          target_tamu: number
          vendor_terpilih: string | null
          versi: number
        }
        ComputedFields: never
        Insert: {
          batas_tunggu_bulan?: number
          biaya_gedung?: number
          dibuat?: string
          diubah?: string
          harga_per_tamu?: number
          id?: string
          jumlah_susun_ulang?: number
          kebutuhan_lain?: number
          kedaluwarsa?: string
          kota_kab?: string
          pemilik: string
          status?: Database["public"]["Enums"]["status_rencana"]
          target_tamu?: number
          vendor_terpilih?: string | null
          versi?: number
        }
        Update: {
          batas_tunggu_bulan?: number
          biaya_gedung?: number
          dibuat?: string
          diubah?: string
          harga_per_tamu?: number
          id?: string
          jumlah_susun_ulang?: number
          kebutuhan_lain?: number
          kedaluwarsa?: string
          kota_kab?: string
          pemilik?: string
          status?: Database["public"]["Enums"]["status_rencana"]
          target_tamu?: number
          vendor_terpilih?: string | null
          versi?: number
        }
        Relationships: []
      }
      rencana_kpr: {
        Row: {
          batas_rasio_bp: number
          biaya_awal: number
          bunga_lanjut_bp: number
          bunga_promo_bp: number
          dibuat: string
          diubah: string
          harga_rumah: number
          id: string
          jenis: Database["public"]["Enums"]["jenis_kpr"]
          lama_promo_tahun: number
          rencana_id: string
          tenor_tahun: number
          uang_muka_bp: number
        }
        ComputedFields: never
        Insert: {
          batas_rasio_bp?: number
          biaya_awal?: number
          bunga_lanjut_bp?: number
          bunga_promo_bp?: number
          dibuat?: string
          diubah?: string
          harga_rumah?: number
          id?: string
          jenis?: Database["public"]["Enums"]["jenis_kpr"]
          lama_promo_tahun?: number
          rencana_id: string
          tenor_tahun?: number
          uang_muka_bp?: number
        }
        Update: {
          batas_rasio_bp?: number
          biaya_awal?: number
          bunga_lanjut_bp?: number
          bunga_promo_bp?: number
          dibuat?: string
          diubah?: string
          harga_rumah?: number
          id?: string
          jenis?: Database["public"]["Enums"]["jenis_kpr"]
          lama_promo_tahun?: number
          rencana_id?: string
          tenor_tahun?: number
          uang_muka_bp?: number
        }
        Relationships: [
          {
            foreignKeyName: "rencana_kpr_rencana_id_fkey"
            columns: ["rencana_id"]
            isOneToOne: true
            referencedRelation: "rencana"
            referencedColumns: ["id"]
          },
        ]
      }
      riwayat_agen: {
        Row: {
          alat: string
          dibuat: string
          durasi_ms: number
          galat: string | null
          hasil: NonNullable<Json>
          id: string
          langkah_ke: number
          masukan: NonNullable<Json>
          mode_cadangan: boolean
          rencana_id: string
          sub_tugas: string
        }
        ComputedFields: never
        Insert: {
          alat: string
          dibuat?: string
          durasi_ms?: number
          galat?: string | null
          hasil?: NonNullable<Json>
          id?: string
          langkah_ke?: number
          masukan?: NonNullable<Json>
          mode_cadangan?: boolean
          rencana_id: string
          sub_tugas?: string
        }
        Update: {
          alat?: string
          dibuat?: string
          durasi_ms?: number
          galat?: string | null
          hasil?: NonNullable<Json>
          id?: string
          langkah_ke?: number
          masukan?: NonNullable<Json>
          mode_cadangan?: boolean
          rencana_id?: string
          sub_tugas?: string
        }
        Relationships: [
          {
            foreignKeyName: "riwayat_agen_rencana_id_fkey"
            columns: ["rencana_id"]
            isOneToOne: false
            referencedRelation: "rencana"
            referencedColumns: ["id"]
          },
        ]
      }
      skenario: {
        Row: {
          alasan: string
          biaya_pesta: number
          bulan_menunggu: number | null
          cicilan_awal: number
          cicilan_lanjut: number
          detail_hitung: NonNullable<Json>
          dibuat: string
          id: string
          jumlah_tamu: number
          label: string
          rasio_bp: number | null
          rencana_id: string
          sisa_dana: number
          versi: number
        }
        ComputedFields: never
        Insert: {
          alasan?: string
          biaya_pesta: number
          bulan_menunggu?: number | null
          cicilan_awal: number
          cicilan_lanjut: number
          detail_hitung?: NonNullable<Json>
          dibuat?: string
          id?: string
          jumlah_tamu: number
          label: string
          rasio_bp?: number | null
          rencana_id: string
          sisa_dana: number
          versi: number
        }
        Update: {
          alasan?: string
          biaya_pesta?: number
          bulan_menunggu?: number | null
          cicilan_awal?: number
          cicilan_lanjut?: number
          detail_hitung?: NonNullable<Json>
          dibuat?: string
          id?: string
          jumlah_tamu?: number
          label?: string
          rasio_bp?: number | null
          rencana_id?: string
          sisa_dana?: number
          versi?: number
        }
        Relationships: [
          {
            foreignKeyName: "skenario_rencana_id_fkey"
            columns: ["rencana_id"]
            isOneToOne: false
            referencedRelation: "rencana"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor: {
        Row: {
          dibuat: string
          gaya_balasan: string
          id: string
          kategori: Database["public"]["Enums"]["kategori_vendor"]
          kota_kab: string
          nama: string
          simulasi: boolean
        }
        ComputedFields: never
        Insert: {
          dibuat?: string
          gaya_balasan: string
          id?: string
          kategori: Database["public"]["Enums"]["kategori_vendor"]
          kota_kab: string
          nama: string
          simulasi?: boolean
        }
        Update: {
          dibuat?: string
          gaya_balasan?: string
          id?: string
          kategori?: Database["public"]["Enums"]["kategori_vendor"]
          kota_kab?: string
          nama?: string
          simulasi?: boolean
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      kirim_kelompok_pesan: {
        Args: {
          p_balasan: Json
          p_kelompok_id: string
          p_kunci_idempoten: string
          p_pemilik: string
          p_rencana_id: string
        }
        Returns: Json
      }
      kirim_pesan: {
        Args: {
          p_kunci_idempoten: string
          p_pemilik: string
          p_pesan_id: string
        }
        Returns: Json
      }
      kunci_rencana: {
        Args: { p_pemilik: string; p_rencana_id: string; p_versi: number }
        Returns: Json
      }
    }
    Enums: {
      jenis_kpr: "biasa" | "subsidi"
      kategori_vendor:
        | "gedung"
        | "katering"
        | "wo"
        | "dekorasi"
        | "dokumentasi"
        | "rias"
        | "lain"
      keputusan: "setuju" | "ubah" | "tolak"
      objek_setuju: "batas_pesta" | "pesan_vendor" | "rencana_akhir"
      peran_pihak: "calon_a" | "calon_b" | "keluarga"
      status_data: "terverifikasi" | "perkiraan" | "contoh" | "perlu_dicek"
      status_rencana:
        | "DRAF"
        | "MENUNGGU_BATAS"
        | "MENYUSUN_PESAN"
        | "MENUNGGU_IZIN_KIRIM"
        | "MENUNGGU_BALASAN"
        | "MEMERIKSA_BIAYA"
        | "MENUNGGU_KUNCI"
        | "TERKUNCI"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      jenis_kpr: ["biasa", "subsidi"],
      kategori_vendor: [
        "gedung",
        "katering",
        "wo",
        "dekorasi",
        "dokumentasi",
        "rias",
        "lain",
      ],
      keputusan: ["setuju", "ubah", "tolak"],
      objek_setuju: ["batas_pesta", "pesan_vendor", "rencana_akhir"],
      peran_pihak: ["calon_a", "calon_b", "keluarga"],
      status_data: ["terverifikasi", "perkiraan", "contoh", "perlu_dicek"],
      status_rencana: [
        "DRAF",
        "MENUNGGU_BATAS",
        "MENYUSUN_PESAN",
        "MENUNGGU_IZIN_KIRIM",
        "MENUNGGU_BALASAN",
        "MEMERIKSA_BIAYA",
        "MENUNGGU_KUNCI",
        "TERKUNCI",
      ],
    },
  },
} as const
