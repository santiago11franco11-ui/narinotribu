import { useEffect, useState } from 'react';
import { BadgeCheck, Menu, Shield, ShoppingBag, User, X } from 'lucide-react';
import { BrandWordmark } from './BrandWordmark';
import { useResolvedMediaUrl } from '../utils/cloudStore';
import type { MemberUser, RoutePath, SiteConfig } from '../types/tribu';

interface NavbarProps {
  currentPath: RoutePath;
  onNavigate: (path: RoutePath) => void;
  cartCount: number;
  onOpenCart: () => void;
  user: MemberUser | null;
  siteConfig: SiteConfig;
}

const NAV_ITEMS: { label: string; path: RoutePath }[] = [
  { label: 'Expediciones', path: '/expediciones' },
  { label: 'Tienda', path: '/tienda' },
  { label: 'Líder de Expedición', path: '/guias' },
  { label: 'Nuestra Tribu', path: '/comunidad' },
  { label: 'Nuestro Territorio', path: '/territorio' },
];

export function Navbar({
  currentPath,
  onNavigate,
  cartCount,
  onOpenCart,
  user,
  siteConfig,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const resolvedLogoUrl = useResolvedMediaUrl(siteConfig.logoUrl);

  useEffect(() => {
    setLogoFailed(false);
  }, [resolvedLogoUrl]);

  const handleNav = (path: RoutePath) => {
    setMobileOpen(false);
    onNavigate(path);
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-[#F3EFE6]/10 bg-[#0B0E0D]/88 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 xl:gap-6">
        {/* Zone 1: Brand wordmark / custom uploaded logo + Verified & Online status */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            handleNav('/');
          }}
          className="group inline-flex items-center gap-2.5 text-[#F3EFE6] hover:text-[#EAB344] transition-colors min-w-0 max-w-[calc(100%-6.5rem)] sm:max-w-none shrink"
        >
          {resolvedLogoUrl && !logoFailed ? (
            <img
              src={resolvedLogoUrl}
              alt={siteConfig.brandName}
              data-testid="custom-brand-logo"
              decoding="async"
              fetchPriority="high"
              onError={() => setLogoFailed(true)}
              className="w-9 h-9 rounded-lg object-contain bg-[#181F1C] border border-[#D99B26]/40 p-0.5 shrink-0"
            />
          ) : (
            <svg
              width="32"
              height="32"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="32" height="32" rx="8" fill="#181F1C" stroke="#D99B26" strokeOpacity="0.45" />
              <path d="M6 22L14 10L19 18L22 14L26 22H6Z" fill="#D99B26" />
              <circle cx="22.5" cy="9.5" r="2.2" fill="#3E9E6E" />
            </svg>
          )}
          <span className="flex flex-col leading-none gap-0.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <BrandWordmark
                data-testid="navbar-brand-wordmark"
                decorative
                priority
                className="h-[25px] sm:h-[29px]"
              />
              <span className="sr-only">{siteConfig.brandName}</span>
              <BadgeCheck
                className="w-4 h-4 text-[#38BDF8] shrink-0"
                aria-hidden="true"
              />
            </span>
            <span className="inline-flex items-center gap-1.5 sm:gap-2 text-[10px] font-medium tracking-wide whitespace-nowrap">
              <span
                data-testid="brand-verified-badge"
                className="inline-flex items-center gap-1 text-[#7DD3FC]"
              >
                Página verificada
              </span>
              <span className="text-[#F3EFE6]/25" aria-hidden="true">
                ·
              </span>
              <span
                data-testid="brand-online-indicator"
                className="inline-flex items-center gap-1.5 text-[#4ADE80] font-semibold"
              >
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#4ADE80] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E] shadow-[0_0_8px_rgba(34,197,94,0.9)]" />
                </span>
                En línea
              </span>
            </span>
          </span>
        </a>

        {/* Zone 2: 5 clearly separated single-line navigation links */}
        <nav
          aria-label="Navegación principal"
          className="hidden lg:flex items-center rounded-lg border border-[#F3EFE6]/12 bg-[#121715]/80 px-1 py-1"
        >
          {NAV_ITEMS.map((item, index) => {
            const active = currentPath === item.path;
            return (
              <div key={item.path} className="inline-flex items-center">
                {index > 0 && (
                  <span
                    aria-hidden="true"
                    className="h-4 w-px bg-[#F3EFE6]/25 shrink-0"
                  />
                )}
                <a
                  href={item.path}
                  onClick={(e) => {
                    e.preventDefault();
                    handleNav(item.path);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`px-3 xl:px-3.5 py-1.5 rounded-md text-[13px] xl:text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'bg-[#181F1C] text-[#EAB344] border-[#D99B26]'
                      : 'text-[#B5BFB9] border-transparent hover:text-[#F3EFE6] hover:bg-[#181F1C]/60'
                  }`}
                >
                  {item.label}
                </a>
              </div>
            );
          })}
        </nav>

        {/* Zone 3: Primary action + accessible bag trigger */}
        <div className="flex items-center gap-2.5 shrink-0">
          {user?.role === 'admin' && (
            <button
              type="button"
              onClick={() => handleNav('/admin')}
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                currentPath === '/admin'
                  ? 'border-[#3E9E6E] bg-[#3E9E6E]/20 text-[#3E9E6E]'
                  : 'border-[#F3EFE6]/15 bg-[#121715] text-[#F3EFE6] hover:border-[#3E9E6E]'
              }`}
            >
              <Shield className="w-3.5 h-3.5 text-[#3E9E6E]" aria-hidden="true" />
              Admin
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCart}
            aria-label={`Abrir bolsa de compras, ${cartCount} artículos`}
            className="relative inline-flex items-center justify-center w-11 h-11 sm:w-10 sm:h-10 rounded-lg border border-[#F3EFE6]/12 bg-[#121715] text-[#F3EFE6] hover:border-[#D99B26]/60 hover:text-[#EAB344] transition-colors"
          >
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            {cartCount > 0 && (
              <span
                data-testid="cart-badge"
                className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-[#D99B26] text-[#0B0E0D] font-mono text-[11px] font-semibold flex items-center justify-center tabular-nums"
              >
                {cartCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleNav('/acceso')}
            className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] transition-colors whitespace-nowrap shrink-0"
          >
            {user ? (
              <>
                <User className="w-4 h-4" aria-hidden="true" />
                <span className="max-w-[110px] truncate">{user.fullName.split(' ')[0]}</span>
              </>
            ) : (
              'Unirse'
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Cerrar menú' : 'Abrir menú de navegación'}
            className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-[#F3EFE6]/12 bg-[#121715] text-[#F3EFE6]"
          >
            {mobileOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-[#F3EFE6]/10 bg-[#0B0E0D] px-4 py-4 space-y-3">
          <div className="rounded-xl border border-[#F3EFE6]/12 bg-[#121715]/70 divide-y divide-[#F3EFE6]/12 overflow-hidden">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                handleNav('/');
              }}
              className={`block px-4 py-3 text-sm font-medium ${
                currentPath === '/' ? 'bg-[#181F1C] text-[#EAB344]' : 'text-[#F3EFE6]'
              }`}
            >
              Inicio
            </a>
            {NAV_ITEMS.map((item) => (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(item.path);
                }}
                className={`block px-4 py-3 text-sm font-medium ${
                  currentPath === item.path ? 'bg-[#181F1C] text-[#EAB344]' : 'text-[#F3EFE6]'
                }`}
              >
                {item.label}
              </a>
            ))}
            {user?.role === 'admin' && (
              <a
                href="/admin"
                onClick={(e) => {
                  e.preventDefault();
                  handleNav('/admin');
                }}
                className={`block px-4 py-3 text-sm font-medium ${
                  currentPath === '/admin' ? 'bg-[#181F1C] text-[#3E9E6E]' : 'text-[#9AA59F]'
                }`}
              >
                Panel Administrador
              </a>
            )}
          </div>
          <div>
            <button
              type="button"
              onClick={() => handleNav('/acceso')}
              className="w-full py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold text-center"
            >
              {user ? `Mi Tribu · ${user.fullName.split(' ')[0]}` : 'Ingresar o Unirse'}
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
