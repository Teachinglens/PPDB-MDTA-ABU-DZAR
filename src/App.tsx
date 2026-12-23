import { jsPDF } from 'jspdf';
import { LOGO_BASE64 } from './constants/logo';
import { differenceInYears, parseISO } from 'date-fns';
import { useParams } from 'react-router-dom';
import React, { Component, createContext, useContext, useEffect, useState, useMemo } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useNavigate, useLocation } from 'react-router-dom';
import { onAuthStateChanged, auth, db, doc, getDoc, setDoc, signOut, signInWithPopup, googleProvider, serverTimestamp, query, collection, onSnapshot, updateDoc, getDocs, deleteDoc, writeBatch, runTransaction, deleteField, limit } from './firebase';
import { processRedBgPhoto, ProcessedPhoto, processMadrasahLogo } from './utils/photo';
import { generateAdminStudentPdf } from './utils/studentPdf';
import { motion, AnimatePresence } from 'motion/react';
import { 
  LayoutDashboard, 
  UserPlus, 
  Search, 
  LogIn, 
  LogOut, 
  Menu, 
  X, 
  GraduationCap, 
  CheckCircle, 
  Clock, 
  AlertCircle,
  ChevronRight,
  Home as HomeIcon,
  Users,
  FileText,
  Download,
  Copy,
  Share2,
  Trash2,
  Pencil,
  Upload,
  Camera,
  Image as ImageIcon,
  Printer,
  Calendar,
  MessageCircle,
  RotateCcw
} from 'lucide-react';

// --- Error Handling ---
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

const handleFirestoreError = (error: unknown, operationType: OperationType, path: string | null) => {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
};

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class ErrorBoundary extends (Component as any) {
  constructor(props: any) {
    super(props);
    this.state = {
      hasError: false,
      error: null
    };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("Uncaught error:", error, errorInfo);
  }

  render() {
    const { hasError, error } = (this as any).state;
    if (hasError) {
      let message = "Terjadi kesalahan pada aplikasi.";
      try {
        const parsed = JSON.parse(error?.message || "{}");
        if (parsed.error && parsed.error.includes("permissions")) {
          message = "Akses ditolak. Anda tidak memiliki izin untuk melakukan operasi ini.";
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
          <div className="max-w-md w-full bg-white p-8 rounded-3xl shadow-xl border border-gray-100 text-center">
            <div className="bg-red-100 w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-6">
              <AlertCircle className="w-8 h-8 text-red-600" />
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">Ups! Terjadi Kesalahan</h2>
            <p className="text-gray-600 mb-8">{message}</p>
            <button
              onClick={() => window.location.reload()}
              className="w-full px-6 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }

    return (this as any).props.children;
  }
}

// --- Types ---
interface UserProfile {
  uid: string;
  email: string;
  role: 'admin' | 'user';
}

interface AuthContextType {
  user: any | null;
  profile: UserProfile | null;
  loading: boolean;
  isAdmin: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  loginError: string | null;
}

// --- Context ---
const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

// --- Auth Provider ---
const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<any | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        const path = `users/${currentUser.uid}`;
        try {
          const docRef = doc(db, 'users', currentUser.uid);
          const docSnap = await getDoc(docRef);
          
          if (docSnap.exists()) {
            const existingProfile = docSnap.data() as UserProfile;
            const adminEmails = ["mahardikasandy1992@gmail.com", "barlimahardikasandy@gmail.com"];
            const userEmail = currentUser.email?.toLowerCase();
            const isAdminEmail = userEmail && adminEmails.includes(userEmail);
            
            if (isAdminEmail && existingProfile.role !== 'admin') {
              // Force update to admin if they are in the list but database says otherwise
              const updatedProfile = { ...existingProfile, role: 'admin' as const };
              await updateDoc(docRef, { role: 'admin' });
              setProfile(updatedProfile);
            } else {
              setProfile(existingProfile);
            }
          } else {
            // Default role for new users (except the bootstrapped admin)
            const adminEmails = ["mahardikasandy1992@gmail.com", "barlimahardikasandy@gmail.com"];
            const userEmail = currentUser.email?.toLowerCase();
            const isAdminEmail = userEmail && adminEmails.includes(userEmail);
            const newProfile: UserProfile = {
              uid: currentUser.uid,
              email: currentUser.email || '',
              role: isAdminEmail ? 'admin' : 'user'
            };
            await setDoc(docRef, newProfile);
            setProfile(newProfile);
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, path);
        }
      } else {
        setProfile(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const [loginError, setLoginError] = useState<string | null>(null);

  const login = async () => {
    setLoginError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error: any) {
      console.error("Login Error:", error);
      if (error.code === 'auth/unauthorized-domain') {
        setLoginError("Domain ini belum terdaftar di Firebase Console. Silakan tambahkan domain ini ke 'Authorized Domains' di Firebase.");
      } else {
        setLoginError(error.message || "Gagal login. Silakan coba lagi.");
      }
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Logout Error:", error);
    }
  };

  const isAdmin = useMemo(() => {
    if (!user) return false;
    
    const adminEmails = ["mahardikasandy1992@gmail.com", "barlimahardikasandy@gmail.com"];
    const userEmail = user.email?.toLowerCase();
    const isExplicitAdmin = !!(userEmail && adminEmails.includes(userEmail));

    // Admin if they have the role OR if their email is in the hardcoded list
    const hasAdminPrivilege = profile?.role === 'admin' || isExplicitAdmin;

    // Hostname check (only for non-explicit admins)
    const isAllowedHost = 
      window.location.hostname === 'localhost' || 
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.includes('asia-southeast1.run.app') ||
      window.location.hostname.includes('vercel.app') ||
      isExplicitAdmin; // Explicit admins are allowed from any host

    return hasAdminPrivilege && isAllowedHost;
  }, [user, profile]);

  return (
    <ErrorBoundary>
      <AuthContext.Provider value={{ user, profile, loading, isAdmin, login, logout, loginError }}>
        {children}
      </AuthContext.Provider>
    </ErrorBoundary>
  );
};

// --- Components ---

const Navbar = () => {
  const { user, profile, isAdmin, logout, login } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const location = useLocation();

  const navItems = useMemo(() => {
    const items = [
      { name: 'Beranda', path: '/', icon: HomeIcon },
      { name: 'Pendaftaran', path: '/register', icon: UserPlus },
      { name: 'Cek Progres', path: '/progress', icon: Search },
    ];

    if (isAdmin) {
      items.push({ name: 'Admin Dashboard', path: '/admin', icon: LayoutDashboard });
    }
    return items;
  }, [isAdmin]);

  return (
    <nav className="bg-white border-b border-gray-100 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16">
          <div className="flex items-center">
            <Link to="/" className="flex items-center gap-2">
              <div className="bg-emerald-600 p-2 rounded-lg">
                <GraduationCap className="w-6 h-6 text-white" />
              </div>
              <span className="font-bold text-xl tracking-tight text-gray-900 hidden sm:block">MDTA ABU DZAR</span>
            </Link>
          </div>

          {/* Desktop Menu */}
          <div className="hidden md:flex items-center space-x-4">
            {navItems.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={`px-3 py-2 rounded-md text-sm font-medium transition-colors flex items-center gap-2 ${
                  location.pathname === item.path
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-emerald-600'
                }`}
              >
                <item.icon className="w-4 h-4" />
                {item.name}
              </Link>
            ))}
            
            {user ? (
              <div className="flex items-center gap-4 ml-4 pl-4 border-l border-gray-200">
                <div className="text-right hidden lg:block">
                  <p className="text-xs font-medium text-gray-900">{user.displayName}</p>
                  <p className="text-[10px] text-gray-500 uppercase tracking-wider">{profile?.role}</p>
                </div>
                <button
                  onClick={logout}
                  className="p-2 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors"
                  title="Logout"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="ml-4 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 transition-colors flex items-center gap-2"
              >
                <LogIn className="w-4 h-4" />
                Login Admin
              </Link>
            )}
          </div>

          {/* Mobile menu button */}
          <div className="md:hidden flex items-center">
            <button
              onClick={() => setIsOpen(!isOpen)}
              className="p-2 rounded-md text-gray-400 hover:text-emerald-600 hover:bg-gray-100 focus:outline-none"
            >
              {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="md:hidden bg-white border-b border-gray-100 overflow-hidden"
          >
            <div className="px-2 pt-2 pb-3 space-y-1">
              {navItems.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsOpen(false)}
                  className={`block px-3 py-2 rounded-md text-base font-medium flex items-center gap-3 ${
                    location.pathname === item.path
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-emerald-600'
                  }`}
                >
                  <item.icon className="w-5 h-5" />
                  {item.name}
                </Link>
              ))}
              {!user && (
                <Link
                  to="/login"
                  onClick={() => setIsOpen(false)}
                  className="block px-3 py-2 rounded-md text-base font-medium text-emerald-600 hover:bg-emerald-50 flex items-center gap-3"
                >
                  <LogIn className="w-5 h-5" />
                  Login Admin
                </Link>
              )}
              {user && (
                <button
                  onClick={() => { logout(); setIsOpen(false); }}
                  className="w-full text-left px-3 py-2 rounded-md text-base font-medium text-red-600 hover:bg-red-50 flex items-center gap-3"
                >
                  <LogOut className="w-5 h-5" />
                  Logout
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </nav>
  );
};

const Footer = () => (
  <footer className="bg-white border-t border-gray-100 py-8 mt-auto">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div className="flex flex-col md:flex-row justify-between items-center gap-4">
        <div className="flex items-center gap-2">
          <GraduationCap className="w-5 h-5 text-emerald-600" />
          <span className="font-semibold text-gray-900">MDTA ABU DZAR</span>
        </div>
        <p className="text-sm text-gray-500">
          &copy; {new Date().getFullYear()} Panitia Penerimaan Siswa Baru. All rights reserved.
        </p>
      </div>
    </div>
  </footer>
);

// --- Pages ---

