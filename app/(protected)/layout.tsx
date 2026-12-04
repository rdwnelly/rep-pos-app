"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { useAuth } from "../../context/AuthContext";
import { auth } from "../../src/lib/firebase";
import { Layout } from "../../components/Layout";
import { UserRole } from "../../types";
import { Loading } from "../../components/Loading";
import type { FinanceTab } from "../../screens/Finance";

// POS tetap di-impor statis: itu start_url aplikasi dan layar yang
// dibuka kasir sepanjang hari, jadi tidak boleh menunggu chunk terpisah.
import { POS } from "../../screens/POS";

/**
 * Sisanya dipecah jadi chunk sendiri. Sebelumnya ke-17 layar di-impor
 * statis di sini, sehingga membuka /pos ikut mengunduh Finance (4.601
 * baris), MonthlyReport (3.203 baris), Berita Acara, plus recharts,
 * jspdf, html2canvas, dan xlsx — padahal belum tentu dipakai.
 *
 * ssr: false karena semua layar ini client component yang bergantung
 * pada localStorage dan Firebase Auth di browser.
 */
const lazyScreen = (
  load: () => Promise<any>,
  exportName: string,
): React.ComponentType<any> =>
  dynamic(() => load().then((mod) => mod[exportName]), {
    ssr: false,
    loading: () => <Loading />,
  });

const About = lazyScreen(() => import("../../screens/About"), "About");
const BackdateEntry = lazyScreen(() => import("../../screens/BackdateEntry"), "BackdateEntry");
const BarcodeGenerator = lazyScreen(() => import("../../screens/BarcodeGenerator"), "BarcodeGenerator");
const CustomerHistory = lazyScreen(() => import("../../screens/CustomerHistory"), "CustomerHistory");
const Dashboard = lazyScreen(() => import("../../screens/Dashboard"), "Dashboard");
const Finance = lazyScreen(() => import("../../screens/Finance"), "Finance");
const MonthlyReport = lazyScreen(() => import("../../screens/MonthlyReport"), "MonthlyReport");
const Products = lazyScreen(() => import("../../screens/Products"), "Products");
const RealStockCheck = lazyScreen(() => import("../../screens/RealStockCheck"), "RealStockCheck");
const Settings = lazyScreen(() => import("../../screens/Settings"), "Settings");
const SoldItems = lazyScreen(() => import("../../screens/SoldItems"), "SoldItems");
const TransferHistory = lazyScreen(() => import("../../screens/TransferHistory"), "TransferHistory");
const TravelAgentCommission = lazyScreen(() => import("../../screens/TravelAgentCommission"), "TravelAgentCommission");
const VisitorData = lazyScreen(() => import("../../screens/VisitorData"), "VisitorData");

const BeritaAcaraPage = dynamic(() => import("./berita-acara/page"), {
  ssr: false,
  loading: () => <Loading />,
});

const pageMap: Record<
  string,
  {
    component: React.ComponentType<any>;
    requiresCurrentUser?: boolean;
    defaultTab?: FinanceTab;
    /** Khusus Finance: tab yang tampil di halaman ini. */
    tabs?: FinanceTab[];
    judul?: string;
  }
> = {
  dashboard: { component: Dashboard },
  pos: { component: POS },
  products: { component: Products },
  // Tiga halaman terpisah dari satu komponen Finance — dulu satu menu
  // "Riwayat & Utang" bertab. Lihat prop `tabs` di screens/Finance.tsx.
  transactions: {
    component: Finance,
    requiresCurrentUser: true,
    defaultTab: "history",
    tabs: ["history"],
  },
  piutang_pelanggan: {
    component: Finance,
    requiresCurrentUser: true,
    defaultTab: "debt_customer",
    tabs: ["debt_customer"],
  },
  finance: {
    component: Finance,
    requiresCurrentUser: true,
    defaultTab: "cashflow",
    tabs: ["cashflow", "profit_loss", "manual_cash_report"],
  },
  customer_history: { component: CustomerHistory, requiresCurrentUser: true },
  travel_commission: { component: TravelAgentCommission, requiresCurrentUser: true },
  visitor_data: { component: VisitorData, requiresCurrentUser: true },
  real_stock_check: { component: RealStockCheck, requiresCurrentUser: true },
  sold_items: { component: SoldItems, requiresCurrentUser: true },
  transfer_history: { component: TransferHistory, requiresCurrentUser: true },
  settings: { component: Settings },
  about: { component: About },
  barcode: { component: BarcodeGenerator },
  "berita-acara": { component: BeritaAcaraPage },
  monthly_report: { component: MonthlyReport, requiresCurrentUser: true },
  backdate_entry: { component: BackdateEntry, requiresCurrentUser: true },
};

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [clientPath, setClientPath] = useState(pathname || "/pos");

  useEffect(() => {
    if (pathname) {
      setClientPath(pathname);
    }
  }, [pathname]);

  useEffect(() => {
    const handlePopState = () => {
      setClientPath(window.location.pathname);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const activePage = useMemo(() => {
    const segment = clientPath?.split("/")[1];
    return segment || "pos";
  }, [clientPath]);

  const onNavigate = useCallback(
    (page: string) => {
      const newPath = `/${page}`;
      setClientPath(newPath);
      window.history.pushState(null, "", newPath);
    },
    [],
  );

  const handleLogout = useCallback(async () => {
    try {
      await signOut(auth);
      localStorage.removeItem("pos_current_user");
      router.push("/login");
    } catch (error) {
      console.error("Logout failed", error);
      router.push("/login");
    }
  }, [router]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600" />
      </div>
    );
  }

  if (!user) {
    return null;
  }

  // Render client-side page dynamically
  const pageEntry = pageMap[activePage];
  let PageContent = null;

  if (pageEntry) {
    const PageComponent = pageEntry.component;
    const props: Record<string, any> = {};

    if (pageEntry.requiresCurrentUser) {
      // Firebase menyebut id penggunanya `uid`, sementara tipe User di
      // aplikasi ini memakai `id` — dan layar-layar yang menerima prop
      // ini membacanya sebagai `.id`. Tanpa penyetaraan di sini,
      // `currentUser.id` bernilai undefined, dan akibatnya tidak
      // seragam: Data Pengunjung menolak menyimpan ("Data pengguna
      // tidak terbaca"), Riwayat & Utang menulis transaksi atas nama
      // "SYSTEM" yang ditolak aturan Firestore untuk non-admin, dan
      // Pengecekan Stok kehilangan jejak siapa yang mengoreksi.
      props.currentUser = { ...user, id: user.uid };
    }
    if (pageEntry.defaultTab) {
      props.defaultTab = pageEntry.defaultTab;
    }
    if (pageEntry.tabs) {
      props.tabs = pageEntry.tabs;
    }
    PageContent = (
      <div className="min-h-full">
        {/* key: Riwayat Transaksi, Piutang Pelanggan, dan Keuangan memakai
            komponen yang sama. Tanpa key, React memakai ulang state-nya
            saat pindah menu, jadi tab lama tetap terbuka. */}
        <PageComponent key={activePage} {...props} />
      </div>
    );
  } else {
    PageContent = (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 px-4 text-center text-gray-700">
        <div>
          <h1 className="text-2xl font-semibold">Halaman tidak ditemukan</h1>
          <p className="mt-2 text-sm text-slate-600">
            Silakan pilih halaman yang tersedia dari menu.
          </p>
        </div>
      </div>
    );
  }

  return (
    <Layout
      activePage={activePage}
      onNavigate={onNavigate}
      userRole={user.role as UserRole}
      onLogout={handleLogout}
    >
      {PageContent}
    </Layout>
  );
}
