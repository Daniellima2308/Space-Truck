import { logger } from "@/lib/logger";
import { supabase } from "@/integrations/supabase/client";
import { invokeEdgeFunction } from "./supabaseClient";

export interface Coordinates {
  lat: number;
  lon: number;
}

export interface RouteSegment {
  startPointIndex: number;
  endPointIndex: number;
  roadNames: string[];
  roadNumbers: string[];
  roadNumbersNormalized: string[];
  source: "importantRoadStretch" | "guidance";
}

export interface RouteResult {
  distanceKm: number;
  originCoords: Coordinates;
  destCoords: Coordinates;
  routePath: Coordinates[];
  routeSegments: RouteSegment[];
}

export interface RouteDistanceDiagnostic {
  distanceKm: number | null;
  reason: string | null;
  originQueryUsed?: string;
  destinationQueryUsed?: string;
  source?: "cache" | "provider";
}

interface RouteFunctionResponse {
  distanceKm: number | null;
  originCoords: Coordinates | null;
  destCoords: Coordinates | null;
  routePath?: Coordinates[] | null;
  routeSegments?: RouteSegment[] | null;
  reason: string | null;
  reasonCode?: string | null;
  originQueryUsed?: string;
  destinationQueryUsed?: string;
}

interface RouteResolution {
  result: RouteResult | null;
  reason: string | null;
  originQueryUsed?: string;
  destinationQueryUsed?: string;
}

interface RememberedRouteGeometry {
  routePath: Coordinates[];
  routeSegments: RouteSegment[];
}

const ROUTE_PROVIDER = "tomtom";
const CACHE_HIT_WRITE_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;
const ROUTE_PATH_CACHE_MAX_ENTRIES = 25;
const COUNTRY_TOKENS = new Set(["brazil", "brasil", "br"]);
const routePathMemoryCache = new Map<string, RememberedRouteGeometry>();

function mapRouteInvokeErrorToUserReason(errorMessage: string): string {
  const normalized = errorMessage.toLowerCase();

  // HTTP 429 = quota diária da Edge Function (ver
  // supabase/functions/_shared/rateLimit.ts). O fluxo não trava: a viagem
  // continua podendo ser lançada, só a previsão da rota fica para amanhã.
  if (
    normalized.includes("429") ||
    normalized.includes("rate_limit_exceeded") ||
    normalized.includes("limite diário")
  ) {
    // O limite real vem na mensagem do servidor (100/dia autenticado,
    // 20/dia no balde anônimo) e o dia do contador é UTC: zera às 21h
    // de Brasília, não à meia-noite local.
    const limitMatch = /(\d{1,4}) por dia/.exec(normalized);
    const limitText = limitMatch ? ` (${limitMatch[1]} por dia)` : "";
    return `Você atingiu o limite diário de cálculos de rota${limitText}. O limite zera às 21h (horário de Brasília).`;
  }

  if (normalized.includes("tomtom_api_key") || normalized.includes("api key")) {
    return "Serviço de rota indisponível no momento. Você pode seguir lançando a viagem normalmente e tentar novamente mais tarde.";
  }

  if (
    normalized.includes("failed to fetch") ||
    normalized.includes("network") ||
    normalized.includes("fetch")
  ) {
    return "Não deu para liberar a previsão da rota agora. Confira sua conexão e tente novamente em instantes.";
  }

  return "Não deu para liberar a previsão da rota agora. Você pode seguir lançando a viagem normalmente e tentar novamente depois.";
}

function logRouteDebug(event: string, details: Record<string, unknown>) {
  logger.info(`[routeApi] ${event}`, details);
}

function normalizeCoordKeyPart(value: number): string {
  return value.toFixed(5);
}

function buildRoutePathCacheKey(params: {
  originLat: number;
  originLon: number;
  destLat: number;
  destLon: number;
}): string {
  return [
    normalizeCoordKeyPart(params.originLat),
    normalizeCoordKeyPart(params.originLon),
    normalizeCoordKeyPart(params.destLat),
    normalizeCoordKeyPart(params.destLon),
  ].join("|");
}

