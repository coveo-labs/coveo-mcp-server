import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Card,
  Group,
  Paper,
  Stack,
  Text,
  ThemeIcon
} from "./shared/plasma";
import {
  ArrowLeftSize16Px,
  ArrowRightSize16Px,
  BookmarkSize16Px,
  Card2Size16Px,
  DoubleArrowHeadHSize16Px,
  EqualStrikethroughCircleSize16Px,
  ExternalSize16Px,
  ListSize16Px,
  RecommendedProductsSize16Px,
  RelevanceListingPageSize16Px,
  StarFilledSize16Px,
  StarOutlinedSize16Px,
  SearchSize16Px
} from "@coveord/plasma-react-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { extractPayloadCandidates } from "./shared/parsing";
import { ToolAppShell } from "./shared/shell";
import { ParsedPayload, useToolRuntime } from "./shared/runtime";

type CommerceProduct = {
  productId?: string | null;
  name?: string | null;
  brand?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  imageDataUrl?: string | null;
  clickUri?: string | null;
  price?: number | null;
  currency?: string | null;
  customerRating?: number | null;
  reviewCount?: number | null;
  attributes?: Record<string, unknown> | null;
  specifications?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
};

type CommercePayload = {
  query: string;
  page: number;
  perPage: number;
  totalCount: number;
  products: CommerceProduct[];
};

type CommerceLayoutMode =
  | "list"
  | "grid"
  | "tile"
  | "carousel"
  | "gallery"
  | "recommended"
  | "featured"
  | "comparison";
type TileCardSize = "hero" | "tall" | "standard";

const COMMERCE_LAYOUT_OPTIONS: Array<{ label: string; value: CommerceLayoutMode }> = [
  { label: "List", value: "list" },
  { label: "Grid", value: "grid" },
  { label: "Tile", value: "tile" },
  { label: "Carousel", value: "carousel" },
  { label: "Gallery", value: "gallery" },
  { label: "Recommended", value: "recommended" },
  { label: "Featured", value: "featured" },
  { label: "Comparison", value: "comparison" }
];

const TILE_CARD_SIZE_PATTERN: TileCardSize[] = [
  "hero",
  "standard",
  "standard",
  "tall",
  "standard",
  "hero",
  "standard",
  "tall",
  "standard",
  "hero",
  "standard",
  "standard"
];

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

const COMPARISON_EXCLUDED_FIELDS = new Set([
  "productId",
  "name",
  "brand",
  "description",
  "imageUrl",
  "imageDataUrl",
  "clickUri",
  "price",
  "currency",
  "attributes",
  "specifications",
  "metadata",
  "customerRating",
  "reviewCount"
]);

function toComparableString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmedValue = value.trim();
    return trimmedValue || null;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (Array.isArray(value)) {
    const parts = value.map((entry) => toComparableString(entry)).filter((entry): entry is string => Boolean(entry));
    if (parts.length > 0) {
      return parts.join(", ");
    }
  }

  return null;
}

function appendComparisonFields(
  target: Record<string, string>,
  source: Record<string, unknown>,
  prefix = "",
  depth = 0
) {
  for (const [key, value] of Object.entries(source)) {
    const fieldKey = prefix ? `${prefix}.${key}` : key;
    const nestedValue = asRecord(value);

    if (nestedValue && depth < 1) {
      appendComparisonFields(target, nestedValue, fieldKey, depth + 1);
      continue;
    }

    const comparableValue = toComparableString(value);
    if (comparableValue && !(fieldKey in target)) {
      target[fieldKey] = comparableValue;
    }
  }
}

function collectComparisonFields(product: CommerceProduct): Record<string, string> {
  const result: Record<string, string> = {};
  const root = product as Record<string, unknown>;

  for (const [key, value] of Object.entries(root)) {
    if (COMPARISON_EXCLUDED_FIELDS.has(key)) {
      continue;
    }

    const comparableValue = toComparableString(value);
    if (comparableValue) {
      result[key] = comparableValue;
    }
  }

  if (typeof product.customerRating === "number" && Number.isFinite(product.customerRating)) {
    result.customerRating = String(product.customerRating);
  }

  if (typeof product.reviewCount === "number" && Number.isFinite(product.reviewCount)) {
    result.reviewCount = String(Math.max(0, Math.round(product.reviewCount)));
  }

  const attributes = asRecord(product.attributes);
  if (attributes) {
    appendComparisonFields(result, attributes);
  }

  const specifications = asRecord(product.specifications);
  if (specifications) {
    appendComparisonFields(result, specifications);
  }

  const metadata = asRecord(product.metadata);
  if (metadata) {
    appendComparisonFields(result, metadata);
  }

  return result;
}

function normalizeFieldKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

function isRatingFieldKey(key: string): boolean {
  const normalizedKey = normalizeFieldKey(key);
  return normalizedKey === "customerrating"
    || normalizedKey === "rating"
    || normalizedKey === "averagerating"
    || normalizedKey === "score";
}

function humanizeFieldKey(key: string): string {
  const finalSegment = key.split(".").pop() || key;
  const withSpaces = finalSegment
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  if (!withSpaces) {
    return key;
  }

  return withSpaces.charAt(0).toUpperCase() + withSpaces.slice(1);
}

function getComparisonFieldSortWeight(key: string): number {
  const normalizedKey = normalizeFieldKey(key);
  if (normalizedKey.includes("material")) {
    return 100;
  }
  if (normalizedKey.includes("uv") || normalizedKey.includes("upf")) {
    return 110;
  }
  if (normalizedKey.includes("dry")) {
    return 120;
  }
  if (isRatingFieldKey(key)) {
    return 900;
  }
  if (normalizedKey.includes("review")) {
    return 910;
  }

  return 500;
}

function LayoutModeIcon({ mode, size = 20 }: { mode: CommerceLayoutMode; size?: number }) {
  switch (mode) {
    case "grid":
      return <RelevanceListingPageSize16Px width={size} height={size} />;
    case "tile":
      return <Card2Size16Px width={size} height={size} />;
    case "carousel":
      return <DoubleArrowHeadHSize16Px width={size} height={size} />;
    case "gallery":
      return <RecommendedProductsSize16Px width={size} height={size} />;
    case "recommended":
      return <StarFilledSize16Px width={size} height={size} />;
    case "featured":
      return <BookmarkSize16Px width={size} height={size} />;
    case "comparison":
      return <EqualStrikethroughCircleSize16Px width={size} height={size} />;
    case "list":
    default:
      return <ListSize16Px width={size} height={size} />;
  }
}

function getViewportWidth(): number {
  if (typeof window === "undefined") {
    return 1280;
  }

  return window.innerWidth;
}

function getTileGridColumns(viewportWidth: number): 2 | 6 | 12 {
  if (viewportWidth < 680) {
    return 2;
  }

  if (viewportWidth < 1100) {
    return 6;
  }

  return 12;
}

function getTileCardGridLayout(size: TileCardSize, gridColumns: 2 | 6 | 12): {
  columnSpan: number;
  rowSpan: number;
  minHeight: number;
} {
  if (gridColumns === 2) {
    switch (size) {
      case "hero":
        return { columnSpan: 2, rowSpan: 3, minHeight: 300 };
      case "tall":
        return { columnSpan: 1, rowSpan: 3, minHeight: 240 };
      case "standard":
      default:
        return { columnSpan: 1, rowSpan: 2, minHeight: 190 };
    }
  }

  switch (size) {
    case "hero":
      return { columnSpan: 6, rowSpan: 4, minHeight: 360 };
    case "tall":
      return { columnSpan: 3, rowSpan: 3, minHeight: 270 };
    case "standard":
    default:
      return { columnSpan: 3, rowSpan: 2, minHeight: 190 };
  }
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return null;
}

function parseCommercePayload(toolResult: unknown): ParsedPayload<CommercePayload> {
  const candidates = extractPayloadCandidates(toolResult);

  for (const candidate of candidates) {
    if (typeof candidate.error === "string") {
      return { error: candidate.error };
    }

    if (Array.isArray(candidate.products)) {
      const query = typeof candidate.query === "string" ? candidate.query : "";
      const page = asNumber(candidate.page) ?? 0;
      const perPage = asNumber(candidate.perPage) ?? candidate.products.length;
      const totalCount = asNumber(candidate.totalCount) ?? candidate.products.length;

      return {
        data: {
          query,
          page,
          perPage,
          totalCount,
          products: candidate.products as CommerceProduct[]
        }
      };
    }
  }

  return {
    data: {
      query: "",
      page: 0,
      perPage: 0,
      totalCount: 0,
      products: []
    }
  };
}