const Home = () => {
  const [count, setCount] = useState<number | null>(null);
  const [academicYear, setAcademicYear] = useState<string>(DEFAULT_ACADEMIC_YEAR);

  useEffect(() => {
    let active = true;
    const fetchSettings = async () => {
      try {
        const settingsSnap = await getDoc(doc(db, 'settings', 'madrasah'));
        if (active && settingsSnap.exists() && settingsSnap.data().academicYear) {
          setAcademicYear(settingsSnap.data().academicYear);
        }
      } catch (error) {
        console.error('Error fetching madrasah settings:', error);
      }
    };
    const fetchCount = async () => {
      try {
        const snapshot = await getDocs(collection(db, 'students'));
        if (active) setCount(snapshot.size);
      } catch (error) {
        console.error("Error fetching student count:", error);
      }
    };
    fetchSettings();
    fetchCount();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="grid lg:grid-cols-2 gap-12 items-center">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5 }}
        >
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800 mb-6">
            Pendaftaran Tahun Ajaran {academicYear}
          </span>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-gray-900 leading-tight mb-6">
            Membangun Generasi <br />
            <span className="text-emerald-600">Berakhlak & Qur'ani</span>
          </h1>
          <p className="text-lg text-gray-600 mb-8 max-w-lg">
            Selamat datang di portal pendaftaran siswa baru MDTA ABU DZAR. Kami berkomitmen memberikan pendidikan agama terbaik untuk putra-putri Anda.
          </p>
          <div className="flex flex-wrap gap-4">
            <Link
              to="/register"
              className="px-8 py-4 bg-emerald-600 text-white rounded-xl font-semibold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 flex items-center gap-2"
            >
              Daftar Sekarang
              <ChevronRight className="w-5 h-5" />
            </Link>
            <Link
              to="/progress"
              className="px-8 py-4 bg-white text-gray-700 border border-gray-200 rounded-xl font-semibold hover:bg-gray-50 transition-all flex items-center gap-2"
            >
              Cek Status
              <Search className="w-5 h-5" />
            </Link>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="relative"
        >
          <div className="aspect-square rounded-3xl overflow-hidden shadow-2xl">
            <img
              src="https://images.unsplash.com/photo-1591604129939-f1efa4d9f7fa?auto=format&fit=crop&q=80&w=1000"
              alt="Beautiful Mosque"
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.target as HTMLImageElement).src = "https://images.pexels.com/photos/2233416/pexels-photo-2233416.jpeg?auto=compress&cs=tinysrgb&w=1000";
              }}
            />
          </div>
          <div className="absolute -bottom-6 -left-6 bg-white p-6 rounded-2xl shadow-xl border border-gray-50 hidden sm:block">
            <div className="flex items-center gap-4">
              <div className="bg-emerald-100 p-3 rounded-xl">
                <Users className="w-6 h-6 text-emerald-600" />
              </div>
              <div>
                <p className="text-2xl font-bold text-gray-900">{count !== null ? count : '...'}</p>
                <p className="text-xs text-gray-500 uppercase tracking-wider">Siswa Terdaftar</p>
              </div>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Features */}
      <div className="grid md:grid-cols-3 gap-8 mt-24">
        {[
          {
            title: 'Kurikulum Terpadu',
            desc: 'Kombinasi pendidikan agama dan pembentukan karakter yang kuat.',
            icon: GraduationCap,
            color: 'bg-blue-50 text-blue-600'
          },
          {
            title: 'Pengajar Berpengalaman',
            desc: 'Dibimbing oleh ustadz dan ustadzah yang kompeten di bidangnya.',
            icon: Users,
            color: 'bg-emerald-50 text-emerald-600'
          },
          {
            title: 'Fasilitas Nyaman',
            desc: 'Lingkungan belajar yang bersih, aman, dan kondusif.',
            icon: CheckCircle,
            color: 'bg-amber-50 text-amber-600'
          }
        ].map((feature, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 + i * 0.1 }}
            className="bg-white p-8 rounded-2xl border border-gray-100 hover:shadow-xl transition-shadow"
          >
            <div className={`${feature.color} w-12 h-12 rounded-xl flex items-center justify-center mb-6`}>
              <feature.icon className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-3">{feature.title}</h3>
            <p className="text-gray-600 leading-relaxed">{feature.desc}</p>
          </motion.div>
        ))}
      </div>
    </div>
  );
};

// --- Main App Component ---

export default function App() {
  return (
    <AuthProvider>
      <Router>
        <div className="min-h-screen bg-gray-50 flex flex-col font-sans selection:bg-emerald-100 selection:text-emerald-900">
          <Navbar />
          <main className="flex-grow">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/progress" element={<ProgressPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
              <Route path="/success/:regId" element={<SuccessPage />} />
              <Route path="*" element={<div className="flex flex-col items-center justify-center h-screen text-center p-4">
                <AlertCircle className="w-16 h-16 text-emerald-600 mb-4" />
                <h2 className="text-2xl font-bold text-gray-900">Halaman Tidak Ditemukan</h2>
                <p className="text-gray-600 mt-2">Maaf, halaman yang Anda cari tidak tersedia.</p>
                <Link to="/" className="mt-6 px-6 py-2 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 transition-colors">Kembali ke Beranda</Link>
              </div>} />
            </Routes>
          </main>
          <Footer />
        </div>
      </Router>
    </AuthProvider>
  );
}

// --- Helper Components & Pages ---

const LoginPage = () => {
  const { user, isAdmin, login, loading, loginError } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && user && isAdmin) {
      navigate('/admin');
    }
  }, [user, isAdmin, loading, navigate]);

  if (loading) return <div className="flex items-center justify-center h-screen"><Clock className="animate-spin text-emerald-600" /></div>;

  return (
    <div className="max-w-md mx-auto px-4 py-20">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white p-8 rounded-3xl shadow-xl border border-gray-100 text-center"
      >
        <div className="bg-emerald-100 w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-6">
          <LogIn className="w-8 h-8 text-emerald-600" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900 mb-2">Login Panitia</h2>
        <p className="text-gray-600 mb-8">Silakan masuk menggunakan akun Google yang terdaftar sebagai panitia.</p>
        
        {loginError && (
          <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-xl text-sm text-red-600 flex items-start gap-3 text-left">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <p>{loginError}</p>
          </div>
        )}
        
        {user ? (
          <div className="space-y-4">
            <div className="p-4 bg-amber-50 border border-amber-100 rounded-xl text-sm text-amber-800">
              <p className="font-bold">Akses Terbatas</p>
              <p>Akun <strong>{user.email}</strong> tidak memiliki akses admin.</p>
            </div>
            <button
              onClick={() => auth.signOut().then(() => login())}
              className="w-full py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all flex items-center justify-center gap-2"
            >
              Ganti Akun
            </button>
          </div>
        ) : (
          <button
            onClick={login}
            className="w-full py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all flex items-center justify-center gap-2"
          >
            <LogIn className="w-5 h-5" />
            Login dengan Google
          </button>
        )}
        
        <Link to="/" className="block mt-6 text-sm text-gray-500 hover:underline">
          Kembali ke Beranda
        </Link>
      </motion.div>
    </div>
  );
};