function normalizeRoutePath(
  response: RouteFunctionResponse,
): Coordinates[] {
  const points = Array.isArray(response.routePath)
    ? response.routePath.filter((point): point is Coordinates => (
      typeof point?.lat === "number" &&
      typeof point?.lon === "number" &&
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lon)
    ))
    : [];

  return points.length > 1 ? points : [];
}

function normalizeRouteSegments(
  response: RouteFunctionResponse,
  routePath: Coordinates[],
): RouteSegment[] {
  if (!Array.isArray(response.routeSegments) || routePath.length < 2) return [];

  return response.routeSegments
    .map((segment) => ({
      startPointIndex: Math.max(0, Math.min(routePath.length - 2, Math.trunc(segment.startPointIndex))),
      endPointIndex: Math.max(0, Math.min(routePath.length - 1, Math.trunc(segment.endPointIndex))),
      roadNames: Array.isArray(segment.roadNames) ? segment.roadNames.filter(Boolean) : [],
      roadNumbers: Array.isArray(segment.roadNumbers) ? segment.roadNumbers.filter(Boolean) : [],
      roadNumbersNormalized: Array.isArray(segment.roadNumbersNormalized)
        ? [...new Set(segment.roadNumbersNormalized.filter(Boolean))]
        : [],
      source: segment.source === "guidance" ? "guidance" : "importantRoadStretch",
    }))
    .filter((segment) => (
      segment.endPointIndex > segment.startPointIndex &&
      (segment.roadNames.length > 0 || segment.roadNumbersNormalized.length > 0)
    ));
}

function rememberRoutePath(result: RouteResult): void {
  if (result.routePath.length < 2) return;

  const cacheKey = buildRoutePathCacheKey({
    originLat: result.originCoords.lat,
    originLon: result.originCoords.lon,
    destLat: result.destCoords.lat,
    destLon: result.destCoords.lon,
  });

  routePathMemoryCache.delete(cacheKey);
  routePathMemoryCache.set(cacheKey, {
    routePath: result.routePath,
    routeSegments: result.routeSegments,
  });

  while (routePathMemoryCache.size > ROUTE_PATH_CACHE_MAX_ENTRIES) {
    const oldestKey = routePathMemoryCache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    routePathMemoryCache.delete(oldestKey);
  }
}

/**
 * Recupera uma geometria de rota do cache em memória.
 * Efeito colateral esperado: quando encontra a rota, move a entrada para o fim
 * do Map para marcá-la como usada recentemente na estratégia LRU.
 */
export function getRememberedRoutePath(params: {
  originLat: number;
  originLon: number;
  destLat: number;
  destLon: number;
}): Coordinates[] | null {
  const remembered = getRememberedRouteGeometry(params);
  return remembered?.routePath ?? null;
}

export function getRememberedRouteGeometry(params: {
  originLat: number;
  originLon: number;
  destLat: number;
  destLon: number;
}): RememberedRouteGeometry | null {
  const cacheKey = buildRoutePathCacheKey(params);
  const cached = routePathMemoryCache.get(cacheKey);
  if (!cached || cached.routePath.length < 2) return null;

  routePathMemoryCache.delete(cacheKey);
  routePathMemoryCache.set(cacheKey, cached);

  return cached;
}

export function normalizeRouteLabel(value: string): string {
  const normalized = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[/|]+/g, ",")
    .replace(/\s*[–—-]\s*/g, ",")
    .replace(/\s*;\s*/g, ",")
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/,+/g, ",")
    .replace(/,\s*/g, ", ")
    .trim();

  const tokens = normalized
    .split(",")
    .map((token) => token.trim().replace(/\s+/g, " "))
    .filter(Boolean);

  while (tokens.length > 2 && COUNTRY_TOKENS.has(tokens[tokens.length - 1])) {
    tokens.pop();
  }

  return tokens.join(", ");
}