function formatPrice(price: number | null | undefined, currency: string | null | undefined): string | null {
  if (typeof price !== "number" || Number.isNaN(price)) {
    return null;
  }

  const normalizedCurrency = typeof currency === "string" && currency.trim() ? currency.trim() : "USD";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalizedCurrency
    }).format(price);
  } catch {
    return `${normalizedCurrency} ${price.toFixed(2)}`;
  }
}

const runtimeOptions = {
  appName: "Coveo Commerce Search App",
  toolName: "commerce_search_coveo",
  waitingMessage: "Waiting for tool input...",
  loadingMessage: "Searching Coveo Commerce...",
  emptyMessage: "No products returned by Coveo Commerce for this query.",
  cancelledMessage: "Commerce search invocation was cancelled.",
  fallbackErrorMessage: "Failed to fetch commerce search results",
  parsePayload: parseCommercePayload,
  isPayloadEmpty: (payload: CommercePayload) => payload.products.length === 0
};

const DESCRIPTION_MAX_LINES = 4;
const THUMBNAIL_TOOL_NAME = "commerce_thumbnail_coveo";
const THUMBNAIL_TOOL_MAX_BYTES = 524_288;
const THUMBNAIL_PREFETCH_LIMIT = 20;

function parseThumbnailDataUrl(toolResult: unknown): string | null {
  const candidates = extractPayloadCandidates(toolResult);
  for (const candidate of candidates) {
    if (typeof candidate.error === "string") {
      return null;
    }

    const dataUrl = candidate.imageDataUrl;
    if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/")) {
      return dataUrl;
    }
  }

  return null;
}