const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAdmin, loading, login } = useAuth();
  
  if (loading) return <div className="flex items-center justify-center h-screen"><Clock className="animate-spin text-emerald-600" /></div>;
  
  if (!user) {
    return (
      <div className="flex flex-col items-center justify-center h-screen text-center p-4">
        <LogIn className="w-16 h-16 text-emerald-600 mb-4" />
        <h2 className="text-2xl font-bold text-gray-900">Login Diperlukan</h2>
        <p className="text-gray-600 mt-2">Silakan login dengan akun panitia untuk mengakses halaman ini.</p>
        <Link
          to="/login"
          className="mt-6 px-8 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 flex items-center gap-2"
        >
          <LogIn className="w-5 h-5" />
          Ke Halaman Login
        </Link>
        <Link to="/" className="mt-4 text-gray-500 hover:underline text-sm">Kembali ke Beranda</Link>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center h-screen text-center p-4">
        <AlertCircle className="w-16 h-16 text-red-500 mb-4" />
        <h2 className="text-2xl font-bold text-gray-900">Akses Ditolak</h2>
        <p className="text-gray-600 mt-2">Akun Anda ({user.email}) tidak memiliki hak akses sebagai panitia.</p>
        <p className="text-sm text-gray-500 mt-1 italic">Pastikan Anda menggunakan email yang terdaftar sebagai admin.</p>
        <div className="flex gap-4 mt-6">
          <Link to="/" className="px-6 py-2 bg-white text-gray-700 border border-gray-200 rounded-lg font-medium hover:bg-gray-50 transition-colors">Beranda</Link>
          <button
            onClick={() => {
              // Sign out first to allow switching accounts
              auth.signOut().then(() => login());
            }}
            className="px-6 py-2 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 transition-colors"
          >
            Ganti Akun
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';

// --- Constants & Helpers ---
const NIK_REGEX = /^[0-9]{16}$/;
const ACADEMIC_YEAR_REGEX = /^[0-9]{4}([/\-][0-9]{4})?$/;
const DEFAULT_ACADEMIC_YEAR = '2026/2027';
const ADMIN_WHATSAPP_NUMBER = '6285716555746';
const ADMIN_WHATSAPP_DISPLAY = '085716555746';

const getJakartaDateKey = (): string => {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(formatted)) {
      return formatted;
    }
  } catch {
    // Fallback below
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const studentSchema = z.object({
  fullName: z.string().trim().min(3, 'Nama lengkap minimal 3 karakter').max(100, 'Nama lengkap maksimal 100 karakter'),
  nik: z.string().trim().regex(NIK_REGEX, 'NIK harus terdiri dari 16 digit angka'),
  birthPlace: z.string().trim().min(2, 'Tempat lahir minimal 2 karakter').max(100, 'Tempat lahir maksimal 100 karakter'),
  birthDate: z.string().min(1, 'Tanggal lahir harus diisi').max(20),
  gender: z.enum(['Laki-laki', 'Perempuan']),
  sdClass: z.string().min(1, 'Kelas di SD harus dipilih').max(30),
  fatherName: z.string().trim().min(2, 'Nama ayah minimal 2 karakter').max(100, 'Nama ayah maksimal 100 karakter'),
  motherName: z.string().trim().min(2, 'Nama ibu minimal 2 karakter').max(100, 'Nama ibu maksimal 100 karakter'),
  parentName: z.string().trim().max(100, 'Nama wali maksimal 100 karakter').optional(),
  phoneNumber: z.string().trim().min(10, 'Nomor telepon minimal 10 digit').max(20, 'Nomor telepon maksimal 20 digit'),
  address: z.string().trim().min(5, 'Alamat minimal 5 karakter').max(500, 'Alamat maksimal 500 karakter'),
});

type StudentFormValues = z.infer<typeof studentSchema>;

// --- Pages ---

const RegisterPage = () => {
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [academicYear, setAcademicYear] = useState<string>(DEFAULT_ACADEMIC_YEAR);
  const [photo, setPhoto] = useState<ProcessedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const { register, handleSubmit, setValue, formState: { errors } } = useForm<StudentFormValues>({
    resolver: zodResolver(studentSchema),
    defaultValues: {
      gender: 'Laki-laki',
      parentName: '',
    },
  });

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      try {
        const settingsSnap = await getDoc(doc(db, 'settings', 'madrasah'));
        if (active && settingsSnap.exists() && settingsSnap.data().academicYear) {
          setAcademicYear(settingsSnap.data().academicYear);
        }
      } catch (err) {
        console.error('Failed to load academic year setting:', err);
      }
    };
    loadSettings();
    return () => {
      active = false;
    };
  }, []);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoError(null);
    setIsProcessingPhoto(true);
    try {
      const processed = await processRedBgPhoto(file);
      setPhoto(processed);
    } catch (err: any) {
      setPhotoError(err?.message || 'Gagal memproses foto. Silakan coba foto lain.');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const onSubmit = async (data: StudentFormValues) => {
    if (!photo) {
      setPhotoError('Pas foto 3x4 dengan background merah wajib diunggah.');
      return;
    }

    setIsSubmitting(true);
    const dateKey = getJakartaDateKey();
    let activePath = `counters/${dateKey}`;
    try {
      const resolvedParentName = data.parentName && data.parentName.trim().length >= 2
        ? data.parentName.trim()
        : data.fatherName.trim();

      const regId = await runTransaction(db, async (tx) => {
        const counterRef = doc(db, 'counters', dateKey);
        const counterSnap = await tx.get(counterRef);
        const prevNumber = counterSnap.exists() ? Number(counterSnap.data().lastNumber || 0) : 0;
        const nextNumber = prevNumber + 1;
        const generatedId = `${dateKey}-${String(nextNumber).padStart(3, '0')}`;
        activePath = `students/${generatedId}`;

        if (!counterSnap.exists()) {
          tx.set(counterRef, {
            dateKey,
            lastNumber: 1,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(counterRef, {
            lastNumber: nextNumber,
            updatedAt: serverTimestamp(),
          });
        }

        const studentData = {
          fullName: data.fullName.trim(),
          nik: data.nik.trim(),
          birthPlace: data.birthPlace.trim(),
          birthDate: data.birthDate,
          gender: data.gender,
          sdClass: data.sdClass,
          fatherName: data.fatherName.trim(),
          motherName: data.motherName.trim(),
          parentName: resolvedParentName,
          phoneNumber: data.phoneNumber.trim(),
          address: data.address.trim(),
          academicYear,
          hasPhoto: true,
          registrationNumber: generatedId,
          status: 'pending',
          createdAt: serverTimestamp(),
        };

        tx.set(doc(db, 'students', generatedId), studentData);
        tx.set(doc(db, 'students', generatedId, 'photos', 'passport'), {
          dataUrl: photo.dataUrl,
          contentType: photo.contentType,
          updatedAt: serverTimestamp(),
        });

        return generatedId;
      });

      navigate(`/success/${regId}`, {
        state: {
          fullName: data.fullName.trim(),
          academicYear,
        },
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, activePath);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-3xl shadow-xl border border-gray-100 overflow-hidden"
      >
        <div className="bg-emerald-600 p-8 text-white">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/40 text-emerald-50 text-xs font-semibold mb-3">
            <Calendar className="w-3.5 h-3.5" />
            Tahun Ajaran {academicYear}
          </div>
          <h2 className="text-3xl font-bold mb-2">Formulir Pendaftaran</h2>
          <p className="text-emerald-100">Silakan lengkapi data calon siswa dengan benar.</p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="p-8 space-y-8">
          {/* Section: Data Calon Siswa */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-emerald-700 uppercase tracking-wider border-b border-emerald-100 pb-2">
              Data Calon Siswa
            </h3>
            <div className="grid md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">Nama Lengkap Calon Siswa</label>
                <input
                  {...register('fullName')}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none"
                  placeholder="Contoh: Ahmad Abdullah"
                />
                {errors.fullName && <p className="text-xs text-red-500">{errors.fullName.message}</p>}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">NIK (Nomor Induk Kependudukan)</label>
                <input
                  {...register('nik')}
                  inputMode="numeric"
                  maxLength={16}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 16);
                    setValue('nik', digitsOnly, { shouldValidate: true });
                  }}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none font-mono"
                  placeholder="16 digit angka sesuai KK"
                />
                {errors.nik && <p className="text-xs text-red-500">{errors.nik.message}</p>}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">Jenis Kelamin</label>
                <select
                  {...register('gender')}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none bg-white"
                >
                  <option value="Laki-laki">Laki-laki</option>
                  <option value="Perempuan">Perempuan</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">Kelas di SD</label>
                <select
                  {...register('sdClass')}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none bg-white"
                >
                  <option value="">Pilih Kelas</option>
                  <option value="Belum Sekolah">Belum Sekolah</option>
                  <option value="Kelas 1">Kelas 1</option>
                  <option value="Kelas 2">Kelas 2</option>
                  <option value="Kelas 3">Kelas 3</option>
                  <option value="Kelas 4">Kelas 4</option>
                  <option value="Kelas 5">Kelas 5</option>
                  <option value="Kelas 6">Kelas 6</option>
                </select>
                {errors.sdClass && <p className="text-xs text-red-500">{errors.sdClass.message}</p>}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">Tempat Lahir</label>
                <input
                  {...register('birthPlace')}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none"
                  placeholder="Contoh: Jakarta"
                />
                {errors.birthPlace && <p className="text-xs text-red-500">{errors.birthPlace.message}</p>}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">Tanggal Lahir</label>
                <input
                  type="date"
                  {...register('birthDate')}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none"
                />
                {errors.birthDate && <p className="text-xs text-red-500">{errors.birthDate.message}</p>}
              </div>
            </div>
          </div>

          {/* Section: Data Orang Tua / Wali */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-emerald-700 uppercase tracking-wider border-b border-emerald-100 pb-2">
              Data Orang Tua / Wali
            </h3>
            <div className="grid md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">Nama Ayah</label>
                <input
                  {...register('fatherName')}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none"
                  placeholder="Nama lengkap ayah kandung"
                />
                {errors.fatherName && <p className="text-xs text-red-500">{errors.fatherName.message}</p>}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">Nama Ibu</label>
                <input
                  {...register('motherName')}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none"
                  placeholder="Nama lengkap ibu kandung"
                />
                {errors.motherName && <p className="text-xs text-red-500">{errors.motherName.message}</p>}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">
                  Nama Wali <span className="text-gray-400 font-normal">(opsional)</span>
                </label>
                <input
                  {...register('parentName')}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none"
                  placeholder="Kosongkan jika sama dengan Nama Ayah"
                />
                {errors.parentName && <p className="text-xs text-red-500">{errors.parentName.message}</p>}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">Nomor Telepon (WhatsApp)</label>
                <input
                  {...register('phoneNumber')}
                  inputMode="tel"
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none"
                  placeholder="0812xxxxxxxx"
                />
                {errors.phoneNumber && <p className="text-xs text-red-500">{errors.phoneNumber.message}</p>}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-semibold text-gray-700">Alamat Lengkap</label>
              <textarea
                {...register('address')}
                rows={3}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none resize-none"
                placeholder="Alamat tempat tinggal sekarang"
              />
              {errors.address && <p className="text-xs text-red-500">{errors.address.message}</p>}
            </div>
          </div>

          {/* Section: Pas Foto Background Merah */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-emerald-700 uppercase tracking-wider border-b border-emerald-100 pb-2">
              Pas Foto 3×4 (Background Merah)
            </h3>
            <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-center p-5 rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50/70">
              <div className="w-28 h-[149px] rounded-xl overflow-hidden flex-shrink-0 border-2 border-red-200 bg-red-600/90 shadow-inner flex flex-col items-center justify-center text-white relative">
                {photo ? (
                  <img
                    src={photo.dataUrl}
                    alt="Preview pas foto calon siswa"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center px-2">
                    <Camera className="w-7 h-7 mx-auto mb-1.5 opacity-90" />
                    <span className="text-[11px] font-bold block leading-tight">Foto 3×4</span>
                    <span className="text-[10px] opacity-90 block mt-0.5">BG Merah</span>
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-3">
                <div>
                  <p className="text-sm font-semibold text-gray-800">
                    Unggah Pas Foto Calon Siswa <span className="text-red-500">*</span>
                  </p>
                  <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                    Gunakan pas foto resmi dengan latar belakang (background) merah. Format JPG, PNG, atau WebP, maks. 5 MB. Foto otomatis disesuaikan ke rasio 3×4.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <label className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition-all ${
                    isProcessingPhoto
                      ? 'bg-gray-200 text-gray-500 pointer-events-none'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm'
                  }`}>
                    {isProcessingPhoto ? (
                      <Clock className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    {isProcessingPhoto ? 'Memproses...' : photo ? 'Ganti Foto' : 'Pilih Foto'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handlePhotoChange}
                      disabled={isProcessingPhoto}
                    />
                  </label>

                  {photo && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhoto(null);
                        setPhotoError(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-white border border-gray-200 text-gray-600 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-all"
                    >
                      <Trash2 className="w-4 h-4" />
                      Hapus
                    </button>
                  )}
                </div>

                {photo && !photoError && (
                  <p className="text-xs text-emerald-700 font-medium flex items-center gap-1.5">
                    <CheckCircle className="w-3.5 h-3.5" />
                    Foto siap dikirim (rasio 3×4)
                  </p>
                )}
                {photoError && (
                  <p className="text-xs text-red-500 font-medium flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                    {photoError}
                  </p>
                )}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || isProcessingPhoto}
            className="w-full py-4 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isSubmitting ? <Clock className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
            Kirim Pendaftaran
          </button>
        </form>
      </motion.div>
    </div>
  );
};

const SuccessPage = () => {
  const { regId } = useParams<{ regId: string }>();
  const location = useLocation();
  const routeState = (location.state || {}) as { fullName?: string; academicYear?: string };
  const [studentName, setStudentName] = useState<string>(routeState.fullName || '');
  const [academicYear, setAcademicYear] = useState<string>(routeState.academicYear || '');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!regId || (studentName && academicYear)) return;
    let active = true;
    const loadInfo = async () => {
      try {
        const snap = await getDoc(doc(db, 'students', regId));
        if (active && snap.exists()) {
          const data = snap.data();
          if (!studentName && data.fullName) setStudentName(data.fullName);
          if (!academicYear && data.academicYear) setAcademicYear(data.academicYear);
        }
      } catch (err) {
        console.error('Failed to fetch registration summary:', err);
      }
    };
    loadInfo();
    return () => {
      active = false;
    };
  }, [regId, studentName, academicYear]);

  const copyToClipboard = () => {
    if (!regId) return;
    navigator.clipboard.writeText(regId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const waMessage = [
    `Assalamu'alaikum Admin Panitia PSB MDTA ABU DZAR,`,
    ``,
    `Saya ingin melakukan konfirmasi pendaftaran siswa baru:`,
    `- No. Registrasi: ${regId || '-'}`,
    studentName ? `- Nama Calon Siswa: ${studentName}` : null,
    academicYear ? `- Tahun Ajaran: ${academicYear}` : null,
    ``,
    `Mohon informasi proses selanjutnya. Terima kasih.`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const waConfirmUrl = `https://wa.me/${ADMIN_WHATSAPP_NUMBER}?text=${encodeURIComponent(waMessage)}`;

  return (
    <div className="max-w-2xl mx-auto px-4 py-12 text-center">
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-white p-8 sm:p-12 rounded-[2.5rem] shadow-2xl shadow-emerald-100 border border-emerald-50 relative overflow-hidden"
      >
        <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-50 rounded-full -mr-16 -mt-16 opacity-50" />

        <div className="w-24 h-24 bg-emerald-600 text-white rounded-3xl flex items-center justify-center mx-auto mb-8 rotate-3 shadow-lg shadow-emerald-200">
          <CheckCircle className="w-12 h-12" />
        </div>

        <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">
          Alhamdulillah, <br />
          <span className="text-emerald-600">Pendaftaran Berhasil!</span>
        </h2>

        <div className="max-w-md mx-auto mb-8">
          <p className="text-gray-600 leading-relaxed">
            Data pendaftaran Anda telah masuk ke sistem kami. <span className="font-bold text-gray-900">PENTING:</span> Mohon simpan atau screenshot nomor registrasi di bawah ini agar tidak hilang.
          </p>
        </div>

        <div className="relative group mb-8">
          <div className="absolute inset-0 bg-emerald-600 blur-2xl opacity-10 group-hover:opacity-20 transition-opacity" />
          <div className="relative bg-white p-6 sm:p-8 rounded-3xl border-2 border-dashed border-emerald-200 flex flex-col items-center justify-center">
            <p className="text-xs font-bold text-emerald-600 uppercase tracking-[0.2em] mb-3">Nomor Registrasi Anda</p>
            <p className="text-3xl sm:text-5xl font-black text-gray-900 tracking-tight mb-2 font-mono break-all">{regId}</p>
            {(studentName || academicYear) && (
              <p className="text-sm text-gray-500 mb-5">
                {studentName}
                {studentName && academicYear ? ' • ' : ''}
                {academicYear ? `TA ${academicYear}` : ''}
              </p>
            )}

            <button
              type="button"
              onClick={copyToClipboard}
              className={`flex items-center gap-2 px-6 py-3 rounded-xl font-bold transition-all ${
                copied
                  ? 'bg-emerald-600 text-white scale-95'
                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              {copied ? <CheckCircle className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
              {copied ? 'Nomor Tersalin!' : 'Salin Nomor Registrasi'}
            </button>
          </div>
        </div>

        {/* WhatsApp Confirmation Card */}
        <div className="bg-green-50 border border-green-200 rounded-3xl p-6 mb-8 text-left">
          <div className="flex items-start gap-3 mb-4">
            <div className="bg-green-600 text-white p-2.5 rounded-2xl flex-shrink-0">
              <MessageCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-gray-900 text-base">Langkah Selanjutnya: Konfirmasi WhatsApp</h3>
              <p className="text-sm text-gray-600 mt-1 leading-relaxed">
                Mohon segera lakukan konfirmasi pendaftaran Anda ke panitia PSB melalui WhatsApp di nomor{' '}
                <span className="font-bold text-green-800 font-mono">{ADMIN_WHATSAPP_DISPLAY}</span>.
              </p>
            </div>
          </div>
          <a
            href={waConfirmUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 bg-green-600 text-white rounded-2xl font-bold hover:bg-green-700 transition-all shadow-lg shadow-green-200"
          >
            <MessageCircle className="w-5 h-5" />
            Konfirmasi via WhatsApp ({ADMIN_WHATSAPP_DISPLAY})
          </a>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Link
            to="/progress"
            className="flex items-center justify-center gap-2 px-8 py-4 bg-emerald-600 text-white rounded-2xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200"
          >
            <Search className="w-5 h-5" />
            Cek Progres
          </Link>
          <Link
            to="/"
            className="flex items-center justify-center gap-2 px-8 py-4 bg-gray-50 text-gray-600 rounded-2xl font-bold hover:bg-gray-100 transition-all"
          >
            <HomeIcon className="w-5 h-5" />
            Ke Beranda
          </Link>
        </div>

        <p className="mt-8 text-xs text-gray-400 italic">
          *Gunakan nomor ini untuk mengecek status penerimaan di halaman &quot;Cek Progres&quot;.
        </p>
      </motion.div>
    </div>
  );
};

const ProgressPage = () => {
  const [regId, setRegId] = useState('');
  const [student, setStudent] = useState<any>(null);
  const [studentPhoto, setStudentPhoto] = useState<string | null>(null);
  const [madrasahLogo, setMadrasahLogo] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadLogo = async () => {
      try {
        const logoSnap = await getDoc(doc(db, 'settings', 'madrasah'));
        if (active && logoSnap.exists()) {
          setMadrasahLogo(logoSnap.data().logoDataUrl || null);
        }
      } catch (err) {
        console.error('Failed to load madrasah logo:', err);
      }
    };
    loadLogo();
    return () => {
      active = false;
    };
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regId.trim()) return;
    
    const cleanRegId = regId.trim().toUpperCase();
    setIsSearching(true);
    setError('');
    setStudent(null);
    setStudentPhoto(null);
    
    const path = `students/${cleanRegId}`;
    try {
      const docRef = doc(db, 'students', cleanRegId);
      const docSnap = await getDoc(docRef);
      
      if (docSnap.exists()) {
        const data = docSnap.data();
        setStudent(data);
        if (data.hasPhoto) {
          try {
            const photoSnap = await getDoc(doc(db, 'students', cleanRegId, 'photos', 'passport'));
            if (photoSnap.exists()) {
              setStudentPhoto(photoSnap.data().dataUrl || null);
            }
          } catch (photoErr) {
            console.error('Failed to load student photo:', photoErr);
          }
        }
      } else {
        setError('Nomor registrasi tidak ditemukan. Silakan cek kembali.');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-12">
      <div className="text-center mb-12">
        <h2 className="text-3xl font-bold text-gray-900 mb-4">Cek Progres Pendaftaran</h2>
        <p className="text-gray-600">Masukkan nomor registrasi yang Anda dapatkan setelah mendaftar.</p>
      </div>

      <form onSubmit={handleSearch} className="flex gap-2 mb-12">
        <input
          value={regId}
          onChange={(e) => setRegId(e.target.value)}
          placeholder="Masukkan No. Registrasi (Contoh: 2026-04-01-001)"
          className="flex-grow px-6 py-4 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all outline-none text-lg font-mono"
        />
        <button
          type="submit"
          disabled={isSearching}
          className="px-8 py-4 bg-emerald-600 text-white rounded-2xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 flex items-center gap-2"
        >
          {isSearching ? <Clock className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />}
          Cari
        </button>
      </form>

      <AnimatePresence mode="wait">
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="p-6 bg-red-50 border border-red-100 rounded-2xl flex items-center gap-4 text-red-700"
          >
            <AlertCircle className="w-6 h-6 flex-shrink-0" />
            <p>{error}</p>
          </motion.div>
        )}

        {student && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white p-8 rounded-3xl shadow-xl border border-gray-100"
          >
            <div className="flex justify-between items-start mb-8">
              <div>
                <p className="text-sm text-gray-500 uppercase tracking-wider mb-1">Status Pendaftaran</p>
                <div className={`inline-flex items-center px-4 py-2 rounded-full text-sm font-bold gap-2 ${
                  student.status === 'accepted' ? 'bg-emerald-100 text-emerald-700' :
                  student.status === 'rejected' ? 'bg-red-100 text-red-700' :
                  'bg-amber-100 text-amber-700'
                }`}>
                  {student.status === 'accepted' ? <CheckCircle className="w-4 h-4" /> :
                   student.status === 'rejected' ? <X className="w-4 h-4" /> :
                   <Clock className="w-4 h-4" />}
                  {student.status === 'accepted' ? 'DITERIMA' :
                   student.status === 'rejected' ? 'TIDAK DITERIMA' :
                   'MENUNGGU PROSES'}
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm text-gray-500 uppercase tracking-wider mb-1">No. Registrasi</p>
                <p className="text-xl font-mono font-bold text-gray-900">{student.registrationNumber}</p>
              </div>
            </div>

            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row gap-6 py-4 border-y border-gray-50 items-start">
                {studentPhoto && (
                  <img
                    src={studentPhoto}
                    alt={`Foto ${student.fullName}`}
                    className="w-24 h-32 object-cover rounded-xl border border-gray-200 shadow-sm flex-shrink-0"
                  />
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 w-full">
                  <div>
                    <p className="text-xs text-gray-400 uppercase tracking-wider mb-1">Nama Calon Siswa</p>
                    <p className="font-semibold text-gray-900">{student.fullName}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 uppercase tracking-wider mb-1">Jenis Kelamin</p>
                    <p className="font-semibold text-gray-900">{student.gender}</p>
                  </div>
                  {student.nik && (
                    <div>
                      <p className="text-xs text-gray-400 uppercase tracking-wider mb-1">NIK</p>
                      <p className="font-mono font-semibold text-gray-900">{student.nik}</p>
                    </div>
                  )}
                  {(student.fatherName || student.motherName) && (
                    <div>
                      <p className="text-xs text-gray-400 uppercase tracking-wider mb-1">Orang Tua (Ayah / Ibu)</p>
                      <p className="font-semibold text-gray-900 text-sm">
                        {student.fatherName || '-'} / {student.motherName || '-'}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {student.status === 'accepted' && (
                <div className="p-6 bg-emerald-50 rounded-2xl border border-emerald-100">
                  <div className="flex items-start gap-3 mb-3">
                    {madrasahLogo && (
                      <img
                        src={madrasahLogo}
                        alt="Logo MDTA Abu Dzar"
                        className="w-12 h-12 object-contain rounded-lg bg-white p-1 border border-emerald-200 flex-shrink-0"
                      />
                    )}
                    <div>
                      <h4 className="font-bold text-emerald-800 flex items-center gap-2">
                        <CheckCircle className="w-5 h-5" />
                        Selamat! Anda Diterima
                      </h4>
                      <p className="text-xs text-emerald-700 mt-0.5">
                        Silakan cetak Surat Keterangan Diterima di bawah ini untuk dibawa saat daftar ulang.
                      </p>
                    </div>
                  </div>
                  <div className="text-sm text-emerald-700 leading-relaxed space-y-2">
                    <p>Silakan datang ke MDTA ABU DZAR pada jam kerja untuk melakukan daftar ulang dengan membawa berkas:</p>
                    <ul className="list-decimal list-inside ml-2">
                      <li>Fotokopi Akte Kelahiran</li>
                      <li>Fotokopi Kartu Keluarga</li>
                      <li>Pas foto 3x4 2 lembar dengan background merah</li>
                      <li>Surat Keterangan Diterima yang ditandatangani orang tua (Cetak/Download di bawah)</li>
                    </ul>
                    <div className="pt-4">
                      <button
                        type="button"
                        onClick={() =>
                          generateAdminStudentPdf(student, studentPhoto, madrasahLogo, 'accepted')
                        }
                        className="flex items-center justify-center gap-2 w-full sm:w-auto px-6 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100"
                      >
                        <Printer className="w-5 h-5" />
                        Cetak / Download Hasil Diterima (PDF)
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {student.status === 'pending' && (
                <div className="p-6 bg-amber-50 rounded-2xl border border-amber-100">
                  <h4 className="font-bold text-amber-800 mb-2 flex items-center gap-2">
                    <Clock className="w-5 h-5" />
                    Sedang Diproses
                  </h4>
                  <p className="text-sm text-amber-700 leading-relaxed">
                    Pendaftaran Anda telah berhasil diterima dan saat ini sedang dalam proses verifikasi. Mohon menunggu, kami akan segera memberikan informasi lanjutan.
                  </p>
                </div>
              )}

              {student.status === 'rejected' && (
                <div className="p-6 bg-red-50 rounded-2xl border border-red-100">
                  <h4 className="font-bold text-red-800 mb-2 flex items-center gap-2">
                    <AlertCircle className="w-5 h-5" />
                    Mohon Maaf
                  </h4>
                  <p className="text-sm text-red-700 leading-relaxed">
                    Pendaftaran Anda belum dapat kami terima untuk saat ini. Terima kasih atas minat Anda untuk mendaftarkan putra/putri-nya pada MDTA ABU DZAR.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const AdminDashboard = () => {
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  
  const [editingStudent, setEditingStudent] = useState<any | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editPhotoDataUrl, setEditPhotoDataUrl] = useState<string | null>(null);
  const [editPhotoDirty, setEditPhotoDirty] = useState<'unchanged' | 'updated' | 'removed'>('unchanged');
  const [isLoadingEditPhoto, setIsLoadingEditPhoto] = useState(false);
  const [isProcessingEditPhoto, setIsProcessingEditPhoto] = useState(false);
  const [previewStudent, setPreviewStudent] = useState<any | null>(null);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const [isLoadingPreviewPhoto, setIsLoadingPreviewPhoto] = useState(false);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [madrasahLogo, setMadrasahLogo] = useState<string | null>(null);
  const [isLogoModalOpen, setIsLogoModalOpen] = useState(false);
  const [logoDraft, setLogoDraft] = useState<{ dataUrl: string; contentType: 'image/png' | 'image/jpeg' } | null>(null);
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);
  const [isSavingLogo, setIsSavingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoSuccess, setLogoSuccess] = useState<string | null>(null);

  const [academicYear, setAcademicYear] = useState<string>(DEFAULT_ACADEMIC_YEAR);
  const [isYearModalOpen, setIsYearModalOpen] = useState(false);
  const [yearInput, setYearInput] = useState<string>(DEFAULT_ACADEMIC_YEAR);
  const [isSavingYear, setIsSavingYear] = useState(false);
  const [yearError, setYearError] = useState<string | null>(null);
  const [yearSuccess, setYearSuccess] = useState<string | null>(null);

  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetDateKey, setResetDateKey] = useState<string>(() => getJakartaDateKey());
  const [activeCounters, setActiveCounters] = useState<Array<{ dateKey: string; lastNumber: number }>>([]);
  const [isLoadingCounters, setIsLoadingCounters] = useState(false);
  const [isResettingCounter, setIsResettingCounter] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [alsoDeleteStudents, setAlsoDeleteStudents] = useState(false);

  const [editForm, setEditForm] = useState({
    fullName: '',
    nik: '',
    gender: 'Laki-laki',
    birthPlace: '',
    birthDate: '',
    sdClass: '',
    fatherName: '',
    motherName: '',
    parentName: '',
    phoneNumber: '',
    address: '',
    academicYear: DEFAULT_ACADEMIC_YEAR,
    status: 'pending'
  });

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      try {
        const settingsSnap = await getDoc(doc(db, 'settings', 'madrasah'));
        if (active && settingsSnap.exists()) {
          const data = settingsSnap.data();
          setMadrasahLogo(data.logoDataUrl || null);
          if (data.academicYear) {
            setAcademicYear(data.academicYear);
            setYearInput(data.academicYear);
          }
        }
      } catch (err) {
        console.error('Failed to load madrasah settings:', err);
      }
    };
    loadSettings();
    return () => {
      active = false;
    };
  }, []);

  const handleOpenYearModal = () => {
    setYearInput(academicYear);
    setYearError(null);
    setYearSuccess(null);
    setIsYearModalOpen(true);
  };

  const loadActiveCounters = async () => {
    setIsLoadingCounters(true);
    try {
      const snap = await getDocs(query(collection(db, 'counters'), limit(50)));
      const list = snap.docs
        .map((d) => ({
          dateKey: d.id,
          lastNumber: Number(d.data().lastNumber || 0),
        }))
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      setActiveCounters(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'counters');
    } finally {
      setIsLoadingCounters(false);
    }
  };

  const handleOpenResetModal = () => {
    setResetDateKey(getJakartaDateKey());
    setResetError(null);
    setResetSuccess(null);
    setAlsoDeleteStudents(false);
    setIsResetModalOpen(true);
    loadActiveCounters();
  };

  const selectedCounter = activeCounters.find((c) => c.dateKey === resetDateKey);
  const conflictingStudents = useMemo(
    () =>
      students.filter((s) => {
        const reg = String(s.registrationNumber || s.id || '');
        return resetDateKey.length === 10 && reg.startsWith(`${resetDateKey}-`);
      }),
    [students, resetDateKey]
  );
  const hasFirstIdConflict = conflictingStudents.some(
    (s) => String(s.registrationNumber || s.id || '') === `${resetDateKey}-001`
  );

  const handleResetCounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(resetDateKey)) {
      setResetError('Pilih tanggal yang valid (format YYYY-MM-DD).');
      return;
    }
    if (hasFirstIdConflict && !alsoDeleteStudents) {
      setResetError(
        `Nomor ${resetDateKey}-001 masih dipakai oleh data siswa yang ada. Centang opsi hapus data tanggal tersebut atau hapus secara manual terlebih dahulu.`
      );
      return;
    }

    setIsResettingCounter(true);
    setResetError(null);
    setResetSuccess(null);
    const path = `counters/${resetDateKey}`;
    try {
      const refsToDelete = [doc(db, 'counters', resetDateKey)];
      if (alsoDeleteStudents && conflictingStudents.length > 0) {
        conflictingStudents.forEach((s) => {
          if (s.hasPhoto) {
            refsToDelete.push(doc(db, 'students', s.id, 'photos', 'passport'));
          }
          refsToDelete.push(doc(db, 'students', s.id));
        });
      }

      // Firestore batch limit is 500 operations; chunk safely at 400
      for (let i = 0; i < refsToDelete.length; i += 400) {
        const batch = writeBatch(db);
        refsToDelete.slice(i, i + 400).forEach((ref) => batch.delete(ref));
        await batch.commit();
      }

      setActiveCounters((prev) => prev.filter((c) => c.dateKey !== resetDateKey));
      setAlsoDeleteStudents(false);
      setResetSuccess(
        `Nomor registrasi tanggal ${resetDateKey} berhasil direset. Pendaftar berikutnya akan dimulai dari ${resetDateKey}-001.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    } finally {
      setIsResettingCounter(false);
    }
  };

  const handleSaveAcademicYear = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = yearInput.trim();
    if (!ACADEMIC_YEAR_REGEX.test(trimmed)) {
      setYearError('Format tahun ajaran tidak valid. Gunakan format seperti 2026/2027 atau 2027/2028.');
      return;
    }
    setIsSavingYear(true);
    setYearError(null);
    setYearSuccess(null);
    const path = 'settings/madrasah';
    try {
      await setDoc(
        doc(db, 'settings', 'madrasah'),
        {
          academicYear: trimmed,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setAcademicYear(trimmed);
      setYearSuccess(`Tahun penerimaan aktif berhasil diubah menjadi ${trimmed}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setIsSavingYear(false);
    }
  };

  const handleOpenLogoModal = () => {
    setLogoDraft(null);
    setLogoError(null);
    setLogoSuccess(null);
    setIsLogoModalOpen(true);
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);
    setLogoSuccess(null);
    setIsProcessingLogo(true);
    try {
      const processed = await processMadrasahLogo(file);
      setLogoDraft(processed);
    } catch (err: any) {
      setLogoError(err?.message || 'Gagal memproses file logo.');
    } finally {
      setIsProcessingLogo(false);
    }
  };

  const handleSaveLogo = async () => {
    if (!logoDraft) return;
    setIsSavingLogo(true);
    setLogoError(null);
    setLogoSuccess(null);
    const path = 'settings/madrasah';
    try {
      await setDoc(
        doc(db, 'settings', 'madrasah'),
        {
          logoDataUrl: logoDraft.dataUrl,
          contentType: logoDraft.contentType,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setMadrasahLogo(logoDraft.dataUrl);
      setLogoDraft(null);
      setLogoSuccess('Logo kop surat berhasil disimpan dan otomatis digunakan di semua cetakan PDF.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setIsSavingLogo(false);
    }
  };

  const handleDeleteLogo = async () => {
    setIsSavingLogo(true);
    setLogoError(null);
    setLogoSuccess(null);
    const path = 'settings/madrasah';
    try {
      await updateDoc(doc(db, 'settings', 'madrasah'), {
        logoDataUrl: deleteField(),
        contentType: deleteField(),
        updatedAt: serverTimestamp(),
      });
      setMadrasahLogo(null);
      setLogoDraft(null);
      setLogoSuccess('Logo kustom dihapus. Kop surat kembali menggunakan lambang default.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setIsSavingLogo(false);
    }
  };

  const handlePrintStudentPdf = async (s: any, cachedPhoto?: string | null) => {
    const targetId = s.id || s.registrationNumber || 'unknown';
    setPrintingId(targetId);
    try {
      let photoUrl: string | null = cachedPhoto !== undefined ? cachedPhoto : null;
      if (cachedPhoto === undefined && s.hasPhoto && s.id) {
        try {
          const photoSnap = await getDoc(doc(db, 'students', s.id, 'photos', 'passport'));
          if (photoSnap.exists()) {
            photoUrl = photoSnap.data().dataUrl || null;
          }
        } catch (photoErr) {
          handleFirestoreError(photoErr, OperationType.GET, `students/${s.id}/photos/passport`);
        }
      }
      generateAdminStudentPdf(s, photoUrl, madrasahLogo, 'admin');
    } finally {
      setPrintingId(null);
    }
  };

  const handleOpenPhotoPreview = async (s: any) => {
    setPreviewStudent(s);
    setPreviewPhotoUrl(null);
    if (!s.hasPhoto) return;
    setIsLoadingPreviewPhoto(true);
    try {
      const photoSnap = await getDoc(doc(db, 'students', s.id, 'photos', 'passport'));
      if (photoSnap.exists()) {
        setPreviewPhotoUrl(photoSnap.data().dataUrl || null);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `students/${s.id}/photos/passport`);
    } finally {
      setIsLoadingPreviewPhoto(false);
    }
  };

  const handleOpenEdit = async (s: any) => {
    setEditingStudent(s);
    setEditError(null);
    setEditPhotoDataUrl(null);
    setEditPhotoDirty('unchanged');
    setEditForm({
      fullName: s.fullName || '',
      nik: s.nik || '',
      gender: s.gender || 'Laki-laki',
      birthPlace: s.birthPlace || '',
      birthDate: s.birthDate || '',
      sdClass: s.sdClass || '',
      fatherName: s.fatherName || '',
      motherName: s.motherName || '',
      parentName: s.parentName || '',
      phoneNumber: s.phoneNumber || '',
      address: s.address || '',
      academicYear: s.academicYear || '',
      status: s.status || 'pending',
    });

    if (s.hasPhoto) {
      setIsLoadingEditPhoto(true);
      try {
        const photoSnap = await getDoc(doc(db, 'students', s.id, 'photos', 'passport'));
        if (photoSnap.exists()) {
          setEditPhotoDataUrl(photoSnap.data().dataUrl || null);
        }
      } catch (err) {
        console.error('Failed to load edit photo:', err);
      } finally {
        setIsLoadingEditPhoto(false);
      }
    }
  };

  const handleEditPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setEditError(null);
    setIsProcessingEditPhoto(true);
    try {
      const processed = await processRedBgPhoto(file);
      setEditPhotoDataUrl(processed.dataUrl);
      setEditPhotoDirty('updated');
    } catch (err: any) {
      setEditError(err?.message || 'Gagal memproses foto.');
    } finally {
      setIsProcessingEditPhoto(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    setEditError(null);

    const trimmedNik = editForm.nik.trim();
    if (trimmedNik && !NIK_REGEX.test(trimmedNik)) {
      setEditError('NIK harus terdiri dari tepat 16 digit angka.');
      return;
    }

    const trimmedYear = editForm.academicYear.trim();
    if (trimmedYear && !ACADEMIC_YEAR_REGEX.test(trimmedYear)) {
      setEditError('Format tahun ajaran tidak valid. Gunakan format seperti 2026/2027.');
      return;
    }

    setIsSavingEdit(true);
    const path = `students/${editingStudent.id}`;
    try {
      const nextHasPhoto =
        editPhotoDirty === 'updated'
          ? true
          : editPhotoDirty === 'removed'
            ? false
            : Boolean(editingStudent.hasPhoto);

      const resolvedParentName =
        editForm.parentName.trim() ||
        editForm.fatherName.trim() ||
        editingStudent.parentName ||
        '-';

      const batch = writeBatch(db);
      const updatePayload: Record<string, any> = {
        fullName: editForm.fullName.trim(),
        gender: editForm.gender,
        birthPlace: editForm.birthPlace.trim(),
        birthDate: editForm.birthDate,
        sdClass: editForm.sdClass,
        parentName: resolvedParentName,
        phoneNumber: editForm.phoneNumber.trim(),
        address: editForm.address.trim(),
        status: editForm.status,
        hasPhoto: nextHasPhoto,
      };
      if (trimmedNik) updatePayload.nik = trimmedNik;
      if (trimmedYear) updatePayload.academicYear = trimmedYear;
      if (editForm.fatherName.trim()) updatePayload.fatherName = editForm.fatherName.trim();
      if (editForm.motherName.trim()) updatePayload.motherName = editForm.motherName.trim();

      batch.update(doc(db, 'students', editingStudent.id), updatePayload);

      const photoRef = doc(db, 'students', editingStudent.id, 'photos', 'passport');
      if (editPhotoDirty === 'updated' && editPhotoDataUrl) {
        batch.set(photoRef, {
          dataUrl: editPhotoDataUrl,
          contentType: 'image/jpeg',
          updatedAt: serverTimestamp(),
        });
      } else if (editPhotoDirty === 'removed' && editingStudent.hasPhoto) {
        batch.delete(photoRef);
      }

      await batch.commit();
      setEditingStudent(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setIsSavingEdit(false);
    }
  };

  useEffect(() => {
    const path = 'students';
    const q = query(collection(db, path), limit(200));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setStudents(data);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    });
    return unsubscribe;
  }, []);

  const updateStatus = async (id: string, status: string) => {
    const path = `students/${id}`;
    try {
      await updateDoc(doc(db, 'students', id), { status });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const deleteStudent = async (id: string) => {
    const path = `students/${id}`;
    try {
      const target = students.find(s => s.id === id);
      const batch = writeBatch(db);
      if (target?.hasPhoto) {
        batch.delete(doc(db, 'students', id, 'photos', 'passport'));
      }
      batch.delete(doc(db, 'students', id));
      await batch.commit();
      setDeletingId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const availableYears = useMemo(() => {
    const yearSet = new Set<string>([academicYear]);
    students.forEach(s => {
      if (s.academicYear) yearSet.add(s.academicYear);
    });
    return Array.from(yearSet).sort((a, b) => b.localeCompare(a));
  }, [students, academicYear]);

  const yearScopedStudents = useMemo(
    () =>
      students.filter(s =>
        yearFilter === 'all' ? true : (s.academicYear || 'Belum Ditentukan') === yearFilter
      ),
    [students, yearFilter]
  );

  const filteredStudents = yearScopedStudents.filter(
    s => filter === 'all' || s.status === filter
  );

  const downloadData = () => {
    if (filteredStudents.length === 0) return;

    const headers = [
      'No. Registrasi',
      'Tahun Ajaran',
      'Nama Lengkap',
      'NIK',
      'Tempat Lahir',
      'Tanggal Lahir',
      'Jenis Kelamin',
      'Kelas SD',
      'Nama Ayah',
      'Nama Ibu',
      'Nama Orang Tua/Wali',
      'Nomor Telepon',
      'Alamat',
      'Foto',
      'Status',
      'Tanggal Daftar'
    ];

    const csvRows = [
      headers.join(','),
      ...filteredStudents.map(s => {
        const createdAt = s.createdAt?.toDate ? s.createdAt.toDate().toLocaleString() : '';
        return [
          `"${s.registrationNumber || ''}"`,
          `"${s.academicYear || '-'}"`,
          `"${(s.fullName || '').replace(/"/g, '""')}"`,
          `"'${s.nik || '-'}"`,
          `"${(s.birthPlace || '').replace(/"/g, '""')}"`,
          `"${s.birthDate || ''}"`,
          `"${s.gender || ''}"`,
          `"${s.sdClass || '-'}"`,
          `"${(s.fatherName || '-').replace(/"/g, '""')}"`,
          `"${(s.motherName || '-').replace(/"/g, '""')}"`,
          `"${(s.parentName || '-').replace(/"/g, '""')}"`,
          `"${s.phoneNumber || ''}"`,
          `"${(s.address || '').replace(/"/g, '""')}"`,
          `"${s.hasPhoto ? 'Ada' : 'Belum'}"`,
          `"${s.status || ''}"`,
          `"${createdAt}"`
        ].join(',');
      })
    ];

    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const suffix = yearFilter !== 'all' ? `_${yearFilter.replace(/[^\w]/g, '-')}` : '';
    link.setAttribute('download', `data_siswa_psb${suffix}_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const stats = {
    total: yearScopedStudents.length,
    pending: yearScopedStudents.filter(s => s.status === 'pending').length,
    accepted: yearScopedStudents.filter(s => s.status === 'accepted').length,
    rejected: yearScopedStudents.filter(s => s.status === 'rejected').length,
    male: yearScopedStudents.filter(s => s.gender === 'Laki-laki').length,
    female: yearScopedStudents.filter(s => s.gender === 'Perempuan').length,
  };

  const calculateAge = (birthDate: string) => {
    try {
      return differenceInYears(new Date(), parseISO(birthDate));
    } catch (e) {
      return '-';
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-12">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
        <div>
          <h2 className="text-3xl font-bold text-gray-900">Dashboard Panitia</h2>
          <p className="text-gray-500">
            Kelola pendaftaran siswa baru MDTA ABU DZAR • TA aktif{' '}
            <span className="font-semibold text-emerald-700">{academicYear}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleOpenYearModal}
            className="px-4 py-2 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-sm font-semibold hover:bg-emerald-100 transition-all flex items-center gap-2"
          >
            <Calendar className="w-4 h-4" />
            Tahun Ajaran: {academicYear}
          </button>
          <button
            type="button"
            onClick={handleOpenLogoModal}
            className="px-4 py-2 bg-white text-emerald-700 border border-emerald-200 rounded-lg text-sm font-medium hover:bg-emerald-50 transition-all flex items-center gap-2"
          >
            <Upload className="w-4 h-4" />
            Logo Kop Surat
            {madrasahLogo && <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />}
          </button>
          <button
            type="button"
            onClick={handleOpenResetModal}
            className="px-4 py-2 bg-white text-amber-700 border border-amber-200 rounded-lg text-sm font-medium hover:bg-amber-50 transition-all flex items-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            Reset No. Reg
          </button>
          <button
            onClick={downloadData}
            className="px-4 py-2 bg-white text-emerald-600 border border-emerald-200 rounded-lg text-sm font-medium hover:bg-emerald-50 transition-all flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Download Data
          </button>
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            aria-label="Filter Tahun Ajaran"
            className="px-3 py-2 bg-white text-gray-700 border border-gray-200 rounded-lg text-sm font-medium focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
          >
            <option value="all">Semua Tahun</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                TA {yr}
              </option>
            ))}
          </select>
          {['all', 'pending', 'accepted', 'rejected'].map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all capitalize ${
                filter === f ? 'bg-emerald-600 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {f === 'all' ? 'Semua' : f === 'pending' ? 'Menunggu' : f === 'accepted' ? 'Diterima' : 'Ditolak'}
            </button>
          ))}
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        {[
          { label: 'Total Pendaftar', value: stats.total, icon: Users, color: 'text-blue-600', bg: 'bg-blue-50' },
          { label: 'Menunggu', value: stats.pending, icon: Clock, color: 'text-amber-600', bg: 'bg-amber-50' },
          { label: 'Diterima', value: stats.accepted, icon: CheckCircle, color: 'text-emerald-600', bg: 'bg-emerald-50' },
          { label: 'Ditolak', value: stats.rejected, icon: X, color: 'text-red-600', bg: 'bg-red-50' },
        ].map((stat, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow"
          >
            <div className="flex items-center justify-between mb-4">
              <div className={`${stat.bg} ${stat.color} p-3 rounded-xl`}>
                <stat.icon className="w-6 h-6" />
              </div>
              <span className="text-3xl font-bold text-gray-900">{stat.value}</span>
            </div>
            <p className="text-sm font-medium text-gray-500 uppercase tracking-wider">{stat.label}</p>
          </motion.div>
        ))}
      </div>

      {/* Gender Summary */}
      <div className="flex gap-4 mb-10">
        <div className="bg-blue-50 px-4 py-2 rounded-xl border border-blue-100 flex items-center gap-2">
          <span className="text-blue-600 font-bold">{stats.male}</span>
          <span className="text-xs text-blue-700 font-medium uppercase tracking-wider">Laki-laki</span>
        </div>
        <div className="bg-pink-50 px-4 py-2 rounded-xl border border-pink-100 flex items-center gap-2">
          <span className="text-pink-600 font-bold">{stats.female}</span>
          <span className="text-xs text-pink-700 font-medium uppercase tracking-wider">Perempuan</span>
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-xl border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100">
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">No. Reg</th>
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Nama Siswa / NIK</th>
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Gender</th>
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Kelas SD</th>
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Usia</th>
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Orang Tua (Ayah / Ibu)</th>
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Telepon</th>
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Status</th>
                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center">
                    <Clock className="w-8 h-8 text-emerald-600 animate-spin mx-auto mb-2" />
                    <p className="text-gray-500">Memuat data...</p>
                  </td>
                </tr>
              ) : filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-gray-500">
                    Tidak ada data pendaftaran.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => (
                  <tr key={s.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <p className="font-mono font-bold text-emerald-700">{s.registrationNumber}</p>
                      {s.academicYear && (
                        <p className="text-[10px] font-semibold text-gray-400 mt-0.5">TA {s.academicYear}</p>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <p className="font-semibold text-gray-900">{s.fullName}</p>
                      <p className="text-xs font-mono text-gray-400 mt-0.5">{s.nik || '-'}</p>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-2 py-1 rounded text-[10px] font-bold ${
                        s.gender === 'Laki-laki' ? 'bg-blue-50 text-blue-600' : 'bg-pink-50 text-pink-600'
                      }`}>
                        {s.gender}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-gray-600 font-medium whitespace-nowrap">{s.sdClass || '-'}</td>
                    <td className="px-6 py-4 text-gray-600 font-medium whitespace-nowrap">{calculateAge(s.birthDate)} Tahun</td>
                    <td className="px-6 py-4 text-gray-600 text-sm">
                      {s.fatherName || s.motherName ? (
                        <div className="space-y-0.5">
                          <p><span className="text-gray-400 text-xs">A:</span> {s.fatherName || '-'}</p>
                          <p><span className="text-gray-400 text-xs">I:</span> {s.motherName || '-'}</p>
                        </div>
                      ) : (
                        s.parentName
                      )}
                    </td>
                    <td className="px-6 py-4 text-gray-600 whitespace-nowrap">{s.phoneNumber}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        s.status === 'accepted' ? 'bg-emerald-100 text-emerald-700' :
                        s.status === 'rejected' ? 'bg-red-100 text-red-700' :
                        'bg-amber-100 text-amber-700'
                      }`}>
                        {s.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex gap-1">
                        <button
                          onClick={() => handlePrintStudentPdf(s)}
                          disabled={printingId === s.id}
                          className="p-2 text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors disabled:opacity-50"
                          title="Cetak PDF Biodata (1 Lembar)"
                        >
                          {printingId === s.id ? (
                            <Clock className="w-5 h-5 animate-spin" />
                          ) : (
                            <Printer className="w-5 h-5" />
                          )}
                        </button>
                        <button
                          onClick={() => handleOpenPhotoPreview(s)}
                          disabled={!s.hasPhoto}
                          className={`p-2 rounded-lg transition-colors ${
                            s.hasPhoto
                              ? 'text-red-600 hover:bg-red-50'
                              : 'text-gray-300 cursor-not-allowed'
                          }`}
                          title={s.hasPhoto ? 'Lihat Pas Foto' : 'Belum Ada Foto'}
                        >
                          <ImageIcon className="w-5 h-5" />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(s)}
                          className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          title="Edit Data Siswa"
                        >
                          <Pencil className="w-5 h-5" />
                        </button>
                        <button
                          onClick={() => updateStatus(s.id, 'accepted')}
                          className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                          title="Terima"
                        >
                          <CheckCircle className="w-5 h-5" />
                        </button>
                        <button
                          onClick={() => updateStatus(s.id, 'rejected')}
                          className="p-2 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                          title="Tolak"
                        >
                          <X className="w-5 h-5" />
                        </button>
                        <button
                          onClick={() => setDeletingId(s.id)}
                          className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          title="Hapus"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Photo Preview Modal */}
      <AnimatePresence>
        {previewStudent && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-gray-100"
            >
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">{previewStudent.fullName}</h3>
                  <p className="text-xs font-mono text-emerald-600 font-bold">{previewStudent.registrationNumber}</p>
                </div>
                <button
                  onClick={() => setPreviewStudent(null)}
                  className="p-1.5 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="w-full aspect-[3/4] rounded-2xl overflow-hidden bg-gray-100 border border-gray-200 flex items-center justify-center">
                {isLoadingPreviewPhoto ? (
                  <Clock className="w-8 h-8 text-emerald-600 animate-spin" />
                ) : previewPhotoUrl ? (
                  <img
                    src={previewPhotoUrl}
                    alt={`Pas foto ${previewStudent.fullName}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <p className="text-sm text-gray-400">Foto tidak ditemukan.</p>
                )}
              </div>
              {previewStudent.nik && (
                <p className="text-xs text-center font-mono text-gray-500 mt-3">NIK: {previewStudent.nik}</p>
              )}
              <button
                type="button"
                onClick={() => handlePrintStudentPdf(previewStudent, previewPhotoUrl)}
                disabled={isLoadingPreviewPhoto || printingId === previewStudent.id}
                className="mt-4 w-full px-4 py-2.5 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-sm disabled:opacity-50 text-sm flex items-center justify-center gap-2"
              >
                {printingId === previewStudent.id ? (
                  <Clock className="w-4 h-4 animate-spin" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                Cetak PDF (1 Lembar)
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Student Modal */}
      <AnimatePresence>
        {editingStudent && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 md:p-8 max-w-2xl w-full shadow-2xl border border-gray-100 my-8"
            >
              <div className="flex justify-between items-center mb-6 pb-4 border-b border-gray-100">
                <div>
                  <h3 className="text-xl font-bold text-gray-900">Edit Data Siswa</h3>
                  <p className="text-xs font-mono text-emerald-600 font-bold mt-1">
                    No. Reg: {editingStudent.registrationNumber}
                  </p>
                </div>
                <button
                  onClick={() => setEditingStudent(null)}
                  className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition-all"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-4">
                {editError && (
                  <div className="p-3 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2 text-xs text-red-700 font-medium">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    {editError}
                  </div>
                )}

                {/* Edit Photo Section */}
                <div className="flex items-center gap-4 p-3 rounded-2xl bg-gray-50 border border-gray-200">
                  <div className="w-16 h-[85px] rounded-xl overflow-hidden flex-shrink-0 border border-red-200 bg-red-600/90 flex items-center justify-center text-white">
                    {isLoadingEditPhoto ? (
                      <Clock className="w-5 h-5 animate-spin" />
                    ) : editPhotoDataUrl ? (
                      <img src={editPhotoDataUrl} alt="Preview" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-5 h-5 opacity-90" />
                    )}
                  </div>
                  <div className="flex-1 space-y-2">
                    <p className="text-xs font-semibold text-gray-700">Pas Foto 3×4 (Background Merah)</p>
                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer transition-all">
                        {isProcessingEditPhoto ? <Clock className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        {editPhotoDataUrl ? 'Ganti Foto' : 'Upload Foto'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={handleEditPhotoChange}
                          disabled={isProcessingEditPhoto}
                        />
                      </label>
                      {editPhotoDataUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditPhotoDataUrl(null);
                            setEditPhotoDirty('removed');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-gray-200 text-red-600 hover:bg-red-50 transition-all"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus Foto
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Nama Lengkap</label>
                    <input
                      type="text"
                      required
                      value={editForm.fullName}
                      onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">NIK (16 digit)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={16}
                      value={editForm.nik}
                      onChange={(e) => setEditForm({ ...editForm, nik: e.target.value.replace(/\D/g, '').slice(0, 16) })}
                      placeholder="16 digit angka"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Jenis Kelamin</label>
                    <select
                      value={editForm.gender}
                      onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none bg-white"
                    >
                      <option value="Laki-laki">Laki-laki</option>
                      <option value="Perempuan">Perempuan</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Kelas di SD</label>
                    <select
                      value={editForm.sdClass}
                      onChange={(e) => setEditForm({ ...editForm, sdClass: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none bg-white"
                    >
                      <option value="">Pilih Kelas</option>
                      <option value="Belum Sekolah">Belum Sekolah</option>
                      <option value="Kelas 1">Kelas 1</option>
                      <option value="Kelas 2">Kelas 2</option>
                      <option value="Kelas 3">Kelas 3</option>
                      <option value="Kelas 4">Kelas 4</option>
                      <option value="Kelas 5">Kelas 5</option>
                      <option value="Kelas 6">Kelas 6</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Tempat Lahir</label>
                    <input
                      type="text"
                      required
                      value={editForm.birthPlace}
                      onChange={(e) => setEditForm({ ...editForm, birthPlace: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Tanggal Lahir</label>
                    <input
                      type="date"
                      required
                      value={editForm.birthDate}
                      onChange={(e) => setEditForm({ ...editForm, birthDate: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Nama Ayah</label>
                    <input
                      type="text"
                      value={editForm.fatherName}
                      onChange={(e) => setEditForm({ ...editForm, fatherName: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Nama Ibu</label>
                    <input
                      type="text"
                      value={editForm.motherName}
                      onChange={(e) => setEditForm({ ...editForm, motherName: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Nama Orang Tua / Wali</label>
                    <input
                      type="text"
                      value={editForm.parentName}
                      onChange={(e) => setEditForm({ ...editForm, parentName: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Nomor Telepon (WhatsApp)</label>
                    <input
                      type="text"
                      required
                      value={editForm.phoneNumber}
                      onChange={(e) => setEditForm({ ...editForm, phoneNumber: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Tahun Ajaran</label>
                    <input
                      type="text"
                      value={editForm.academicYear}
                      onChange={(e) => setEditForm({ ...editForm, academicYear: e.target.value })}
                      placeholder="Contoh: 2026/2027"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Status Pendaftaran</label>
                    <select
                      value={editForm.status}
                      onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none bg-white"
                    >
                      <option value="pending">Menunggu Proses</option>
                      <option value="accepted">Diterima</option>
                      <option value="rejected">Ditolak</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Alamat Lengkap</label>
                  <textarea
                    rows={2}
                    required
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none resize-none"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() =>
                      handlePrintStudentPdf(
                        {
                          ...editingStudent,
                          ...editForm,
                          parentName:
                            editForm.parentName.trim() ||
                            editForm.fatherName.trim() ||
                            editingStudent.parentName,
                        },
                        editPhotoDataUrl
                      )
                    }
                    disabled={isLoadingEditPhoto || isProcessingEditPhoto || printingId === editingStudent.id}
                    className="px-4 py-3 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl font-bold hover:bg-emerald-100 transition-all text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4" />
                    Cetak PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingStudent(null)}
                    className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200 transition-all text-sm"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingEdit || isProcessingEditPhoto}
                    className="flex-1 px-4 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 disabled:opacity-50 text-sm flex items-center justify-center gap-2"
                  >
                    {isSavingEdit ? <Clock className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                    Simpan Perubahan
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Madrasah Logo Upload Modal */}
      <AnimatePresence>
        {isLogoModalOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 md:p-8 max-w-lg w-full shadow-2xl border border-gray-100"
            >
              <div className="flex justify-between items-center mb-5 pb-4 border-b border-gray-100">
                <div>
                  <h3 className="text-xl font-bold text-gray-900">Logo Kop Surat Madrasah</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Digunakan pada cetakan PDF panitia & Surat Keterangan Diterima orang tua.
                  </p>
                </div>
                <button
                  onClick={() => setIsLogoModalOpen(false)}
                  className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition-all"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Live Letterhead Preview */}
              <div className="mb-5 p-4 rounded-2xl border border-emerald-200 bg-gray-50">
                <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider mb-2">
                  Pratinjau Kop Surat
                </p>
                <div className="bg-white p-3 rounded-xl border border-gray-200 flex items-center gap-3">
                  <div className="w-16 h-16 rounded-xl flex-shrink-0 border border-gray-200 bg-white flex items-center justify-center overflow-hidden p-1">
                    {logoDraft?.dataUrl || madrasahLogo ? (
                      <img
                        src={logoDraft?.dataUrl || madrasahLogo || ''}
                        alt="Preview logo madrasah"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="w-full h-full rounded-lg bg-emerald-600 text-white flex flex-col items-center justify-center text-center leading-tight">
                        <span className="text-[10px] font-bold">MDTA</span>
                        <span className="text-[7px] font-semibold">ABU DZAR</span>
                      </div>
                    )}
                  </div>
                  <div className="flex-1 text-center leading-snug pr-2">
                    <p className="text-[10px] font-bold text-emerald-800">YAYASAN ABU DZAR AL-GHIFFARY</p>
                    <p className="text-[9px] font-bold text-gray-800">MADRASAH DINIYAH TAKMILIYAH AWALIYAH</p>
                    <p className="text-base font-black text-emerald-600 tracking-wide">ABU DZAR</p>
                    <p className="text-[8px] text-gray-500">Jl. Raya Serang Km. 3 Komp. Cigadung Mandiri RT 01/10</p>
                  </div>
                </div>
                <div className="mt-2 h-[3px] bg-emerald-600 rounded-full" />
                <div className="mt-0.5 h-[1px] bg-amber-500 rounded-full" />
              </div>

              {logoError && (
                <div className="mb-4 p-3 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2 text-xs text-red-700 font-medium">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  {logoError}
                </div>
              )}

              {logoSuccess && (
                <div className="mb-4 p-3 bg-emerald-50 border border-emerald-100 rounded-xl flex items-center gap-2 text-xs text-emerald-800 font-medium">
                  <CheckCircle className="w-4 h-4 flex-shrink-0" />
                  {logoSuccess}
                </div>
              )}

              <div className="flex flex-wrap gap-2 mb-6">
                <label className={`flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition-all ${
                  isProcessingLogo
                    ? 'bg-gray-200 text-gray-500 pointer-events-none'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                }`}>
                  {isProcessingLogo ? (
                    <Clock className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  {isProcessingLogo ? 'Memproses...' : logoDraft || madrasahLogo ? 'Pilih Logo Lain' : 'Upload Logo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleLogoFileChange}
                    disabled={isProcessingLogo || isSavingLogo}
                  />
                </label>

                {madrasahLogo && (
                  <button
                    type="button"
                    onClick={handleDeleteLogo}
                    disabled={isSavingLogo || isProcessingLogo}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-white border border-red-200 text-red-600 hover:bg-red-50 transition-all disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                    Hapus Logo
                  </button>
                )}
              </div>

              <p className="text-[11px] text-gray-400 mb-5 leading-relaxed">
                Disarankan menggunakan file <strong>PNG transparan</strong> persegi agar tampilan logo tajam di kop surat. Maks. 5 MB (otomatis dioptimalkan).
              </p>

              <div className="flex gap-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsLogoModalOpen(false)}
                  className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200 transition-all text-sm"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={handleSaveLogo}
                  disabled={!logoDraft || isSavingLogo || isProcessingLogo}
                  className="flex-1 px-4 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 disabled:opacity-50 text-sm flex items-center justify-center gap-2"
                >
                  {isSavingLogo ? <Clock className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                  Simpan Logo
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Academic Year Settings Modal */}
      <AnimatePresence>
        {isYearModalOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl border border-gray-100"
            >
              <div className="flex justify-between items-center mb-5 pb-4 border-b border-gray-100">
                <div>
                  <h3 className="text-xl font-bold text-gray-900">Tahun Penerimaan Aktif</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Digunakan pada beranda, formulir pendaftaran, dan data siswa baru.
                  </p>
                </div>
                <button
                  onClick={() => setIsYearModalOpen(false)}
                  className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition-all"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveAcademicYear} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-2">Pilih Cepat</label>
                  <div className="grid grid-cols-3 gap-2">
                    {['2025/2026', '2026/2027', '2027/2028', '2028/2029', '2029/2030', '2030/2031'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setYearInput(preset);
                          setYearError(null);
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all font-mono ${
                          yearInput.trim() === preset
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-emerald-50 hover:border-emerald-200'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Atau Ketik Tahun Ajaran
                  </label>
                  <input
                    type="text"
                    required
                    value={yearInput}
                    onChange={(e) => {
                      setYearInput(e.target.value);
                      setYearError(null);
                    }}
                    placeholder="Contoh: 2027/2028"
                    className="w-full px-4 py-3 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none font-mono"
                  />
                </div>

                {yearError && (
                  <div className="p-3 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2 text-xs text-red-700 font-medium">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    {yearError}
                  </div>
                )}

                {yearSuccess && (
                  <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-xl flex items-center gap-2 text-xs text-emerald-800 font-medium">
                    <CheckCircle className="w-4 h-4 flex-shrink-0" />
                    {yearSuccess}
                  </div>
                )}

                <div className="flex gap-3 pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setIsYearModalOpen(false)}
                    className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200 transition-all text-sm"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingYear}
                    className="flex-1 px-4 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 disabled:opacity-50 text-sm flex items-center justify-center gap-2"
                  >
                    {isSavingYear ? <Clock className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                    Simpan Tahun
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Reset Registration Number Modal */}
      <AnimatePresence>
        {isResetModalOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 md:p-8 max-w-lg w-full shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex justify-between items-center mb-5 pb-4 border-b border-gray-100">
                <div>
                  <h3 className="text-xl font-bold text-gray-900">Reset Nomor Registrasi</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Kembalikan nomor urut pendaftaran ke <span className="font-mono font-semibold">001</span> untuk tanggal yang dipilih.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsResetModalOpen(false)}
                  className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition-all"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleResetCounter} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">Tanggal Counter</label>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      required
                      value={resetDateKey}
                      onChange={(e) => {
                        setResetDateKey(e.target.value);
                        setResetError(null);
                        setResetSuccess(null);
                        setAlsoDeleteStudents(false);
                      }}
                      className="flex-1 px-4 py-2.5 text-sm rounded-xl border border-gray-200 focus:ring-2 focus:ring-amber-500 focus:border-transparent outline-none font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setResetDateKey(getJakartaDateKey());
                        setResetError(null);
                        setResetSuccess(null);
                        setAlsoDeleteStudents(false);
                      }}
                      className="px-3.5 py-2.5 bg-gray-100 text-gray-700 rounded-xl text-xs font-semibold hover:bg-gray-200 transition-all whitespace-nowrap"
                    >
                      Hari Ini
                    </button>
                  </div>
                </div>

                {activeCounters.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-gray-500 mb-1.5">Riwayat Tanggal Aktif:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {activeCounters.slice(0, 8).map((c) => (
                        <button
                          key={c.dateKey}
                          type="button"
                          onClick={() => {
                            setResetDateKey(c.dateKey);
                            setResetError(null);
                            setResetSuccess(null);
                            setAlsoDeleteStudents(false);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-all ${
                            resetDateKey === c.dateKey
                              ? 'bg-amber-600 text-white border-amber-600 font-bold'
                              : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-amber-50 hover:border-amber-200'
                          }`}
                        >
                          {c.dateKey} (#{c.lastNumber})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-2 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-gray-500 text-xs">Status Counter</span>
                    <span className="font-mono font-bold text-gray-900">
                      {isLoadingCounters
                        ? 'Memuat...'
                        : selectedCounter
                          ? `Terakhir #${selectedCounter.lastNumber}`
                          : 'Belum ada / 0'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-gray-500 text-xs">No. Berikutnya Saat Ini</span>
                    <span className="font-mono font-semibold text-gray-700">
                      {resetDateKey}-{String((selectedCounter?.lastNumber || 0) + 1).padStart(3, '0')}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-gray-200">
                    <span className="text-gray-600 text-xs font-semibold">No. Setelah Direset</span>
                    <span className="font-mono font-bold text-emerald-700">{resetDateKey}-001</span>
                  </div>
                </div>

                {conflictingStudents.length > 0 && (
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3">
                    <div className="flex items-start gap-2 text-xs text-amber-800 leading-relaxed">
                      <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-600" />
                      <p>
                        Masih terdapat <strong>{conflictingStudents.length} data siswa</strong> dengan prefix tanggal{' '}
                        <span className="font-mono font-semibold">{resetDateKey}-</span>.
                        {hasFirstIdConflict
                          ? ' Karena nomor 001 masih terpakai, pendaftar baru akan ditolak jika data tersebut tidak dihapus.'
                          : ' Nomor berikutnya yang berbenturan dengan data lama akan ditolak oleh sistem.'}
                      </p>
                    </div>
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={alsoDeleteStudents}
                        onChange={(e) => setAlsoDeleteStudents(e.target.checked)}
                        className="mt-0.5 rounded border-amber-300 text-red-600 focus:ring-red-500"
                      />
                      <span className="text-xs font-semibold text-red-700">
                        Hapus juga {conflictingStudents.length} data siswa tanggal {resetDateKey} (beserta fotonya, permanen).
                      </span>
                    </label>
                  </div>
                )}

                {resetError && (
                  <div className="p-3 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2 text-xs text-red-700 font-medium">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    {resetError}
                  </div>
                )}

                {resetSuccess && (
                  <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-xl flex items-center gap-2 text-xs text-emerald-800 font-medium">
                    <CheckCircle className="w-4 h-4 flex-shrink-0" />
                    {resetSuccess}
                  </div>
                )}

                <div className="flex gap-3 pt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setIsResetModalOpen(false)}
                    className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200 transition-all text-sm"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isResettingCounter ||
                      isLoadingCounters ||
                      (hasFirstIdConflict && !alsoDeleteStudents) ||
                      (!selectedCounter && !alsoDeleteStudents)
                    }
                    className={`flex-1 px-4 py-3 text-white rounded-xl font-bold transition-all shadow-lg disabled:opacity-50 text-sm flex items-center justify-center gap-2 ${
                      alsoDeleteStudents
                        ? 'bg-red-600 hover:bg-red-700 shadow-red-100'
                        : 'bg-amber-600 hover:bg-amber-700 shadow-amber-100'
                    }`}
                  >
                    {isResettingCounter ? <Clock className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                    {alsoDeleteStudents ? 'Reset & Hapus Data' : 'Reset ke 001'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deletingId && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-8 max-w-sm w-full shadow-2xl border border-gray-100"
            >
              <div className="bg-red-100 w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-6">
                <Trash2 className="w-8 h-8 text-red-600" />
              </div>
              <h3 className="text-xl font-bold text-gray-900 text-center mb-2">Hapus Data?</h3>
              <p className="text-gray-600 text-center mb-8">
                Tindakan ini tidak dapat dibatalkan. Seluruh data pendaftaran siswa ini akan dihapus permanen.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setDeletingId(null)}
                  className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200 transition-all"
                >
                  Batal
                </button>
                <button
                  onClick={() => deleteStudent(deletingId)}
                  className="flex-1 px-4 py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 transition-all shadow-lg shadow-red-100"
                >
                  Ya, Hapus
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
