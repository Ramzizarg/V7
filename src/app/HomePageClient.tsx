"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import BackToTopButton from "@/components/BackToTopButton";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { ComingSoonPlaceholder } from "@/components/ComingSoonPlaceholder";
import { ComingSoonProductModal } from "@/components/ComingSoonProductModal";
import { isProductOutOfStock } from "@/lib/productSizesDisplay";
import { isProductListedForSale } from "@/lib/productListing";
import { productPathSlug } from "@/lib/productUrl";
import { shouldBypassImageOptimization } from "@/lib/imageOptimize";
import {
  FeaturedProductsSkeleton,
} from "@/components/home/HomeReloadSkeletons";
import {
  defaultHomeContent,
  getCachedHomeContentSync,
  getHomeContent,
  setHomeHeaderColorOnDocument,
} from "@/lib/homeContent";
import type { HomeContent } from "@/lib/homeContent";
import { getCachedStorefrontSync, setCachedStorefront } from "@/lib/storefrontCache";
import type { Product, StorefrontCategory } from "@/lib/types";
import { useTranslations } from "@/i18n/SiteLocaleProvider";
import { FlashSaleBadge } from "@/components/ChampionsJerseyOffer";
import { isChampionsJerseyFlashSaleActive, isChampionsJerseyProduct } from "@/lib/specialOffers";

type Props = {
  /** From server — correct hero/copy on first paint (no reload flash). */
  initialHomeContent: HomeContent;
};

/** Hero fallback images (si backoffice n'a rien configuré). */
const HERO_FALLBACK_IMAGES = ["/V7/img.webp", "/V7/imgg.webp", "/V7/imggg.webp", "/V7/imgggg.webp"] as const;
const HERO_SLIDE_MS = 5000;