function CommerceSearchApp() {
  const state = useToolRuntime<CommercePayload>(runtimeOptions);
  const thumbnailCacheRef = useRef<Record<string, string>>({});
  const thumbnailInFlightRef = useRef<Set<string>>(new Set());
  const [layoutMode, setLayoutMode] = useState<CommerceLayoutMode>("list");
  const [carouselPage, setCarouselPage] = useState(0);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [recommendedIndex, setRecommendedIndex] = useState(0);
  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [featuredPage, setFeaturedPage] = useState(0);
  const [viewportWidth, setViewportWidth] = useState<number>(getViewportWidth);
  const [thumbnailByUrl, setThumbnailByUrl] = useState<Record<string, string>>({});
  const [failedImageSources, setFailedImageSources] = useState<Record<string, boolean>>({});
  const payload = state.payload ?? {
    query: "",
    page: 0,
    perPage: 0,
    totalCount: 0,
    products: []
  };
  const products = payload.products;
  const comparisonFieldMaps = useMemo(
    () => products.map((product) => collectComparisonFields(product)),
    [products]
  );
  const comparisonFieldKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const fieldMap of comparisonFieldMaps) {
      for (const key of Object.keys(fieldMap)) {
        keys.add(key);
      }
    }

    return Array.from(keys).sort((left, right) => {
      const leftWeight = getComparisonFieldSortWeight(left);
      const rightWeight = getComparisonFieldSortWeight(right);
      if (leftWeight !== rightWeight) {
        return leftWeight - rightWeight;
      }

      return humanizeFieldKey(left).localeCompare(humanizeFieldKey(right));
    });
  }, [comparisonFieldMaps]);
  const activeLayout = COMMERCE_LAYOUT_OPTIONS.find((option) => option.value === layoutMode)
    ?? COMMERCE_LAYOUT_OPTIONS[0];
  const tileGridColumns = getTileGridColumns(viewportWidth);
  const tileGridRowHeight = tileGridColumns === 2 ? 86 : 90;
  const productGridColumns = viewportWidth < 560 ? 2 : viewportWidth < 900 ? 3 : viewportWidth < 1280 ? 4 : 5;
  const productGridImageHeight = viewportWidth < 560 ? 190 : viewportWidth < 900 ? 240 : viewportWidth < 1280 ? 300 : 340;
  const comparisonTableMinWidth = Math.max(760, (products.length + 1) * 220);
  const carouselCardsPerPage = viewportWidth < 640 ? 1 : viewportWidth < 940 ? 2 : viewportWidth < 1280 ? 3 : 4;
  const carouselCardImageHeight = viewportWidth < 640 ? 210 : 260;
  const recommendedStageHeight = viewportWidth < 900 ? 520 : 760;
  const recommendedArrowButtonSize = viewportWidth < 900 ? 56 : 64;
  const featuredIsStacked = viewportWidth < 1040;
  const featuredHeroImageHeight = featuredIsStacked ? 340 : 560;
  const featuredSecondaryImageHeight = viewportWidth < 640 ? 200 : 240;
  const featuredCardsPerPage = viewportWidth < 640 ? 1 : viewportWidth < 920 ? 2 : viewportWidth < 1280 ? 3 : 4;

  const resolveProductImageSource = (product: CommerceProduct): string | undefined => {
    const imageDataUrl = product.imageDataUrl?.trim();
    const imageUrl = product.imageUrl?.trim();
    const fetchedImageDataUrl = imageUrl ? thumbnailByUrl[imageUrl] : undefined;
    return imageDataUrl || fetchedImageDataUrl || imageUrl;
  };

  const boundedGalleryIndex = products.length > 0 ? Math.min(galleryIndex, products.length - 1) : 0;
  const boundedRecommendedIndex = products.length > 0 ? Math.min(recommendedIndex, products.length - 1) : 0;
  const carouselPageCount = Math.max(1, Math.ceil(products.length / carouselCardsPerPage));
  const boundedCarouselPage = Math.min(carouselPage, carouselPageCount - 1);
  const carouselPageStart = boundedCarouselPage * carouselCardsPerPage;
  const carouselVisibleProducts = products.slice(carouselPageStart, carouselPageStart + carouselCardsPerPage);
  const canNavigateCarousel = carouselPageCount > 1;
  const activeRecommendedProduct = products[boundedRecommendedIndex];
  const activeRecommendedTitle = activeRecommendedProduct?.name?.trim() || "Recommended product";
  const activeRecommendedBrand = activeRecommendedProduct?.brand?.trim();
  const activeRecommendedHref = activeRecommendedProduct?.clickUri?.trim();
  const activeRecommendedDescription = activeRecommendedProduct?.description?.trim()
    || "Discover this item curated from your commerce search results.";
  const activeRecommendedPriceLabel = activeRecommendedProduct
    ? formatPrice(activeRecommendedProduct.price, activeRecommendedProduct.currency)
    : null;
  const activeRecommendedImageSource = activeRecommendedProduct
    ? resolveProductImageSource(activeRecommendedProduct)
    : undefined;
  const activeRecommendedImageSourceFailed = activeRecommendedImageSource
    ? Boolean(failedImageSources[activeRecommendedImageSource])
    : false;
  const canNavigateRecommended = products.length > 1;
  const boundedFeaturedIndex = products.length > 0 ? Math.min(featuredIndex, products.length - 1) : 0;
  const featuredProduct = products[boundedFeaturedIndex];
  const featuredTitle = featuredProduct?.name?.trim() || "Featured product";
  const featuredHref = featuredProduct?.clickUri?.trim();
  const featuredBrand = featuredProduct?.brand?.trim();
  const featuredDescription = featuredProduct?.description?.trim()
    || "No product description is available for this featured item.";
  const featuredPriceLabel = featuredProduct
    ? formatPrice(featuredProduct.price, featuredProduct.currency)
    : null;
  const featuredImageSource = featuredProduct
    ? resolveProductImageSource(featuredProduct)
    : undefined;
  const featuredImageSourceFailed = featuredImageSource
    ? Boolean(failedImageSources[featuredImageSource])
    : false;
  const featuredSecondaryProducts = products
    .map((product, index) => ({ product, index }))
    .filter((entry) => entry.index !== boundedFeaturedIndex);
  const featuredPageCount = Math.max(1, Math.ceil(featuredSecondaryProducts.length / featuredCardsPerPage));
  const boundedFeaturedPage = Math.min(featuredPage, featuredPageCount - 1);
  const featuredPageStart = boundedFeaturedPage * featuredCardsPerPage;
  const featuredVisibleProducts = featuredSecondaryProducts.slice(
    featuredPageStart,
    featuredPageStart + featuredCardsPerPage
  );
  const activeGalleryProduct = products[boundedGalleryIndex];
  const activeGalleryTitle = activeGalleryProduct?.name?.trim() || "Unnamed product";
  const activeGalleryHref = activeGalleryProduct?.clickUri?.trim();
  const activeGalleryPriceLabel = activeGalleryProduct
    ? formatPrice(activeGalleryProduct.price, activeGalleryProduct.currency)
    : null;
  const activeGalleryImageSource = activeGalleryProduct
    ? resolveProductImageSource(activeGalleryProduct)
    : undefined;
  const activeGalleryImageSourceFailed = activeGalleryImageSource
    ? Boolean(failedImageSources[activeGalleryImageSource])
    : false;
  const canNavigateGallery = products.length > 1;
  const galleryStageHeight = viewportWidth < 900 ? 340 : 520;
  const galleryArrowButtonSize = viewportWidth < 900 ? 54 : 70;

  const goToPreviousGalleryItem = () => {
    setGalleryIndex((currentIndex) => {
      if (products.length === 0) {
        return 0;
      }

      return (currentIndex - 1 + products.length) % products.length;
    });
  };

  const goToNextGalleryItem = () => {
    setGalleryIndex((currentIndex) => {
      if (products.length === 0) {
        return 0;
      }

      return (currentIndex + 1) % products.length;
    });
  };

  const goToPreviousRecommendedItem = () => {
    setRecommendedIndex((currentIndex) => {
      if (products.length === 0) {
        return 0;
      }

      return (currentIndex - 1 + products.length) % products.length;
    });
  };

  const goToNextRecommendedItem = () => {
    setRecommendedIndex((currentIndex) => {
      if (products.length === 0) {
        return 0;
      }

      return (currentIndex + 1) % products.length;
    });
  };

  const goToPreviousCarouselPage = () => {
    setCarouselPage((currentPage) => {
      if (carouselPageCount <= 1) {
        return 0;
      }

      return (currentPage - 1 + carouselPageCount) % carouselPageCount;
    });
  };

  const goToNextCarouselPage = () => {
    setCarouselPage((currentPage) => {
      if (carouselPageCount <= 1) {
        return 0;
      }

      return (currentPage + 1) % carouselPageCount;
    });
  };

  useEffect(() => {
    setFailedImageSources({});
  }, [payload.query, payload.page, payload.perPage]);

  useEffect(() => {
    setGalleryIndex((currentIndex) => {
      if (products.length === 0) {
        return 0;
      }

      return Math.min(currentIndex, products.length - 1);
    });
    setRecommendedIndex((currentIndex) => {
      if (products.length === 0) {
        return 0;
      }

      return Math.min(currentIndex, products.length - 1);
    });
    setFeaturedIndex((currentIndex) => {
      if (products.length === 0) {
        return 0;
      }

      return Math.min(currentIndex, products.length - 1);
    });
  }, [products]);

  useEffect(() => {
    setCarouselPage((currentPage) => Math.min(currentPage, carouselPageCount - 1));
  }, [carouselPageCount]);

  useEffect(() => {
    setFeaturedPage((currentPage) => Math.min(currentPage, featuredPageCount - 1));
  }, [featuredPageCount]);

  useEffect(() => {
    const handleResize = () => {
      setViewportWidth(getViewportWidth());
    };

    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  useEffect(() => {
    if (state.phase !== "ready" || !state.callTool) {
      return;
    }

    const candidates = Array.from(
      new Set(
        products
          .slice(0, THUMBNAIL_PREFETCH_LIMIT)
          .map((product) => product.imageUrl?.trim())
          .filter((value): value is string => Boolean(value))
      )
    );

    if (candidates.length === 0) {
      return;
    }

    let cancelled = false;

    const loadThumbnails = async () => {
      const tasks: Promise<void>[] = [];

      for (const imageUrl of candidates) {
        if (thumbnailCacheRef.current[imageUrl]) {
          continue;
        }

        if (thumbnailInFlightRef.current.has(imageUrl)) {
          continue;
        }

        thumbnailInFlightRef.current.add(imageUrl);
        tasks.push(
          (async () => {
            try {
              const result = await state.callTool?.(THUMBNAIL_TOOL_NAME, {
                imageUrl,
                maxBytes: THUMBNAIL_TOOL_MAX_BYTES
              });
              if (cancelled) {
                return;
              }

              const dataUrl = parseThumbnailDataUrl(result);
              if (!dataUrl) {
                return;
              }

              thumbnailCacheRef.current[imageUrl] = dataUrl;
              setThumbnailByUrl((previous) => {
                if (previous[imageUrl] === dataUrl) {
                  return previous;
                }
                return { ...previous, [imageUrl]: dataUrl };
              });
            } catch {
              // Best effort only. Card keeps its fallback image behavior.
            } finally {
              thumbnailInFlightRef.current.delete(imageUrl);
            }
          })()
        );
      }

      if (tasks.length > 0) {
        await Promise.allSettled(tasks);
      }
    };

    void loadThumbnails();

    return () => {
      cancelled = true;
    };
  }, [products, state.callTool, state.phase]);

  return (
    <ToolAppShell
      toolIcon={<SearchSize16Px width={16} height={16} />}
      title="Commerce Search Results"
      state={state}
    >
      <Stack gap="md">
        <Group justify="space-between" align="center">
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon variant="light" color="teal" size={24} style={{ flexShrink: 0 }}>
              <LayoutModeIcon mode={layoutMode} size={16} />
            </ThemeIcon>
            <Text fw={600}>Products</Text>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Badge color="teal" variant="light">
              {products.length} shown
            </Badge>
            <Badge color="gray" variant="light">
              {payload.totalCount} total
            </Badge>
          </Group>
        </Group>

        <Text c="dimmed" size="sm">
          Page {payload.page + 1} • Per page {payload.perPage}
        </Text>

        <Paper withBorder radius="md" p={4}>
          <Group gap={4} wrap="nowrap" style={{ overflowX: "auto" }}>
            {COMMERCE_LAYOUT_OPTIONS.map((option) => {
              const isActive = option.value === layoutMode;

              return (
                <Button
                  key={option.value}
                  variant={isActive ? "filled" : "subtle"}
                  color={isActive ? "teal" : "gray"}
                  radius="md"
                  aria-pressed={isActive}
                  onClick={() => setLayoutMode(option.value)}
                  style={{
                    flex: "1 0 110px",
                    minWidth: 110,
                    height: 84
                  }}
                >
                  <Stack
                    gap={6}
                    align="center"
                    style={{ color: isActive ? "var(--mantine-color-white)" : "var(--mantine-color-dark-6)" }}
                  >
                    <LayoutModeIcon mode={option.value} />
                    <Text size="sm" fw={isActive ? 600 : 500} style={{ lineHeight: 1 }}>
                      {option.label}
                    </Text>
                  </Stack>
                </Button>
              );
            })}
          </Group>
        </Paper>

        {layoutMode === "tile" ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${tileGridColumns}, minmax(0, 1fr))`,
              gridAutoRows: tileGridRowHeight,
              gridAutoFlow: "dense",
              gap: 12
            }}
          >
            {products.map((product, index) => {
              const title = product.name?.trim() || "Unnamed product";
              const brand = product.brand?.trim();
              const href = product.clickUri?.trim();
              const imageDataUrl = product.imageDataUrl?.trim();
              const imageUrl = product.imageUrl?.trim();
              const fetchedImageDataUrl = imageUrl ? thumbnailByUrl[imageUrl] : undefined;
              const imageSource = imageDataUrl || fetchedImageDataUrl || imageUrl;
              const imageSourceFailed = imageSource ? Boolean(failedImageSources[imageSource]) : false;
              const priceLabel = formatPrice(product.price, product.currency);
              const tileCardSize = TILE_CARD_SIZE_PATTERN[index % TILE_CARD_SIZE_PATTERN.length];
              const tileLayout = getTileCardGridLayout(tileCardSize, tileGridColumns);
              const titleLineClamp = tileCardSize === "hero" ? 3 : 2;

              return (
                <Card
                  key={`${product.productId ?? title}-${index}`}
                  withBorder
                  radius="md"
                  padding={0}
                  style={{
                    position: "relative",
                    overflow: "hidden",
                    borderColor: "var(--mantine-color-gray-3)",
                    backgroundColor: "var(--mantine-color-gray-0)",
                    gridColumn: `span ${tileLayout.columnSpan}`,
                    gridRow: `span ${tileLayout.rowSpan}`,
                    minHeight: tileLayout.minHeight
                  }}
                >
                  {imageSource && !imageSourceFailed ? (
                    <img
                      src={imageSource}
                      alt={title}
                      onError={() => {
                        setFailedImageSources((previous) => {
                          if (!imageSource || previous[imageSource]) {
                            return previous;
                          }
                          return { ...previous, [imageSource]: true };
                        });
                      }}
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "contain",
                        objectPosition: tileCardSize === "hero" ? "center 12%" : "center 10%",
                        background: "linear-gradient(180deg, #ffffff 0%, #edf8f9 100%)"
                      }}
                    />
                  ) : (
                    <Group
                      justify="center"
                      align="center"
                      style={{
                        position: "absolute",
                        inset: 0,
                        background: "linear-gradient(180deg, #ffffff 0%, #edf8f9 100%)"
                      }}
                    >
                      <ThemeIcon variant="light" color="teal" radius="xl" size={tileCardSize === "hero" ? 80 : 64}>
                        <ListSize16Px
                          width={tileCardSize === "hero" ? 28 : 24}
                          height={tileCardSize === "hero" ? 28 : 24}
                        />
                      </ThemeIcon>
                    </Group>
                  )}

                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      background:
                        "linear-gradient(180deg, rgba(255,255,255,0) 40%, rgba(47,176,178,0.62) 70%, rgba(21,132,135,0.96) 100%)",
                      zIndex: 1,
                      pointerEvents: "none"
                    }}
                  />

                  <Stack
                    gap={6}
                    style={{
                      position: "absolute",
                      left: 12,
                      right: 12,
                      bottom: 12,
                      zIndex: 2
                    }}
                  >
                    {href ? (
                      <Anchor
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        fw={700}
                        style={{
                          color: "var(--mantine-color-white)",
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: titleLineClamp,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          textDecoration: "none",
                          lineHeight: 1.15,
                          textShadow: "0 1px 2px rgba(0, 0, 0, 0.35)"
                        }}
                      >
                        {title}
                      </Anchor>
                    ) : (
                      <Text
                        fw={700}
                        style={{
                          color: "var(--mantine-color-white)",
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: titleLineClamp,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          lineHeight: 1.15,
                          textShadow: "0 1px 2px rgba(0, 0, 0, 0.35)"
                        }}
                      >
                        {title}
                      </Text>
                    )}

                    {brand ? (
                      <Badge
                        color="teal"
                        variant="filled"
                        radius="xl"
                        style={{
                          alignSelf: "flex-start",
                          backgroundColor: "rgba(18, 103, 106, 0.82)",
                          border: "1px solid rgba(255, 255, 255, 0.25)"
                        }}
                      >
                        {brand}
                      </Badge>
                    ) : null}

                    {priceLabel ? (
                      <Text
                        size={tileCardSize === "hero" ? "xl" : "lg"}
                        fw={700}
                        style={{ color: "var(--mantine-color-white)", textShadow: "0 1px 2px rgba(0, 0, 0, 0.35)" }}
                      >
                        {priceLabel}
                      </Text>
                    ) : null}
                  </Stack>
                </Card>
              );
            })}
          </div>
        ) : layoutMode === "grid" ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${productGridColumns}, minmax(0, 1fr))`,
              gap: 16
            }}
          >
            {products.map((product, index) => {
              const title = product.name?.trim() || "Unnamed product";
              const brand = product.brand?.trim();
              const href = product.clickUri?.trim();
              const priceLabel = formatPrice(product.price, product.currency);
              const imageSource = resolveProductImageSource(product);
              const imageSourceFailed = imageSource ? Boolean(failedImageSources[imageSource]) : false;

              return (
                <Card
                  key={`${product.productId ?? title}-${index}-grid`}
                  withBorder
                  radius="md"
                  padding={0}
                  style={{
                    overflow: "hidden",
                    backgroundColor: "var(--mantine-color-white)",
                    borderColor: "var(--mantine-color-gray-3)",
                    boxShadow: "0 1px 3px rgba(8, 24, 39, 0.08)"
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      height: productGridImageHeight,
                      background: "linear-gradient(180deg, #ffffff 0%, #f7fafb 100%)"
                    }}
                  >
                    {imageSource && !imageSourceFailed ? (
                      <img
                        src={imageSource}
                        alt={title}
                        onError={() => {
                          setFailedImageSources((previous) => {
                            if (!imageSource || previous[imageSource]) {
                              return previous;
                            }
                            return { ...previous, [imageSource]: true };
                          });
                        }}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "contain",
                          padding: "10px 8px 0",
                          objectPosition: "top center"
                        }}
                      />
                    ) : (
                      <Group justify="center" align="center" h="100%">
                        <ThemeIcon variant="light" color="gray" size={72} radius="xl">
                          <RelevanceListingPageSize16Px width={28} height={28} />
                        </ThemeIcon>
                      </Group>
                    )}

                    {priceLabel ? (
                      <Badge
                        color="teal"
                        variant="filled"
                        radius="sm"
                        style={{
                          position: "absolute",
                          top: 10,
                          right: 10,
                          fontSize: 14,
                          fontWeight: 700,
                          letterSpacing: 0.1,
                          boxShadow: "0 2px 8px rgba(0, 0, 0, 0.22)",
                          backgroundColor: "var(--mantine-color-teal-7)",
                          borderTopLeftRadius: 4,
                          borderBottomLeftRadius: 12
                        }}
                      >
                        {priceLabel}
                      </Badge>
                    ) : null}
                  </div>

                  <Stack gap={4} p="sm" style={{ minHeight: 104 }}>
                    {brand ? (
                      <Text fw={700} size="lg" style={{ lineHeight: 1.1 }}>
                        {brand}
                      </Text>
                    ) : null}
                    {href ? (
                      <Anchor
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          color: "var(--mantine-color-dark-9)",
                          textDecoration: "none",
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: 2,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          lineHeight: 1.15,
                          fontSize: 14,
                          fontWeight: 600
                        }}
                      >
                        {title}
                      </Anchor>
                    ) : (
                      <Text
                        style={{
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: 2,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          lineHeight: 1.15,
                          fontSize: 14,
                          fontWeight: 600
                        }}
                      >
                        {title}
                      </Text>
                    )}
                  </Stack>
                </Card>
              );
            })}
          </div>
        ) : layoutMode === "carousel" ? (
          <Stack gap="md">
            <Card
              withBorder
              radius="xl"
              padding="md"
              style={{
                borderColor: "var(--mantine-color-gray-3)",
                background: "linear-gradient(160deg, #f3fafb 0%, #eef2f8 100%)"
              }}
            >
              <Group justify="space-between" align="center" wrap="nowrap">
                <Text fw={700}>Product Carousel</Text>
                <Group gap="xs" wrap="nowrap">
                  <ActionIcon
                    variant="filled"
                    color="dark"
                    radius="md"
                    onClick={goToPreviousCarouselPage}
                    disabled={!canNavigateCarousel}
                    aria-label="Previous carousel page"
                  >
                    <ArrowLeftSize16Px width={20} height={20} />
                  </ActionIcon>
                  <ActionIcon
                    variant="filled"
                    color="dark"
                    radius="md"
                    onClick={goToNextCarouselPage}
                    disabled={!canNavigateCarousel}
                    aria-label="Next carousel page"
                  >
                    <ArrowRightSize16Px width={20} height={20} />
                  </ActionIcon>
                </Group>
              </Group>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${Math.max(1, carouselVisibleProducts.length)}, minmax(0, 1fr))`,
                  gap: 16,
                  marginTop: 12
                }}
              >
                {carouselVisibleProducts.map((product, offset) => {
                  const absoluteIndex = carouselPageStart + offset;
                  const title = product.name?.trim() || "Unnamed product";
                  const brand = product.brand?.trim();
                  const href = product.clickUri?.trim();
                  const priceLabel = formatPrice(product.price, product.currency);
                  const imageSource = resolveProductImageSource(product);
                  const imageSourceFailed = imageSource ? Boolean(failedImageSources[imageSource]) : false;

                  return (
                    <Card
                      key={`${product.productId ?? title}-${absoluteIndex}-carousel`}
                      withBorder
                      radius="lg"
                      padding={0}
                      style={{
                        overflow: "hidden",
                        borderColor: "var(--mantine-color-gray-3)",
                        backgroundColor: "var(--mantine-color-gray-0)"
                      }}
                    >
                      <div
                        style={{
                          position: "relative",
                          height: carouselCardImageHeight,
                          background: "linear-gradient(180deg, #ffffff 0%, #f4f7fa 100%)"
                        }}
                      >
                        {imageSource && !imageSourceFailed ? (
                          <img
                            src={imageSource}
                            alt={title}
                            onError={() => {
                              setFailedImageSources((previous) => {
                                if (!imageSource || previous[imageSource]) {
                                  return previous;
                                }
                                return { ...previous, [imageSource]: true };
                              });
                            }}
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "contain",
                              objectPosition: "center",
                              padding: "10px 10px 0"
                            }}
                          />
                        ) : (
                          <Group justify="center" align="center" h="100%">
                            <ThemeIcon variant="light" color="gray" size={74} radius="xl">
                              <DoubleArrowHeadHSize16Px width={28} height={28} />
                            </ThemeIcon>
                          </Group>
                        )}

                        {priceLabel ? (
                          <Badge
                            color="teal"
                            variant="filled"
                            radius="sm"
                            style={{
                              position: "absolute",
                              top: 10,
                              right: 10,
                              fontSize: 13,
                              fontWeight: 700,
                              boxShadow: "0 2px 8px rgba(0, 0, 0, 0.2)"
                            }}
                          >
                            {priceLabel}
                          </Badge>
                        ) : null}
                      </div>

                      <Stack gap="xs" p="sm">
                        <Group justify="space-between" align="center" wrap="nowrap">
                          {brand ? (
                            <Badge color="gray" variant="light" radius="xl">
                              {brand}
                            </Badge>
                          ) : (
                            <span />
                          )}
                          {href ? (
                            <ActionIcon
                              component="a"
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              variant="subtle"
                              color="teal"
                              size="md"
                              aria-label={`Open ${title}`}
                            >
                              <ExternalSize16Px width={16} height={16} />
                            </ActionIcon>
                          ) : null}
                        </Group>

                        {href ? (
                          <Anchor
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              color: "var(--mantine-color-dark-9)",
                              textDecoration: "none",
                              display: "-webkit-box",
                              WebkitBoxOrient: "vertical",
                              WebkitLineClamp: 2,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              lineHeight: 1.2,
                              fontWeight: 700,
                              minHeight: 40
                            }}
                          >
                            {title}
                          </Anchor>
                        ) : (
                          <Text
                            style={{
                              display: "-webkit-box",
                              WebkitBoxOrient: "vertical",
                              WebkitLineClamp: 2,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              lineHeight: 1.2,
                              fontWeight: 700,
                              minHeight: 40
                            }}
                          >
                            {title}
                          </Text>
                        )}

                        {href ? (
                          <Button
                            component="a"
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            color="teal"
                            radius="md"
                            size="sm"
                            fullWidth
                          >
                            Add to Cart
                          </Button>
                        ) : (
                          <Button color="teal" radius="md" size="sm" fullWidth disabled>
                            Add to Cart
                          </Button>
                        )}
                      </Stack>
                    </Card>
                  );
                })}
              </div>

              {carouselPageCount > 1 ? (
                <Group justify="center" gap={8} mt="md" wrap="nowrap">
                  {Array.from({ length: carouselPageCount }).map((_, pageIndex) => {
                    const isActive = pageIndex === boundedCarouselPage;
                    return (
                      <button
                        key={`carousel-page-dot-${pageIndex}`}
                        type="button"
                        aria-label={`Go to carousel page ${pageIndex + 1}`}
                        onClick={() => setCarouselPage(pageIndex)}
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 999,
                          border: "none",
                          cursor: "pointer",
                          backgroundColor: isActive
                            ? "var(--mantine-color-teal-6)"
                            : "var(--mantine-color-gray-4)"
                        }}
                      />
                    );
                  })}
                </Group>
              ) : null}
            </Card>
          </Stack>
        ) : layoutMode === "gallery" ? (
          <Stack gap="md">
            <Card withBorder radius="md" padding={0} style={{ overflow: "hidden" }}>
              <div style={{ position: "relative", height: galleryStageHeight, backgroundColor: "var(--mantine-color-gray-1)" }}>
                {activeGalleryImageSource && !activeGalleryImageSourceFailed ? (
                  <img
                    src={activeGalleryImageSource}
                    alt={activeGalleryTitle}
                    onError={() => {
                      setFailedImageSources((previous) => {
                        if (!activeGalleryImageSource || previous[activeGalleryImageSource]) {
                          return previous;
                        }
                        return { ...previous, [activeGalleryImageSource]: true };
                      });
                    }}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      objectPosition: "center"
                    }}
                  />
                ) : (
                  <Group
                    justify="center"
                    align="center"
                    style={{
                      position: "absolute",
                      inset: 0,
                      background: "linear-gradient(180deg, #edf8f9 0%, #dceff1 100%)"
                    }}
                  >
                    <ThemeIcon variant="light" color="teal" size={96} radius="xl">
                      <RecommendedProductsSize16Px width={36} height={36} />
                    </ThemeIcon>
                  </Group>
                )}

                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    bottom: 0,
                    width: "13%",
                    background: "linear-gradient(90deg, rgba(15,37,56,0.58) 0%, rgba(15,37,56,0.22) 100%)",
                    pointerEvents: "none"
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    right: 0,
                    bottom: 0,
                    width: "13%",
                    background: "linear-gradient(270deg, rgba(15,37,56,0.58) 0%, rgba(15,37,56,0.22) 100%)",
                    pointerEvents: "none"
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: "34%",
                    background: "linear-gradient(180deg, rgba(15,37,56,0) 0%, rgba(15,37,56,0.48) 100%)",
                    pointerEvents: "none"
                  }}
                />

                <ActionIcon
                  size={galleryArrowButtonSize}
                  radius="md"
                  color="dark"
                  variant="filled"
                  onClick={goToPreviousGalleryItem}
                  disabled={!canNavigateGallery}
                  aria-label="Previous product"
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: 20,
                    transform: "translateY(-50%)",
                    backgroundColor: "rgba(20, 36, 49, 0.72)"
                  }}
                >
                  <ArrowLeftSize16Px width={24} height={24} />
                </ActionIcon>

                <ActionIcon
                  size={galleryArrowButtonSize}
                  radius="md"
                  color="dark"
                  variant="filled"
                  onClick={goToNextGalleryItem}
                  disabled={!canNavigateGallery}
                  aria-label="Next product"
                  style={{
                    position: "absolute",
                    top: "50%",
                    right: 20,
                    transform: "translateY(-50%)",
                    backgroundColor: "rgba(20, 36, 49, 0.72)"
                  }}
                >
                  <ArrowRightSize16Px width={24} height={24} />
                </ActionIcon>

                {activeGalleryProduct ? (
                  <Paper
                    withBorder
                    radius="md"
                    p="sm"
                    style={{
                      position: "absolute",
                      right: 18,
                      bottom: 16,
                      maxWidth: "min(540px, calc(100% - 36px))",
                      backgroundColor: "rgba(255, 255, 255, 0.94)",
                      backdropFilter: "blur(2px)"
                    }}
                  >
                    <Group gap="sm" justify="space-between" wrap="nowrap" align="center">
                      <Text fw={600} style={{ minWidth: 0 }}>
                        {activeGalleryTitle}
                        {activeGalleryPriceLabel ? ` - ${activeGalleryPriceLabel}` : ""}
                      </Text>
                      {activeGalleryHref ? (
                        <Button
                          component="a"
                          href={activeGalleryHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          color="teal"
                          radius="md"
                          size="sm"
                        >
                          Add to Cart
                        </Button>
                      ) : (
                        <Button color="teal" radius="md" size="sm" disabled>
                          Add to Cart
                        </Button>
                      )}
                    </Group>
                  </Paper>
                ) : null}
              </div>
            </Card>

            {products.length > 0 ? (
              <Group gap="sm" justify="center" wrap="nowrap" style={{ overflowX: "auto", paddingBottom: 4 }}>
                {products.map((product, index) => {
                  const title = product.name?.trim() || "Unnamed product";
                  const imageSource = resolveProductImageSource(product);
                  const imageSourceFailed = imageSource ? Boolean(failedImageSources[imageSource]) : false;
                  const isSelected = index === boundedGalleryIndex;

                  return (
                    <Button
                      key={`${product.productId ?? title}-${index}-gallery-thumb`}
                      variant="subtle"
                      color={isSelected ? "teal" : "gray"}
                      radius="md"
                      p={4}
                      onClick={() => setGalleryIndex(index)}
                      style={{
                        width: 104,
                        minWidth: 104,
                        height: 132,
                        border: isSelected
                          ? "2px solid var(--mantine-color-teal-6)"
                          : "1px solid var(--mantine-color-gray-3)",
                        backgroundColor: isSelected
                          ? "var(--mantine-color-teal-0)"
                          : "var(--mantine-color-gray-0)"
                      }}
                      aria-label={`Show ${title}`}
                    >
                      {imageSource && !imageSourceFailed ? (
                        <img
                          src={imageSource}
                          alt={title}
                          onError={() => {
                            setFailedImageSources((previous) => {
                              if (!imageSource || previous[imageSource]) {
                                return previous;
                              }
                              return { ...previous, [imageSource]: true };
                            });
                          }}
                          style={{
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                            borderRadius: 8
                          }}
                        />
                      ) : (
                        <ThemeIcon variant="light" color="gray" size={64} radius="md">
                          <RecommendedProductsSize16Px width={24} height={24} />
                        </ThemeIcon>
                      )}
                    </Button>
                  );
                })}
              </Group>
            ) : null}
          </Stack>
        ) : layoutMode === "recommended" ? (
          <Stack gap="md">
            <Text fw={700} size="xl">
              Recommended for You
            </Text>

            <Card
              withBorder
              radius="md"
              padding={0}
              style={{
                overflow: "hidden",
                borderColor: "var(--mantine-color-gray-3)",
                backgroundColor: "var(--mantine-color-gray-0)"
              }}
            >
              <div style={{ position: "relative", height: recommendedStageHeight, backgroundColor: "var(--mantine-color-gray-0)" }}>
                {activeRecommendedImageSource && !activeRecommendedImageSourceFailed ? (
                  <img
                    src={activeRecommendedImageSource}
                    alt={activeRecommendedTitle}
                    onError={() => {
                      setFailedImageSources((previous) => {
                        if (!activeRecommendedImageSource || previous[activeRecommendedImageSource]) {
                          return previous;
                        }
                        return { ...previous, [activeRecommendedImageSource]: true };
                      });
                    }}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "contain",
                      objectPosition: "center",
                      padding: viewportWidth < 900 ? "18px 14px 52px" : "16px 26px 58px"
                    }}
                  />
                ) : (
                  <Group
                    justify="center"
                    align="center"
                    style={{
                      position: "absolute",
                      inset: 0,
                      background: "linear-gradient(180deg, #f5f9fa 0%, #eaf3f4 100%)"
                    }}
                  >
                    <ThemeIcon variant="light" color="teal" size={112} radius="xl">
                      <RecommendedProductsSize16Px width={42} height={42} />
                    </ThemeIcon>
                  </Group>
                )}

                {activeRecommendedProduct ? (
                  <Paper
                    withBorder
                    radius="md"
                    p="lg"
                    style={{
                      position: "absolute",
                      top: viewportWidth < 900 ? 24 : 30,
                      left: viewportWidth < 900 ? 24 : 34,
                      width: viewportWidth < 900 ? "calc(100% - 48px)" : "min(460px, calc(100% - 68px))",
                      background: "rgba(24, 146, 149, 0.74)",
                      borderColor: "rgba(255, 255, 255, 0.3)",
                      backdropFilter: "blur(2px)",
                      color: "var(--mantine-color-white)"
                    }}
                  >
                    <Stack gap="sm">
                      {activeRecommendedHref ? (
                        <Anchor
                          href={activeRecommendedHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            color: "var(--mantine-color-white)",
                            textDecoration: "none",
                            fontWeight: 800,
                            fontSize: viewportWidth < 900 ? 22 : 26,
                            lineHeight: 1.08
                          }}
                        >
                          {activeRecommendedTitle}
                        </Anchor>
                      ) : (
                        <Text
                          style={{
                            color: "var(--mantine-color-white)",
                            fontWeight: 800,
                            fontSize: viewportWidth < 900 ? 22 : 26,
                            lineHeight: 1.08
                          }}
                        >
                          {activeRecommendedTitle}
                        </Text>
                      )}

                      <Group gap="xs" wrap="wrap">
                        {activeRecommendedBrand ? (
                          <Badge
                            color="teal"
                            variant="filled"
                            radius="xl"
                            style={{ backgroundColor: "rgba(255, 255, 255, 0.3)", color: "var(--mantine-color-white)" }}
                          >
                            {activeRecommendedBrand}
                          </Badge>
                        ) : null}
                        {activeRecommendedPriceLabel ? (
                          <Text fw={700} size="xl">
                            {activeRecommendedPriceLabel}
                          </Text>
                        ) : null}
                      </Group>

                      <Text
                        size={viewportWidth < 900 ? "md" : "lg"}
                        style={{
                          color: "var(--mantine-color-white)",
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: viewportWidth < 900 ? 5 : 7,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          lineHeight: 1.25
                        }}
                      >
                        {activeRecommendedDescription}
                      </Text>

                      {activeRecommendedHref ? (
                        <Button
                          component="a"
                          href={activeRecommendedHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          color="dark"
                          radius="md"
                          size="sm"
                          style={{ width: "fit-content", backgroundColor: "rgba(13, 30, 43, 0.86)" }}
                        >
                          Add to Cart
                        </Button>
                      ) : (
                        <Button
                          color="dark"
                          radius="md"
                          size="sm"
                          disabled
                          style={{ width: "fit-content", backgroundColor: "rgba(13, 30, 43, 0.86)" }}
                        >
                          Add to Cart
                        </Button>
                      )}
                    </Stack>
                  </Paper>
                ) : null}

                <ActionIcon
                  size={recommendedArrowButtonSize}
                  radius="xl"
                  variant="filled"
                  color="gray"
                  onClick={goToPreviousRecommendedItem}
                  disabled={!canNavigateRecommended}
                  aria-label="Previous recommended product"
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: viewportWidth < 900 ? 8 : 14,
                    transform: "translateY(-50%)",
                    backgroundColor: "rgba(255, 255, 255, 0.92)",
                    border: "1px solid var(--mantine-color-gray-4)",
                    color: "var(--mantine-color-dark-7)"
                  }}
                >
                  <ArrowLeftSize16Px width={28} height={28} />
                </ActionIcon>

                <ActionIcon
                  size={recommendedArrowButtonSize}
                  radius="xl"
                  variant="filled"
                  color="gray"
                  onClick={goToNextRecommendedItem}
                  disabled={!canNavigateRecommended}
                  aria-label="Next recommended product"
                  style={{
                    position: "absolute",
                    top: "50%",
                    right: viewportWidth < 900 ? 8 : 14,
                    transform: "translateY(-50%)",
                    backgroundColor: "rgba(255, 255, 255, 0.92)",
                    border: "1px solid var(--mantine-color-gray-4)",
                    color: "var(--mantine-color-dark-7)"
                  }}
                >
                  <ArrowRightSize16Px width={28} height={28} />
                </ActionIcon>

                {products.length > 1 ? (
                  <Group
                    justify="center"
                    gap={10}
                    wrap="nowrap"
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      bottom: 14
                    }}
                  >
                    {products.map((product, index) => {
                      const isActive = index === boundedRecommendedIndex;
                      const key = `${product.productId ?? index}-recommended-dot`;
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-label={`Show recommended product ${index + 1}`}
                          onClick={() => setRecommendedIndex(index)}
                          style={{
                            width: isActive ? 34 : 12,
                            height: 12,
                            borderRadius: 999,
                            border: "none",
                            cursor: "pointer",
                            backgroundColor: isActive
                              ? "var(--mantine-color-teal-6)"
                              : "var(--mantine-color-gray-4)"
                          }}
                        />
                      );
                    })}
                  </Group>
                ) : null}
              </div>
            </Card>
          </Stack>
        ) : layoutMode === "featured" ? (
          <Stack gap="lg">
            <Card
              withBorder
              radius="xl"
              padding={0}
              style={{
                overflow: "hidden",
                borderColor: "var(--mantine-color-gray-3)",
                backgroundColor: "var(--mantine-color-gray-1)"
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: featuredIsStacked ? "1fr" : "3fr 2fr"
                }}
              >
                <div
                  style={{
                    padding: featuredIsStacked ? 20 : 28,
                    borderRight: featuredIsStacked ? undefined : "1px solid var(--mantine-color-gray-3)"
                  }}
                >
                  <Paper
                    withBorder
                    radius="md"
                    p={16}
                    style={{
                      height: featuredHeroImageHeight,
                      backgroundColor: "var(--mantine-color-gray-0)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center"
                    }}
                  >
                    {featuredImageSource && !featuredImageSourceFailed ? (
                      <img
                        src={featuredImageSource}
                        alt={featuredTitle}
                        onError={() => {
                          setFailedImageSources((previous) => {
                            if (!featuredImageSource || previous[featuredImageSource]) {
                              return previous;
                            }
                            return { ...previous, [featuredImageSource]: true };
                          });
                        }}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "contain"
                        }}
                      />
                    ) : (
                      <ThemeIcon variant="light" color="teal" size={96} radius="xl">
                        <BookmarkSize16Px width={40} height={40} />
                      </ThemeIcon>
                    )}
                  </Paper>
                </div>

                <Stack
                  gap="lg"
                  p={featuredIsStacked ? 20 : 34}
                  justify="center"
                  style={{
                    backgroundColor: "var(--mantine-color-gray-0)"
                  }}
                >
                  <Group gap="xs" wrap="wrap">
                    {featuredBrand ? (
                      <Badge
                        color="teal"
                        radius="xl"
                        variant="filled"
                        style={{ letterSpacing: 0.8, fontWeight: 800 }}
                      >
                        {featuredBrand.toUpperCase()}
                      </Badge>
                    ) : null}
                    {featuredPriceLabel ? (
                      <Badge color="teal" radius="xl" variant="light" style={{ fontWeight: 700 }}>
                        {featuredPriceLabel}
                      </Badge>
                    ) : null}
                  </Group>

                  {featuredHref ? (
                    <Anchor
                      href={featuredHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        color: "var(--mantine-color-dark-9)",
                        textDecoration: "none",
                        fontWeight: 800,
                        fontSize: featuredIsStacked ? 21 : 29,
                        lineHeight: 1.05
                      }}
                    >
                      {featuredTitle}
                    </Anchor>
                  ) : (
                    <Text
                      style={{
                        color: "var(--mantine-color-dark-9)",
                        fontWeight: 800,
                        fontSize: featuredIsStacked ? 21 : 29,
                        lineHeight: 1.05
                      }}
                    >
                      {featuredTitle}
                    </Text>
                  )}

                  <Text
                    c="dimmed"
                    size={featuredIsStacked ? "md" : "lg"}
                    style={{
                      display: "-webkit-box",
                      WebkitBoxOrient: "vertical",
                      WebkitLineClamp: featuredIsStacked ? 5 : 7,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      lineHeight: 1.5
                    }}
                  >
                    {featuredDescription}
                  </Text>

                  {featuredHref ? (
                    <Button
                      component="a"
                      href={featuredHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      color="dark"
                      radius="md"
                      size="lg"
                      style={{
                        width: "fit-content",
                        minWidth: 220,
                        backgroundColor: "#0f1f43"
                      }}
                    >
                      Add to Cart
                    </Button>
                  ) : (
                    <Button
                      color="dark"
                      radius="md"
                      size="lg"
                      disabled
                      style={{
                        width: "fit-content",
                        minWidth: 220,
                        backgroundColor: "#0f1f43"
                      }}
                    >
                      Add to Cart
                    </Button>
                  )}
                </Stack>
              </div>
            </Card>

            {featuredSecondaryProducts.length > 0 ? (
              <Stack gap="sm">
                <Group justify="space-between" align="center">
                  <Text
                    c="dimmed"
                    fw={800}
                    style={{
                      letterSpacing: 2,
                      fontSize: 13
                    }}
                  >
                    MORE FEATURED ITEMS
                  </Text>
                  {featuredPageCount > 1 ? (
                    <Group gap={8} wrap="nowrap">
                      {Array.from({ length: featuredPageCount }).map((_, pageIndex) => {
                        const isActive = pageIndex === boundedFeaturedPage;
                        return (
                          <button
                            key={`featured-page-${pageIndex}`}
                            type="button"
                            onClick={() => setFeaturedPage(pageIndex)}
                            aria-label={`Show featured page ${pageIndex + 1}`}
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: 999,
                              border: "none",
                              cursor: "pointer",
                              backgroundColor: isActive
                                ? "var(--mantine-color-teal-6)"
                                : "var(--mantine-color-gray-4)"
                            }}
                          />
                        );
                      })}
                    </Group>
                  ) : null}
                </Group>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: `repeat(${Math.max(1, Math.min(featuredCardsPerPage, featuredVisibleProducts.length))}, minmax(0, 1fr))`,
                    gap: 16
                  }}
                >
                  {featuredVisibleProducts.map(({ product, index }) => {
                    const title = product.name?.trim() || "Unnamed product";
                    const brand = product.brand?.trim();
                    const priceLabel = formatPrice(product.price, product.currency);
                    const imageSource = resolveProductImageSource(product);
                    const imageSourceFailed = imageSource ? Boolean(failedImageSources[imageSource]) : false;

                    return (
                      <Card
                        key={`${product.productId ?? title}-${index}-featured-card`}
                        withBorder
                        radius="lg"
                        padding="sm"
                        onClick={() => setFeaturedIndex(index)}
                        style={{
                          cursor: "pointer",
                          borderColor: "var(--mantine-color-gray-3)",
                          backgroundColor: "var(--mantine-color-gray-0)"
                        }}
                      >
                        <Stack gap="xs">
                          <Paper
                            withBorder
                            radius="md"
                            p={10}
                            style={{
                              height: featuredSecondaryImageHeight,
                              backgroundColor: "var(--mantine-color-gray-0)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center"
                            }}
                          >
                            {imageSource && !imageSourceFailed ? (
                              <img
                                src={imageSource}
                                alt={title}
                                onError={() => {
                                  setFailedImageSources((previous) => {
                                    if (!imageSource || previous[imageSource]) {
                                      return previous;
                                    }
                                    return { ...previous, [imageSource]: true };
                                  });
                                }}
                                style={{
                                  width: "100%",
                                  height: "100%",
                                  objectFit: "cover",
                                  borderRadius: 8
                                }}
                              />
                            ) : (
                              <ThemeIcon variant="light" color="gray" size={68} radius="xl">
                                <BookmarkSize16Px width={26} height={26} />
                              </ThemeIcon>
                            )}
                          </Paper>
                          <Text
                            fw={700}
                            style={{
                              display: "-webkit-box",
                              WebkitBoxOrient: "vertical",
                              WebkitLineClamp: 2,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              lineHeight: 1.2,
                              minHeight: 40
                            }}
                          >
                            {title}
                          </Text>
                          <Group justify="space-between" align="center" wrap="nowrap">
                            <Text c="dimmed" size="sm" style={{ minWidth: 0 }}>
                              {brand || "Unknown brand"}
                            </Text>
                            {priceLabel ? (
                              <Badge color="teal" variant="light" radius="sm" style={{ flexShrink: 0 }}>
                                {priceLabel}
                              </Badge>
                            ) : null}
                          </Group>
                        </Stack>
                      </Card>
                    );
                  })}
                </div>
              </Stack>
            ) : null}
          </Stack>
        ) : layoutMode === "comparison" ? (
          <Card withBorder radius="md" padding={0} style={{ overflow: "hidden" }}>
            <div style={{ overflowX: "auto" }}>
              <table
                style={{
                  width: "100%",
                  minWidth: `${comparisonTableMinWidth}px`,
                  borderCollapse: "collapse",
                  tableLayout: "fixed"
                }}
              >
                <tbody>
                  <tr>
                    <td
                      style={{
                        width: 180,
                        padding: "16px 14px",
                        border: "1px solid var(--mantine-color-gray-4)",
                        backgroundColor: "var(--mantine-color-gray-1)",
                        fontWeight: 700,
                        fontSize: "1.05rem",
                        verticalAlign: "middle"
                      }}
                    >
                      Feature
                    </td>
                    {products.map((product, index) => {
                      const title = product.name?.trim() || "Unnamed product";
                      const href = product.clickUri?.trim();
                      const priceLabel = formatPrice(product.price, product.currency) ?? "Price unavailable";
                      const imageDataUrl = product.imageDataUrl?.trim();
                      const imageUrl = product.imageUrl?.trim();
                      const fetchedImageDataUrl = imageUrl ? thumbnailByUrl[imageUrl] : undefined;
                      const imageSource = imageDataUrl || fetchedImageDataUrl || imageUrl;
                      const imageSourceFailed = imageSource ? Boolean(failedImageSources[imageSource]) : false;

                      return (
                        <td
                          key={`${product.productId ?? title}-${index}-feature`}
                          style={{
                            padding: "12px 12px 14px",
                            border: "1px solid var(--mantine-color-gray-4)",
                            textAlign: "center",
                            verticalAlign: "top"
                          }}
                        >
                          <Stack gap={10} align="center">
                            {imageSource && !imageSourceFailed ? (
                              <img
                                src={imageSource}
                                alt={title}
                                onError={() => {
                                  setFailedImageSources((previous) => {
                                    if (!imageSource || previous[imageSource]) {
                                      return previous;
                                    }
                                    return { ...previous, [imageSource]: true };
                                  });
                                }}
                                style={{
                                  width: "100%",
                                  maxWidth: 170,
                                  height: 170,
                                  objectFit: "contain"
                                }}
                              />
                            ) : (
                              <ThemeIcon variant="light" color="gray" size={88} radius="xl">
                                <ListSize16Px width={28} height={28} />
                              </ThemeIcon>
                            )}

                            {href ? (
                              <Anchor
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                fw={700}
                                style={{
                                  color: "var(--mantine-color-dark-9)",
                                  textDecoration: "none",
                                  lineHeight: 1.25
                                }}
                              >
                                {title}
                              </Anchor>
                            ) : (
                              <Text fw={700} style={{ lineHeight: 1.25 }}>
                                {title}
                              </Text>
                            )}
                            <Text fw={600}>{priceLabel}</Text>
                          </Stack>
                        </td>
                      );
                    })}
                  </tr>

                  {comparisonFieldKeys.length === 0 ? (
                    <tr>
                      <td
                        style={{
                          padding: "12px 14px",
                          border: "1px solid var(--mantine-color-gray-4)",
                          backgroundColor: "var(--mantine-color-gray-1)",
                          fontWeight: 700
                        }}
                      >
                        Metadata
                      </td>
                      <td
                        colSpan={Math.max(1, products.length)}
                        style={{
                          padding: "12px 14px",
                          border: "1px solid var(--mantine-color-gray-4)",
                          textAlign: "center"
                        }}
                      >
                        <Text c="dimmed">No comparable metadata available in this commerce search response.</Text>
                      </td>
                    </tr>
                  ) : (
                    comparisonFieldKeys.map((fieldKey) => (
                      <tr key={`comparison-field-${fieldKey}`}>
                        <td
                          style={{
                            padding: "12px 14px",
                            border: "1px solid var(--mantine-color-gray-4)",
                            backgroundColor: "var(--mantine-color-gray-1)",
                            fontWeight: 700
                          }}
                        >
                          {humanizeFieldKey(fieldKey)}
                        </td>
                        {products.map((product, index) => {
                          const value = comparisonFieldMaps[index]?.[fieldKey];
                          const reviewCount = comparisonFieldMaps[index]?.reviewCount
                            ?? comparisonFieldMaps[index]?.reviews;
                          const parsedRating = value ? Number(value) : Number.NaN;
                          const hasNumericRating = isRatingFieldKey(fieldKey) && Number.isFinite(parsedRating);
                          const normalizedRating = hasNumericRating
                            ? Math.round(Math.max(0, Math.min(5, parsedRating)) * 2) / 2
                            : null;
                          const fullStars = normalizedRating === null ? 0 : Math.round(normalizedRating);

                          return (
                            <td
                              key={`${product.productId ?? index}-${fieldKey}`}
                              style={{ padding: "12px 14px", border: "1px solid var(--mantine-color-gray-4)", textAlign: "center" }}
                            >
                              {normalizedRating === null ? (
                                <Text>{value ?? "N/A"}</Text>
                              ) : (
                                <Stack gap={4} align="center">
                                  <Group justify="center" gap={2} wrap="nowrap">
                                    {Array.from({ length: 5 }).map((_, starIndex) => (
                                      <span
                                        key={`${product.productId ?? index}-${fieldKey}-star-${starIndex}`}
                                        style={{ color: "var(--mantine-color-dark-8)" }}
                                      >
                                        {starIndex < fullStars ? (
                                          <StarFilledSize16Px width={16} height={16} />
                                        ) : (
                                          <StarOutlinedSize16Px width={16} height={16} />
                                        )}
                                      </span>
                                    ))}
                                  </Group>
                                  <Text size="sm">
                                    {normalizedRating.toFixed(1)}
                                    {reviewCount ? ` (${reviewCount} reviews)` : ""}
                                  </Text>
                                </Stack>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}

                  <tr>
                    <td
                      style={{
                        padding: "12px 14px",
                        border: "1px solid var(--mantine-color-gray-4)",
                        backgroundColor: "var(--mantine-color-gray-1)",
                        fontWeight: 700
                      }}
                    >
                      Price
                    </td>
                    {products.map((product, index) => {
                      const title = product.name?.trim() || "Unnamed product";
                      const priceLabel = formatPrice(product.price, product.currency) ?? "N/A";

                      return (
                        <td
                          key={`${product.productId ?? title}-${index}-price`}
                          style={{ padding: "12px 14px", border: "1px solid var(--mantine-color-gray-4)", textAlign: "center" }}
                        >
                          <Text fw={600}>{priceLabel}</Text>
                        </td>
                      );
                    })}
                  </tr>

                  <tr>
                    <td
                      style={{
                        padding: "12px 14px",
                        border: "1px solid var(--mantine-color-gray-4)",
                        backgroundColor: "var(--mantine-color-gray-1)",
                        fontWeight: 700
                      }}
                    >
                      Action
                    </td>
                    {products.map((product, index) => {
                      const href = product.clickUri?.trim();
                      const key = `${product.productId ?? index}-action`;

                      return (
                        <td key={key} style={{ padding: "14px", border: "1px solid var(--mantine-color-gray-4)", textAlign: "center" }}>
                          {href ? (
                            <Button
                              component="a"
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              variant="outline"
                              color="gray"
                              radius="md"
                            >
                              Add to Cart
                            </Button>
                          ) : (
                            <Button variant="outline" color="gray" radius="md" disabled>
                              Add to Cart
                            </Button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        ) : layoutMode !== "list" ? (
          <Card withBorder radius="md" padding="md">
            <Text fw={600}>{activeLayout.label} layout pending design details</Text>
            <Text c="dimmed" size="sm">
              Share the {activeLayout.label.toLowerCase()} mock and this view will be implemented next.
            </Text>
          </Card>
        ) : (
          <Stack gap="sm">
            {products.map((product, index) => {
              const title = product.name?.trim() || "Unnamed product";
              const description = product.description?.trim() || "No description available.";
              const brand = product.brand?.trim();
              const href = product.clickUri?.trim();
              const imageDataUrl = product.imageDataUrl?.trim();
              const imageUrl = product.imageUrl?.trim();
              const fetchedImageDataUrl = imageUrl ? thumbnailByUrl[imageUrl] : undefined;
              const imageSource = imageDataUrl || fetchedImageDataUrl || imageUrl;
              const imageSourceFailed = imageSource ? Boolean(failedImageSources[imageSource]) : false;
              const priceLabel = formatPrice(product.price, product.currency);

              return (
                <Card key={`${product.productId ?? title}-${index}`} withBorder radius="md" padding="md">
                  <Group align="flex-start" wrap="nowrap" gap="md">
                    {imageSource && !imageSourceFailed ? (
                      <img
                        src={imageSource}
                        alt={title}
                        onError={() => {
                          setFailedImageSources((previous) => {
                            if (!imageSource || previous[imageSource]) {
                              return previous;
                            }
                            return { ...previous, [imageSource]: true };
                          });
                        }}
                        style={{
                          width: 88,
                          height: 88,
                          objectFit: "cover",
                          borderRadius: 8,
                          flexShrink: 0
                        }}
                      />
                    ) : (
                      <ThemeIcon variant="light" color="gray" size={88} radius="md" style={{ flexShrink: 0 }}>
                        <ListSize16Px width={16} height={16} />
                      </ThemeIcon>
                    )}

                    <Stack gap="xs" style={{ minWidth: 0, flex: "1 1 auto" }}>
                      <Group justify="space-between" align="flex-start" wrap="nowrap">
                        <Stack gap={4} style={{ minWidth: 0 }}>
                          {href ? (
                            <Anchor href={href} target="_blank" rel="noopener noreferrer" fw={600}>
                              {title}
                            </Anchor>
                          ) : (
                            <Text fw={600}>{title}</Text>
                          )}
                          <Group gap="xs">
                            {brand ? (
                              <Badge color="gray" variant="light">
                                {brand}
                              </Badge>
                            ) : null}
                            {priceLabel ? (
                              <Badge color="teal" variant="light">
                                {priceLabel}
                              </Badge>
                            ) : null}
                          </Group>
                        </Stack>
                        {href ? (
                          <ActionIcon
                            component="a"
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            variant="subtle"
                            color="teal"
                            size="md"
                            aria-label="Open product"
                          >
                            <ExternalSize16Px width={16} height={16} />
                          </ActionIcon>
                        ) : null}
                      </Group>
                      <Text
                        size="sm"
                        style={{
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: DESCRIPTION_MAX_LINES,
                          overflow: "hidden",
                          textOverflow: "ellipsis"
                        }}
                      >
                        {description}
                      </Text>
                    </Stack>
                  </Group>
                </Card>
              );
            })}
          </Stack>
        )}
      </Stack>
    </ToolAppShell>
  );
}

const rootElement = document.querySelector<HTMLElement>("#app");
if (!rootElement) {
  throw new Error("Missing #app root element");
}

createRoot(rootElement).render(<CommerceSearchApp />);
