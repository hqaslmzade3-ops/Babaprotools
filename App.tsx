import { Navbar } from './ui/Navbar';
import { Footer } from './ui/Footer';
import { BackgroundFx, Spinner } from './ui/Common';
import { lazy, Suspense } from 'react';
import { HomePage } from './pages/HomePage';
import { ToolsHome } from './pages/ToolsHome';
import { AllConvertersPage } from './pages/AllConvertersPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { ConverterPage } from './pages/ConverterPage';
import { AboutPage, ContactPage, FaqPage, HelpPage, PrivacyPage, TermsPage } from './pages/StaticPages';
import { HistoryPage } from './pages/HistoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { SignInPage } from './pages/SignInPage';
import { SignInGate } from './pages/SignInGate';
import { RouterProvider, useRouter, Link } from './router/Router';

const TransferHome = lazy(() => import('./transfer/TransferHome'));
const TransferJoin = lazy(() => import('./transfer/TransferJoin'));
const TransferRoom = lazy(() => import('./transfer/TransferRoom'));

/** Pages that never require an account (File Transfer must work without signing up). */
function isPublicPath(path: string): boolean {
  return path === '/' || path.startsWith('/transfer') || /^\/(about|help|faq|contact|privacy|terms|signin)/.test(path);
}

function Routes() {
  const { path } = useRouter();

  const room = path.match(/^\/transfer\/room\/([A-Za-z0-9]+)/);
  const join = path.match(/^\/transfer\/join\/([A-Za-z0-9]+)/);
  if (room || join || path.startsWith('/transfer')) {
    return (
      <Suspense fallback={<div className="flex flex-1 items-center justify-center py-24"><Spinner className="h-8 w-8" /></div>}>
        {room ? <TransferRoom roomId={room[1]} /> : join ? <TransferJoin roomId={join[1]} /> : <TransferHome />}
      </Suspense>
    );
  }
  const converterMatch = path.match(/^\/convert\/([a-z0-9]+)-to-([a-z0-9]+)$/i);
  if (converterMatch) {
    return <ConverterPage from={converterMatch[1].toLowerCase()} to={converterMatch[2].toLowerCase()} />;
  }
  if (path.startsWith('/categories')) return <CategoriesPage />;
  if (path.startsWith('/converters')) return <AllConvertersPage />;
  if (path.startsWith('/about')) return <AboutPage />;
  if (path.startsWith('/help')) return <HelpPage />;
  if (path.startsWith('/faq')) return <FaqPage />;
  if (path.startsWith('/contact')) return <ContactPage />;
  if (path.startsWith('/privacy')) return <PrivacyPage />;
  if (path.startsWith('/terms')) return <TermsPage />;
  if (path.startsWith('/profile')) {
    return <ProfilePage />;
  }
  if (path.startsWith('/history')) return <HistoryPage />;
  if (path.startsWith('/signin')) return <SignInPage />;
  if (path === '/') return <ToolsHome />;
  if (path === '/converter') return <HomePage />;

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center px-4 py-24 text-center">
      <p className="text-6xl font-extrabold text-neon/30">404</p>
      <p className="mt-4 text-lg font-bold text-ink">{path}</p>
      <Link to="/" className="btn-primary mt-8">Home</Link>
    </main>
  );
}

function Shell() {
  const { path } = useRouter();
  return (
    <SignInGate bypass={isPublicPath(path)}>
      <div className="flex min-h-screen flex-col">
        <BackgroundFx />
        <Navbar />
        <div className="flex flex-1 flex-col">
          <Routes />
        </div>
        <Footer />
      </div>
    </SignInGate>
  );
}

export default function App() {
  return (
    <RouterProvider>
      <Shell />
    </RouterProvider>
  );
}