export default function HomePageClient({ initialHomeContent }: Props) {
  const { t } = useTranslations();
  const [heroSlide, setHeroSlide] = useState(0);
  const [heroImagesLoaded, setHeroImagesLoaded] = useState<Set<number>>(() => new Set());
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [homeContent, setHomeContent] = useState<HomeContent>(initialHomeContent);
  const [homeContentFetched, setHomeContentFetched] = useState(false);
  /** `undefined` = not loaded yet; then API products or empty. */
  const [collectionProducts, setCollectionProducts] = useState<Product[] | undefined>(undefined);
  const [comingSoonModalOpen, setComingSoonModalOpen] = useState(false);

  useLayoutEffect(() => {
    setHomeHeaderColorOnDocument(homeContent.headerColor === "white" ? "white" : "black");
  }, [homeContent.headerColor]);

  useLayoutEffect(() => {
    // Do not replace `initialHomeContent` (from DB on server) with localStorage — it can be stale (old "BUILT RAW" copy).
    const cachedCatalog = getCachedStorefrontSync();
    if (cachedCatalog) {
      setCollectionProducts(cachedCatalog.products);
    }
  }, []);

  const featuredFallback = [
    { id: "f1", src: "/V7/2.webp", alt: "Maillot jersey rouge" },
    { id: "f2", src: "/V7/3.webp", alt: "Maillot jersey bordeaux" },
    { id: "f3", src: "/V7/4.webp", alt: "Maillot jersey raye" },
    { id: "f4", src: "/V7/1.webp", alt: "Maillot jersey lifestyle" },
    { id: "f5", src: "/V7/img-1.webp", alt: "Maillots duo lifestyle" },
    { id: "f6", src: "/V7/2.webp", alt: "Maillot jersey rouge" },
    { id: "f7", src: "/V7/3.webp", alt: "Maillot jersey bordeaux" },
  ] as const;

  const featuredVedettes = useMemo(() => {
    const hexOk = (h: string | null | undefined) =>
      typeof h === "string" && /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(h);
    const mapProduct = (p: Product) => {
      const list =
        p.discount_price != null && p.discount_price < p.price ? p.price : null;
      const sale =
        p.discount_price != null && p.discount_price < p.price
          ? p.discount_price
          : p.price;
      const discountPercent =
        list != null && list > 0 ? Math.max(1, Math.round(((list - sale) / list) * 100)) : null;
      const colors: { label: string; hex: string | null }[] = [];
      if (p.color?.trim()) {
        const h = p.color_hex;
        colors.push({ label: p.color.trim(), hex: h && hexOk(h) ? h : null });
      }
      if (p.color_2?.trim()) {
        const h2 = p.color_2_hex;
        colors.push({ label: p.color_2.trim(), hex: h2 && hexOk(h2) ? h2 : null });
      }
      return {
        key: `db-${p.id}`,
        productId: p.id,
        href: `/collection/${encodeURIComponent(productPathSlug(p))}` as const,
        src: p.images[0] || "/V7/1.webp",
        alt: p.name,
        name: p.name,
        listPrice: list,
        price: sale,
        discountPercent,
        colors,
        oos: isProductOutOfStock({ sizes: p.sizes, stock: p.stock }),
        comingSoon: !isProductListedForSale(p),
        flashSale: isChampionsJerseyProduct(p.id) && isChampionsJerseyFlashSaleActive(),
      };
    };
    // Evite le "double rendu" au reload:
    // tant que l'API n'a pas repondu, on n'affiche pas encore la liste fallback.
    if (collectionProducts === undefined) {
      return [];
    }
    if (collectionProducts.length > 0) {
      /** Vedettes: first card = first product truly available (active + stock). */
      const availabilityRank = (p: Product) => {
        const listed = isProductListedForSale(p);
        const oos = isProductOutOfStock({ sizes: p.sizes, stock: p.stock });
        if (listed && !oos) return 0;
        if (listed && oos) return 1;
        return 2;
      };
      const withIdx = collectionProducts.map((p, idx) => ({ p, idx }));
      withIdx.sort((a, b) => {
        if (isChampionsJerseyFlashSaleActive()) {
          const aFlash = isChampionsJerseyProduct(a.p.id) ? 0 : 1;
          const bFlash = isChampionsJerseyProduct(b.p.id) ? 0 : 1;
          if (aFlash !== bFlash) return aFlash - bFlash;
        }
        const ra = availabilityRank(a.p);
        const rb = availabilityRank(b.p);
        if (ra !== rb) return ra - rb;
        return a.idx - b.idx;
      });
      return withIdx.map(({ p }) => p).slice(0, 16).map(mapProduct);
    }
    const fallbackColors: { label: string; hex: string | null }[][] = [
      [{ label: "Rouge", hex: "#9f1239" }, { label: "Marine", hex: "#1e3a5f" }],
      [{ label: "Bordeaux", hex: "#7c2d12" }, { label: "Blanc", hex: "#f4f4f5" }],
      [{ label: "Noir", hex: "#1c1917" }],
      [{ label: "Rouge", hex: "#b91c1c" }, { label: "Blanc", hex: "#fafafa" }],
      [{ label: "Rayé", hex: null }],
      [{ label: "Rouge", hex: "#9f1239" }, { label: "Marine", hex: "#1e3a5f" }],
      [{ label: "Bordeaux", hex: "#7c2d12" }],
    ];
    return featuredFallback.map((item, i) => {
      const onSale = i % 2 === 0;
      const list = onSale ? 120 : null;
      const price = onSale ? 89 - (i % 3) : 72 + (i * 4) % 28;
      return {
        key: item.id,
        productId: 0,
        href: "/collection" as const,
        src: item.src,
        alt: item.alt,
        name: item.alt,
        listPrice: list,
        price,
        discountPercent:
          onSale && list != null ? Math.max(1, Math.round(((list - price) / list) * 100)) : null,
        colors: fallbackColors[i] ?? [{ label: "—", hex: null }],
        oos: false,
        comingSoon: false,
        flashSale: false,
      };
    });
  }, [collectionProducts]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getHomeContent(),
      fetch("/api/products", { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([home, d]) => {
        if (cancelled) return;
        setHomeContent(home);
        const categories = Array.isArray(d?.categories) ? (d.categories as StorefrontCategory[]) : [];
        const products = Array.isArray(d?.products) ? (d.products as Product[]) : [];
        setCollectionProducts(products);
        setCachedStorefront({ categories, products });
      })
      .catch(() => {
        if (cancelled) return;
        setHomeContent((prev) => getCachedHomeContentSync() ?? prev);
        setCollectionProducts((prev) => (prev === undefined ? [] : prev));
      })
      .finally(() => {
        if (!cancelled) setHomeContentFetched(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const heroImages = useMemo(() => {
    const list = (homeContent.heroImageUrls ?? []).filter(
      (x): x is string => typeof x === "string" && x.trim().length > 0
    );
    if (list.length > 0) return list;
    if (!homeContentFetched) return [];
    return [...HERO_FALLBACK_IMAGES];
  }, [homeContent.heroImageUrls, homeContentFetched]);

  const markHeroLoaded = (index: number) => {
    setHeroImagesLoaded((prev) => {
      if (prev.has(index)) return prev;
      const next = new Set(prev);
      next.add(index);
      return next;
    });
  };

  const heroShowOverlay = Boolean(homeContent.heroShowOverlay);
  const heroCollectionText = homeContent.heroCollection.trim();
  const heroHeadlineText = homeContent.heroHeadline.trim();
  const heroDescriptionText = homeContent.heroDescription.trim();
  const heroButtonText = homeContent.heroButtonText.trim();
  const heroSecondaryButtonText = (homeContent.heroSecondaryButtonText ?? "").trim();
  const showHeroCollection = heroShowOverlay && Boolean(heroCollectionText);
  const showHeroHeadline = heroShowOverlay && Boolean(heroHeadlineText);
  const showHeroDescription = heroShowOverlay && Boolean(heroDescriptionText);
  const showHeroPrimaryButton = heroShowOverlay && Boolean(heroButtonText);
  const showHeroSecondaryButton = heroShowOverlay && Boolean(heroSecondaryButtonText);
  const showHeroButtons = showHeroPrimaryButton || showHeroSecondaryButton;
  const showHeroAccent =
    showHeroCollection || showHeroHeadline || showHeroDescription || showHeroButtons;
  const heroImagePositionMobile =
    typeof homeContent.heroImagePositionMobile === "number" ? homeContent.heroImagePositionMobile : 50;
  const heroImagePositionsMobile = homeContent.heroImagePositionsMobile ?? [];
  const heroImagePositionsDesktop = homeContent.heroImagePositionsDesktop ?? [];

  const heroCollectionColor = homeContent.heroCollectionColor || defaultHomeContent.heroCollectionColor;
  const heroHeadlineColor = homeContent.heroHeadlineColor || defaultHomeContent.heroHeadlineColor;
  const heroDescriptionColor =
    homeContent.heroDescriptionColor || defaultHomeContent.heroDescriptionColor;
  const catalogLoading = collectionProducts === undefined;

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const apply = () => setIsMobileViewport(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    // Reset index when the hero image list changes.
    setHeroSlide(0);

    if (heroImages.length < 2) return;
    const id = window.setInterval(() => {
      setHeroSlide((i) => (i + 1) % heroImages.length);
    }, HERO_SLIDE_MS);
    return () => window.clearInterval(id);
  }, [heroImages.length]);

  return (
    <div className="min-h-screen overflow-x-clip bg-[var(--background)] text-[var(--foreground)]">
      <SiteHeader />
      <main>
        <section
          id="home-hero"
          className="hero-fade grid-overlay relative overflow-hidden"
        >
          <div className="absolute inset-0 bg-zinc-900" aria-hidden>
            {heroImages.map((src, i) => {
              const isActive = heroSlide === i;
              const isNext =
                heroImages.length > 1 && i === (heroSlide + 1) % heroImages.length;
              const isLcp = i === 0;
              /* Keep slide 0 in the DOM with eager load — it is the LCP element. */
              if (!isLcp && !isActive && !isNext) return null;
              return (
                <Image
                  key={`${src}-${i}`}
                  src={src}
                  alt=""
                  fill
                  priority={isLcp}
                  loading={isLcp || isActive ? "eager" : "lazy"}
                  fetchPriority={isLcp ? "high" : "auto"}
                  /*
                   * Mobile: object-cover + custom crop + ~3x DPR. Ask for a wider
                   * candidate so Next does not serve a soft ~828–1080 encode.
                   */
                  sizes="(max-width: 768px) 150vw, 100vw"
                  quality={90}
                  unoptimized={shouldBypassImageOptimization(src)}
                  onLoad={() => markHeroLoaded(i)}
                  className="object-cover transition-opacity duration-700 ease-out"
                  style={{
                    objectPosition: isMobileViewport
                      ? `${heroImagePositionsMobile[i] ?? heroImagePositionMobile}% center`
                      : `center ${heroImagePositionsDesktop[i] ?? 30}%`,
                    zIndex: isActive ? 2 : isNext ? 1 : 0,
                    opacity: isActive ? (isLcp || heroImagesLoaded.has(i) ? 1 : 0) : 0,
                  }}
                />
              );
            })}
          </div>
          <div className="relative z-10 flex w-full flex-col justify-end px-5 pb-8 pt-20 sm:h-[100svh] sm:min-h-[100svh] sm:px-8 sm:pb-10 sm:pt-24 lg:px-10 lg:pb-12 lg:pt-28">
            {showHeroAccent ? (
              <span className="mb-5 inline-block h-[2px] w-20 bg-white/90" />
            ) : null}
            {showHeroCollection ? (
              <p
                className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/85 sm:text-xs"
                style={{ color: heroCollectionColor }}
              >
                {heroCollectionText}
              </p>
            ) : null}
            {showHeroHeadline ? (
              <h1
                className="max-w-[20rem] text-[1.65rem] font-extrabold uppercase leading-[0.95] tracking-tight text-white sm:max-w-xl sm:text-3xl lg:max-w-2xl lg:text-4xl whitespace-pre-line"
                style={{ color: heroHeadlineColor }}
              >
                {heroHeadlineText}
              </h1>
            ) : null}
            {showHeroDescription ? (
              <p
                className="mt-3 max-w-md text-sm font-normal leading-snug text-white sm:mt-4 sm:max-w-lg sm:text-base sm:leading-relaxed"
                style={{ color: heroDescriptionColor }}
              >
                {heroDescriptionText}
              </p>
            ) : null}
            {showHeroButtons ? (
              <div className="mt-6 flex flex-wrap items-center gap-3 sm:gap-4">
                {showHeroPrimaryButton ? (
                  <Link
                    href="/collection"
                    className="inline-flex items-center justify-center bg-white px-5 py-3.5 text-sm font-semibold text-black transition hover:bg-zinc-100 sm:px-6"
                  >
                    {heroButtonText}
                  </Link>
                ) : null}
                {showHeroSecondaryButton ? (
                  <Link
                    href="/collection"
                    className="inline-flex items-center justify-center border border-white bg-transparent px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-white/10 sm:px-6"
                  >
                    {heroSecondaryButtonText}
                  </Link>
                ) : null}
              </div>
            ) : null}
            {heroImages.length > 1 ? (
              <div
                className={`flex w-full max-w-[220px] gap-1.5 sm:max-w-[280px] ${showHeroAccent ? "mt-6" : "mt-auto"}`}
                role="status"
                aria-label={`Image hero ${heroSlide + 1} sur ${heroImages.length}`}
              >
                {heroImages.map((_, i) => {
                  const done = i < heroSlide;
                  const current = i === heroSlide;
                  return (
                    <div
                      key={i}
                      className="h-1 min-h-[3px] flex-1 overflow-hidden rounded-full bg-white/30"
                    >
                      {done ? (
                        <div className="h-full w-full rounded-full bg-white" />
                      ) : null}
                      {current ? (
                        <div
                          key={heroSlide}
                          className="h-full w-full origin-left rounded-full bg-white"
                          style={{
                            animation: `hero-slide-progress ${HERO_SLIDE_MS}ms linear forwards`,
                          }}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </section>

        <section id="shop" className="w-full bg-white py-8 sm:py-12">
          <div className="mb-6 w-full px-3 sm:px-4">
            <h2 className="text-left text-2xl font-black uppercase tracking-[0.02em] text-black sm:text-3xl">
              {t("home.featured")}
            </h2>
          </div>
          {catalogLoading ? (
            <FeaturedProductsSkeleton />
          ) : (
            <div className="grid grid-cols-2 gap-2 px-3 sm:px-4 lg:grid-cols-4 lg:gap-3">
              {featuredVedettes.map((item, itemIdx) => {
                const isFirstFeatured = itemIdx === 0;
                const shellClass = `group flex w-full flex-col overflow-hidden border border-zinc-200/80 bg-white shadow-sm transition duration-200 hover:shadow-md ${
                  itemIdx >= 4 ? "hidden lg:flex" : ""
                }`;
                const featuredInner = item.comingSoon ? (
                  <ComingSoonPlaceholder imageUrl={item.src} />
                ) : (
                  <>
                    <div className="relative aspect-[3/4] w-full overflow-hidden bg-zinc-100">
                      <Image
                        src={item.src}
                        alt={item.alt}
                        fill
                        priority={isFirstFeatured}
                        loading={itemIdx < 4 ? "eager" : "lazy"}
                        fetchPriority={itemIdx < 2 ? "high" : "auto"}
                        unoptimized={shouldBypassImageOptimization(item.src)}
                        sizes="(max-width: 1023px) 50vw, 25vw"
                        className="object-cover object-center transition duration-300 group-hover:scale-[1.03]"
                      />
                      {item.flashSale ? (
                        <div className="pointer-events-none absolute left-1.5 top-1.5 z-10 sm:left-2 sm:top-2">
                          <FlashSaleBadge />
                        </div>
                      ) : null}
                      {item.oos ? (
                        <div
                          className="pointer-events-none absolute right-1.5 top-1.5 z-10 sm:right-2 sm:top-2"
                          role="status"
                        >
                          <span className="inline-block whitespace-nowrap rounded-md bg-red-600 px-1.5 py-1 text-center text-[8px] font-bold uppercase leading-tight tracking-wide text-white shadow-md sm:px-2 sm:py-1.5 sm:text-[10px] sm:tracking-wider">
                            {t("home.outOfStock")}
                          </span>
                        </div>
                      ) : null}
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 border-t border-zinc-100 px-2.5 pb-3 pt-2.5 text-left">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="line-clamp-2 min-h-0 flex-1 text-xs font-medium leading-snug text-black sm:text-[13px]">
                          {item.name}
                        </h3>
                        {item.discountPercent != null && item.discountPercent > 0 ? (
                          <span className="shrink-0 text-xs font-bold text-red-600">
                            -{item.discountPercent}%
                          </span>
                        ) : null}
                      </div>
                      <p className="flex min-h-[1.25rem] items-baseline justify-between gap-2 text-sm">
                        {item.listPrice != null ? (
                          <span className="whitespace-nowrap text-zinc-400 line-through tabular-nums">
                            {item.listPrice.toFixed(2)} DT
                          </span>
                        ) : (
                          <span />
                        )}
                        <span className="ml-auto font-semibold tabular-nums text-black">
                          {item.price.toFixed(2)} DT
                        </span>
                      </p>
                      {item.oos ? (
                        <p className="text-[10px] font-semibold uppercase leading-tight tracking-wide text-red-600 sm:text-[11px]">
                          {t("home.outOfStock")}
                        </p>
                      ) : null}
                      {item.colors.length > 0 ? (
                        <div
                          className="flex flex-wrap items-center gap-1 pt-0.5"
                          aria-label={t("common.colorOptions")}
                        >
                          {item.colors.map((c, idx) => (
                            <span
                              key={`${item.key}-swatch-${idx}`}
                              className="inline-block h-4 w-4 shrink-0 rounded-sm border border-black/20"
                              style={
                                c.hex
                                  ? { backgroundColor: c.hex }
                                  : {
                                      background:
                                        "linear-gradient(to bottom right, rgb(244 244 245), rgb(212 212 216))",
                                    }
                              }
                              title={c.label}
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </>
                );
                return item.comingSoon ? (
                  <button
                    key={item.key}
                    type="button"
                    className={`${shellClass} cursor-pointer text-left`}
                    aria-label={`${item.name} — ${t("home.comingSoon")}`}
                    onClick={() => setComingSoonModalOpen(true)}
                  >
                    {featuredInner}
                  </button>
                ) : (
                  <Link key={item.key} href={item.href} className={shellClass}>
                    {featuredInner}
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <ComingSoonProductModal open={comingSoonModalOpen} onClose={() => setComingSoonModalOpen(false)} />

      <BackToTopButton />

      <SiteFooter />
    </div>
  );
}
