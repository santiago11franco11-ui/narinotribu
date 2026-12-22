import { useState } from 'react';
import { Check, Lock, Search, ShoppingBag } from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import { WhatsAppText } from '../components/WhatsAppText';
import { useMobileCardMotion } from '../hooks/useMobileCardMotion';
import { filterProducts, formatCOP, resolveStoreHeaderContent } from '../utils/tribuLogic';
import type { AboutContent, MemberUser, Product, ProductCategory, RoutePath } from '../types/tribu';

interface TiendaPageProps {
  products: Product[];
  about?: AboutContent;
  user?: MemberUser | null;
  onNavigate?: (path: RoutePath) => void;
  onAddToCart: (product: Product, variant: string) => void;
}

const CATEGORIES: ProductCategory[] = [
  'Todos',
  'Indumentaria',
  'Artesanía',
  'Café y Territorio',
  'Equipamiento',
];

export function TiendaPage({
  products,
  about,
  user = null,
  onNavigate,
  onAddToCart,
}: TiendaPageProps) {
  const [category, setCategory] = useState<ProductCategory>('Todos');
  const [query, setQuery] = useState('');
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  const storeHeader = resolveStoreHeaderContent(about);
  const filtered = filterProducts(products, { category, query });
  useMobileCardMotion(`${filtered.length}-${category}-${query}`);

  const handleAdd = (product: Product) => {
    const variant = selectedVariants[product.id] || product.variants[0];
    onAddToCart(product, variant);
    setJustAddedId(product.id);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === product.id ? null : curr));
    }, 1400);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="space-y-3">
        <p data-testid="store-main-eyebrow" className="text-xs font-mono text-[#EAB344]">
          {storeHeader.eyebrow} · {products.length}{' '}
          {products.length === 1 ? 'pieza disponible' : 'piezas disponibles'}
        </p>
        <h1
          data-testid="store-main-title"
          className="font-display text-3xl sm:text-5xl font-bold text-[#F3EFE6]"
        >
          {storeHeader.title}
        </h1>
        <p
          data-testid="store-main-description"
          className="text-sm sm:text-base text-[#9AA59F] max-w-2xl whitespace-pre-line leading-relaxed"
        >
          {storeHeader.description}
        </p>
      </div>

      {/* Category & Search controls */}
      <div className="flex flex-col lg:flex-row gap-4 justify-between items-start lg:items-center pb-6 border-b border-[#F3EFE6]/10">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Categorías de tienda">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                aria-pressed={active}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#D99B26] text-[#0B0E0D] font-semibold'
                    : 'bg-[#121715] border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search
            className="w-4 h-4 text-[#9AA59F] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar ruana, café, fique..."
            aria-label="Buscar productos en tienda"
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] pl-10 pr-4 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/70"
          />
        </div>
      </div>

      {/* Product Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-12 text-center space-y-3">
          <p className="text-base font-semibold text-[#F3EFE6]">Sin resultados en esta categoría</p>
          <button
            type="button"
            onClick={() => {
              setCategory('Todos');
              setQuery('');
            }}
            className="px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold"
          >
            Ver todo el catálogo
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((product) => {
            const currentVariant = selectedVariants[product.id] || product.variants[0];
            const added = justAddedId === product.id;

            return (
              <article
                key={product.id}
                data-testid="product-card"
                className="tilt-card tribu-reveal group rounded-xl border border-[#F3EFE6]/10 bg-[#121715] overflow-hidden flex flex-col hover:border-[#D99B26]/40 transition-colors"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#181F1C]">
                  <SafeImage
                    src={product.imageUrl}
                    alt={product.name}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#9AA59F]">
                      <span>
                        {product.category} · {product.origin}
                      </span>
                      {product.tag && <span className="text-[#EAB344] font-medium">{product.tag}</span>}
                    </div>
                    <h2 className="font-display text-lg font-bold text-[#F3EFE6] leading-snug">
                      {product.name}
                    </h2>
                    <WhatsAppText
                      text={product.description}
                      className="text-xs text-[#9AA59F] leading-relaxed"
                    />
                    <p className="text-xs text-[#9AA59F]">Elaborado por: {product.artisan}</p>
                  </div>

                  <div className="space-y-3 pt-3 border-t border-[#F3EFE6]/10">
                    <div>
                      <label
                        htmlFor={`var-${product.id}`}
                        className="block text-[11px] text-[#9AA59F] mb-1"
                      >
                        Opción
                      </label>
                      <select
                        id={`var-${product.id}`}
                        value={currentVariant}
                        onChange={(e) =>
                          setSelectedVariants((prev) => ({ ...prev, [product.id]: e.target.value }))
                        }
                        className="w-full rounded-lg border border-[#F3EFE6]/12 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6]"
                      >
                        {product.variants.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        {user ? (
                          <p
                            data-testid={`product-price-${product.id}`}
                            className="font-mono text-base font-semibold text-[#F3EFE6] tabular-nums"
                          >
                            {formatCOP(product.priceCOP)}
                          </p>
                        ) : (
                          <p
                            data-testid={`product-price-locked-${product.id}`}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EAB344]"
                          >
                            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Inicia sesión para ver precio</span>
                          </p>
                        )}
                        <p className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
                          {product.stock > 0 ? `${product.stock} disponibles` : 'Sin existencias'}
                        </p>
                      </div>

                      {user ? (
                        <button
                          type="button"
                          disabled={product.stock <= 0}
                          onClick={() => handleAdd(product)}
                          className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                            added
                              ? 'bg-[#3E9E6E] text-[#0B0E0D]'
                              : 'bg-[#D99B26] text-[#0B0E0D] hover:bg-[#EAB344]'
                          }`}
                        >
                          {added ? (
                            <>
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              Agregado
                            </>
                          ) : (
                            <>
                              <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                              Agregar
                            </>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`product-login-cta-${product.id}`}
                          onClick={() => onNavigate?.('/acceso')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#D99B26]/55 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors whitespace-nowrap shrink-0"
                        >
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          Inicia sesión
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
