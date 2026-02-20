import {
  ActionIcon,
  Anchor,
  Badge,
  Card,
  Group,
  Stack,
  Text,
  ThemeIcon
} from "./shared/plasma";
import {
  ExternalSize16Px,
  ListSize16Px,
  SearchSize16Px
} from "@coveord/plasma-react-icons";
import { useEffect, useRef, useState } from "react";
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
};

type CommercePayload = {
  query: string;
  page: number;
  perPage: number;
  totalCount: number;
  products: CommerceProduct[];
};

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

  useEffect(() => {
    setFailedImageSources({});
  }, [payload.query, payload.page, payload.perPage]);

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
              <ListSize16Px width={16} height={16} />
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
      </Stack>
    </ToolAppShell>
  );
}

const rootElement = document.querySelector<HTMLElement>("#app");
if (!rootElement) {
  throw new Error("Missing #app root element");
}

createRoot(rootElement).render(<CommerceSearchApp />);