function shouldUpdateCacheHitMetadata(lastUsedAt: string | null): boolean {
  if (!lastUsedAt) return true;

  const lastUsedMs = Date.parse(lastUsedAt);
  if (Number.isNaN(lastUsedMs)) return true;

  return Date.now() - lastUsedMs >= CACHE_HIT_WRITE_MIN_INTERVAL_MS;
}

async function resolveRoute(
  origin: string,
  destination: string,
): Promise<RouteResolution> {
  try {
    logRouteDebug("provider_request", {
      origin,
      destination,
      provider: ROUTE_PROVIDER,
    });

    const response = await invokeEdgeFunction<RouteFunctionResponse>(
      "calculate-route",
      {
        origin,
        destination,
      },
    );

    if (
      typeof response?.distanceKm === "number" &&
      response.originCoords &&
      response.destCoords
    ) {
      const routePath = normalizeRoutePath(response);
      const routeSegments = normalizeRouteSegments(response, routePath);
      const result: RouteResult = {
        distanceKm: response.distanceKm,
        originCoords: response.originCoords,
        destCoords: response.destCoords,
        routePath,
        routeSegments,
      };
      rememberRoutePath(result);

      logRouteDebug("provider_success", {
        origin,
        destination,
        provider: ROUTE_PROVIDER,
        distanceKm: response.distanceKm,
        routePathPoints: routePath.length,
        routeSegments: routeSegments.length,
      });

      return {
        result,
        reason: null,
        originQueryUsed: response.originQueryUsed,
        destinationQueryUsed: response.destinationQueryUsed,
      };
    }

    logRouteDebug("provider_empty", {
      origin,
      destination,
      provider: ROUTE_PROVIDER,
      reason: response?.reason || "Não foi possível calcular a rota.",
    });

    return {
      result: null,
      reason: response?.reason || "Não foi possível calcular a rota.",
      originQueryUsed: response?.originQueryUsed,
      destinationQueryUsed: response?.destinationQueryUsed,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : JSON.stringify(error);

    logger.error("[routeApi] Falha ao chamar calculate-route", {
      origin,
      destination,
      error,
    });

    return {
      result: null,
      reason: mapRouteInvokeErrorToUserReason(
        errorMessage || "erro desconhecido",
      ),
    };
  }
}

export async function getRouteDistance(
  origin: string,
  destination: string,
): Promise<number | null> {
  const resolved = await resolveRoute(origin, destination);
  return resolved.result ? resolved.result.distanceKm : null;
}

export async function getRouteDistanceDiagnostic(
  origin: string,
  destination: string,
): Promise<RouteDistanceDiagnostic> {
  const resolved = await resolveRoute(origin, destination);
  return {
    distanceKm: resolved.result?.distanceKm ?? null,
    reason: resolved.reason,
    originQueryUsed: resolved.originQueryUsed,
    destinationQueryUsed: resolved.destinationQueryUsed,
    source: "provider",
  };
}

// O cache de rota é permanente por enquanto para privilegiar economia de chamadas e consistência offline.
// `forceRefresh` existe para revalidar manualmente uma rota específica sem reabrir a estratégia global.
// A telemetria de hit é limitada por intervalo para evitar writes excessivos a cada consulta repetida.
export async function getRouteDistanceDiagnosticWithCache(params: {
  origin: string;
  destination: string;
  userId: string;
  forceRefresh?: boolean;
}): Promise<RouteDistanceDiagnostic> {
  const originNormalized = normalizeRouteLabel(params.origin);
  const destinationNormalized = normalizeRouteLabel(params.destination);

  let cachedRoute: {
    id: string;
    distance_km: number | null;
    hit_count: number | null;
    last_used_at: string | null;
  } | null = null;

  if (!params.forceRefresh) {
    const { data, error: cacheLookupError } = await supabase
      .from("route_cache")
      .select("id, distance_km, hit_count, last_used_at")
      .eq("user_id", params.userId)
      .eq("origin_normalized", originNormalized)
      .eq("destination_normalized", destinationNormalized)
      .maybeSingle();

    cachedRoute = data;

    if (cacheLookupError) {
      logger.error("[routeApi] Falha no lookup do route_cache", {
        origin: params.origin,
        destination: params.destination,
        originNormalized,
        destinationNormalized,
        error: cacheLookupError,
      });
    }
  }

  if (
    cachedRoute &&
    typeof cachedRoute.distance_km === "number" &&
    cachedRoute.distance_km > 0
  ) {
    logRouteDebug("cache_hit", {
      origin: params.origin,
      destination: params.destination,
      originNormalized,
      destinationNormalized,
      distanceKm: cachedRoute.distance_km,
    });

    if (shouldUpdateCacheHitMetadata(cachedRoute.last_used_at)) {
      const nowIso = new Date().toISOString();
      const { error: cacheHitError } = await supabase
        .from("route_cache")
        .update({
          hit_count: (cachedRoute.hit_count || 0) + 1,
          last_used_at: nowIso,
        })
        .eq("id", cachedRoute.id);

      if (cacheHitError) {
        logger.error(
          "[routeApi] Falha ao atualizar hit_count do route_cache",
          {
            routeCacheId: cachedRoute.id,
            error: cacheHitError,
          },
        );
      }
    }

    return {
      distanceKm: cachedRoute.distance_km,
      reason: null,
      source: "cache",
    };
  }

  logRouteDebug("cache_miss", {
    origin: params.origin,
    destination: params.destination,
    originNormalized,
    destinationNormalized,
    forceRefresh: Boolean(params.forceRefresh),
  });

  const resolved = await resolveRoute(params.origin, params.destination);

  if (resolved.result) {
    const nowIso = new Date().toISOString();
    const { error: upsertError } = await supabase.from("route_cache").upsert(
      {
        user_id: params.userId,
        origin_label: params.origin,
        destination_label: params.destination,
        origin_normalized: originNormalized,
        destination_normalized: destinationNormalized,
        distance_km: resolved.result.distanceKm,
        origin_lat: resolved.result.originCoords.lat,
        origin_lon: resolved.result.originCoords.lon,
        destination_lat: resolved.result.destCoords.lat,
        destination_lon: resolved.result.destCoords.lon,
        provider: ROUTE_PROVIDER,
        last_verified_at: nowIso,
        last_used_at: nowIso,
      },
      { onConflict: "user_id,origin_normalized,destination_normalized" },
    );

    if (upsertError) {
      logger.error("[routeApi] Falha ao persistir route_cache", {
        origin: params.origin,
        destination: params.destination,
        forceRefresh: Boolean(params.forceRefresh),
        error: upsertError,
      });
    } else {
      logRouteDebug("cache_persisted", {
        origin: params.origin,
        destination: params.destination,
        originNormalized,
        destinationNormalized,
        distanceKm: resolved.result.distanceKm,
        provider: ROUTE_PROVIDER,
        forceRefresh: Boolean(params.forceRefresh),
      });
    }
  } else if (resolved.reason) {
    logRouteDebug("provider_failed_without_cache", {
      origin: params.origin,
      destination: params.destination,
      originNormalized,
      destinationNormalized,
      reason: resolved.reason,
    });
  }

  return {
    distanceKm: resolved.result?.distanceKm ?? null,
    reason: resolved.reason,
    originQueryUsed: resolved.originQueryUsed,
    destinationQueryUsed: resolved.destinationQueryUsed,
    source: "provider",
  };
}

export async function refreshRouteDistanceCache(params: {
  origin: string;
  destination: string;
  userId: string;
}): Promise<RouteDistanceDiagnostic> {
  return getRouteDistanceDiagnosticWithCache({
    ...params,
    forceRefresh: true,
  });
}

export async function getRouteInfo(
  origin: string,
  destination: string,
): Promise<RouteResult | null> {
  const resolved = await resolveRoute(origin, destination);
  return resolved.result;
}
