import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  buildRateLimitMessage,
  checkEdgeFunctionRateLimit,
  type RateLimitRpcClient,
} from "../_shared/rateLimit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/**
 * Aplica a quota diária desta função antes de qualquer chamada ao TomTom.
 * Retorna a resposta 429 quando o limite estoura, ou `null` quando a
 * chamada pode seguir (incluindo fail-open se a checagem falhar).
 */
async function enforceRateLimit(req: Request): Promise<Response | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error("[calculate-route] rate_limit_env_missing");
    return null;
  }

  const authHeader = req.headers.get("Authorization");
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: authHeader ? { Authorization: authHeader } : {} },
  });

  let userId: string | null = null;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userId = user?.id ?? null;
  } catch (error) {
    // Sem usuário identificável a chamada cai no balde compartilhado
    // anônimo (bem mais restrito); nunca trava o fluxo por aqui.
    console.error("[calculate-route] rate_limit_get_user_failed", { error });
  }

  const rpcClient: RateLimitRpcClient = {
    rpc: async (fn, args) => {
      const { data, error } = await supabase.rpc(fn, args);
      return { data, error };
    },
  };

  const check = await checkEdgeFunctionRateLimit(
    rpcClient,
    "calculate-route",
    userId,
  );
  if (check.allowed) return null;

  return jsonResponse(
    {
      distanceKm: null,
      originCoords: null,
      destCoords: null,
      routePath: [],
      routeSegments: [],
      reason: buildRateLimitMessage("calculate-route", check.limit),
      reasonCode: "rate_limit_exceeded",
    } satisfies RouteFunctionPayload,
    429,
  );
}

const TOMTOM_SEARCH_URL = "https://api.tomtom.com/search/2/geocode";
const TOMTOM_ROUTING_URL = "https://api.tomtom.com/routing/1/calculateRoute";

interface Coordinates {
  lat: number;
  lon: number;
}

interface RouteSegment {
  startPointIndex: number;
  endPointIndex: number;
  roadNames: string[];
  roadNumbers: string[];
  roadNumbersNormalized: string[];
  source: "importantRoadStretch" | "guidance";
}

interface TomTomRoutePoint {
  latitude?: unknown;
  longitude?: unknown;
  lat?: unknown;
  lon?: unknown;
  lng?: unknown;
}

interface GeocodeDiagnostic {
  coords: Coordinates | null;
  reason: string | null;
  reasonCode?: string;
  queryUsed?: string;
}

interface RouteFunctionPayload {
  distanceKm: number | null;
  originCoords: Coordinates | null;
  destCoords: Coordinates | null;
  routePath: Coordinates[];
  routeSegments: RouteSegment[];
  reason: string | null;
  reasonCode?: string | null;
  originQueryUsed?: string;
  destinationQueryUsed?: string;
}

function normalizeLocation(value: string): string {
  const normalized = value
    .trim()
    .replace(/\s+-\s+/g, ", ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/,+$/g, "");

  if (!normalized) return "";
  if (/\b(brasil|brazil)\b/i.test(normalized)) return normalized;

  return `${normalized}, Brazil`;
}

function normalizeText(value: unknown): string {
  return typeof value === "string"
    ? value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim()
    : "";
}

function normalizeRoadNumber(value: unknown): string | null {
  const text = normalizeText(value).toUpperCase();
  const match = text.match(/\b([A-Z]{2,3})[-\s]?(\d{2,3})\b/);
  return match ? `${match[1]}-${match[2]}` : null;
}

function uniqueStrings(values: unknown[]): string[] {
  return [...new Set(values.filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => value.trim()))];
}

function extractRoadNumbersFromText(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const matches = value.match(/\b[A-Z]{2,3}[-\s]?\d{2,3}\b/gi) ?? [];
  return [...new Set(matches.map(normalizeRoadNumber).filter((road): road is string => Boolean(road)))];
}

function collectStringValues(value: unknown, depth = 0): string[] {
  if (depth > 4) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((item) => collectStringValues(item, depth + 1));
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap((item) => collectStringValues(item, depth + 1));
  }

  return [];
}

function extractKnownRoadNameValues(sectionRecord: Record<string, unknown>): string[] {
  return uniqueStrings([
    ...collectStringValues(sectionRecord.streetName),
    ...collectStringValues(sectionRecord.streetNames),
    ...collectStringValues(sectionRecord.roadName),
    ...collectStringValues(sectionRecord.roadNames),
    ...collectStringValues(sectionRecord.name),
  ]).filter((value) => {
    const normalized = normalizeText(value);
    return normalized !== "car" && normalized !== "importantroadstretch" && !/^\d+$/.test(value);
  });
}

function extractKnownRoadNumberValues(sectionRecord: Record<string, unknown>): string[] {
  return uniqueStrings([
    ...collectStringValues(sectionRecord.roadNumber),
    ...collectStringValues(sectionRecord.roadNumbers),
    ...collectStringValues(sectionRecord.routeNumber),
    ...collectStringValues(sectionRecord.routeNumbers),
    ...extractKnownRoadNameValues(sectionRecord),
  ]);
}

function buildLocationCandidates(raw: string): string[] {
  const normalized = normalizeLocation(raw);
  const [city = "", uf = ""] = normalized
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const candidates = [
    normalized,
    city && uf ? `${city}, ${uf}` : "",
    city,
    raw.trim(),
  ].filter(Boolean);

  return [...new Set(candidates)];
}

function normalizeRoutePoint(point: TomTomRoutePoint): Coordinates | null {
  const lat = typeof point.latitude === "number" ? point.latitude : point.lat;
  const lon =
    typeof point.longitude === "number"
      ? point.longitude
      : typeof point.lon === "number"
        ? point.lon
        : point.lng;

  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  return { lat, lon };
}

function areSameCoordinates(a: Coordinates, b: Coordinates): boolean {
  return Math.abs(a.lat - b.lat) < 0.000001 && Math.abs(a.lon - b.lon) < 0.000001;
}

function dedupeSequentialCoordinates(points: Coordinates[]): Coordinates[] {
  const deduped: Coordinates[] = [];

  for (const point of points) {
    const previous = deduped[deduped.length - 1];
    if (!previous || !areSameCoordinates(previous, point)) {
      deduped.push(point);
    }
  }

  return deduped;
}

function extractRoutePath(route: unknown): Coordinates[] {
  const legs = Array.isArray((route as { legs?: unknown }).legs)
    ? ((route as { legs: unknown[] }).legs)
    : [];

  const points = legs.flatMap((leg) => {
    const legPoints = (leg as { points?: unknown }).points;
    if (!Array.isArray(legPoints)) return [];
    return legPoints
      .map((point) => normalizeRoutePoint(point as TomTomRoutePoint))
      .filter((point): point is Coordinates => Boolean(point));
  });

  return dedupeSequentialCoordinates(points);
}

function getSectionPointIndex(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function extractRoadSegmentFromSection(section: unknown, routePathLength: number): RouteSegment | null {
  const sectionRecord = section as Record<string, unknown>;
  const sectionType = normalizeText(sectionRecord.sectionType);
  if (sectionType && sectionType !== "importantroadstretch") return null;

  const startPointIndex = getSectionPointIndex(sectionRecord.startPointIndex, -1);
  const endPointIndex = getSectionPointIndex(sectionRecord.endPointIndex, -1);
  if (startPointIndex < 0 || endPointIndex <= startPointIndex || endPointIndex >= routePathLength) return null;

  const roadNames = extractKnownRoadNameValues(sectionRecord);
  const roadNumbersNormalized = [...new Set(
    extractKnownRoadNumberValues(sectionRecord).flatMap(extractRoadNumbersFromText),
  )];
  const roadNumbers = roadNumbersNormalized;

  if (roadNames.length === 0 && roadNumbersNormalized.length === 0) return null;

  return {
    startPointIndex,
    endPointIndex,
    roadNames,
    roadNumbers,
    roadNumbersNormalized,
    source: "importantRoadStretch",
  };
}

function extractRouteSegments(route: unknown, routePath: Coordinates[]): RouteSegment[] {
  if (routePath.length < 2) return [];

  const sections = Array.isArray((route as { sections?: unknown }).sections)
    ? ((route as { sections: unknown[] }).sections)
    : [];

  return sections
    .map((section) => extractRoadSegmentFromSection(section, routePath.length))
    .filter((segment): segment is RouteSegment => Boolean(segment));
}

async function geocodeLocation(
  cityName: string,
  apiKey: string,
): Promise<GeocodeDiagnostic> {
  const candidates = buildLocationCandidates(cityName);
  let lastReason = "Localização não encontrada na geocodificação.";

  for (const candidate of candidates) {
    const query = normalizeLocation(candidate);

    try {
      const response = await fetch(
        `${TOMTOM_SEARCH_URL}/${encodeURIComponent(query)}.json?key=${encodeURIComponent(apiKey)}&limit=1&countrySet=BR&language=pt-BR`,
      );

      if (!response.ok) {
        console.error("[calculate-route] geocode_http_error", {
          query,
          status: response.status,
        });
        lastReason = "Origem ou destino não foram reconhecidos com clareza.";
        continue;
      }

      const data = await response.json();
      const position = data?.results?.[0]?.position;

      if (
        position &&
        typeof position.lat === "number" &&
        typeof position.lon === "number"
      ) {
        return {
          coords: { lat: position.lat, lon: position.lon },
          reason: null,
          queryUsed: query,
        };
      }

      lastReason = "Origem ou destino não foram reconhecidos com clareza.";
    } catch (error) {
      console.error("[calculate-route] geocode_fetch_error", { query, error });
      lastReason = "Não deu para consultar a rota agora.";
    }
  }

  return { coords: null, reason: lastReason };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse(
      {
        distanceKm: null,
        originCoords: null,
        destCoords: null,
        routePath: [],
        routeSegments: [],
        reason: "Método não permitido para cálculo de rota.",
        reasonCode: "method_not_allowed",
      },
      405,
    );
  }

  const TOMTOM_API_KEY = Deno.env.get("TOMTOM_API_KEY");
  if (!TOMTOM_API_KEY) {
    console.error("[calculate-route] missing_tomtom_api_key");
    return jsonResponse(
      {
        distanceKm: null,
        originCoords: null,
        destCoords: null,
        routePath: [],
        routeSegments: [],
        reason: "Serviço de rota indisponível no momento.",
        reasonCode: "missing_api_key",
      } satisfies RouteFunctionPayload,
      200,
    );
  }

  let payload: { origin?: unknown; destination?: unknown } = {};

  try {
    payload = await req.json();
  } catch (error) {
    console.error("[calculate-route] invalid_json_body", { error });
    return jsonResponse(
      {
        distanceKm: null,
        originCoords: null,
        destCoords: null,
        routePath: [],
        routeSegments: [],
        reason: "Origem e destino não foram enviados corretamente.",
        reasonCode: "invalid_json_body",
      } satisfies RouteFunctionPayload,
      200,
    );
  }

  const origin =
    typeof payload.origin === "string" ? payload.origin.trim() : "";
  const destination =
    typeof payload.destination === "string" ? payload.destination.trim() : "";

  if (!origin || !destination) {
    console.error("[calculate-route] invalid_route_payload", { payload });
    return jsonResponse(
      {
        distanceKm: null,
        originCoords: null,
        destCoords: null,
        routePath: [],
        routeSegments: [],
        reason:
          "Origem e destino precisam ser informados para calcular a rota.",
        reasonCode: "invalid_payload",
      } satisfies RouteFunctionPayload,
      200,
    );
  }

  // Quota provisória (ver `../_shared/rateLimit.ts`): barra o abuso da anon
  // key antes de gastar TomTom. Fail-open: se a checagem falhar, o fluxo
  // normal continua.
  const rateLimitResponse = await enforceRateLimit(req);
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const originGeo = await geocodeLocation(origin, TOMTOM_API_KEY);
    await new Promise((r) => setTimeout(r, 250));
    const destinationGeo = await geocodeLocation(destination, TOMTOM_API_KEY);

    if (!originGeo.coords || !destinationGeo.coords) {
      return jsonResponse(
        {
          distanceKm: null,
          originCoords: originGeo.coords,
          destCoords: destinationGeo.coords,
          routePath: [],
          routeSegments: [],
          reason:
            originGeo.reason ||
            destinationGeo.reason ||
            "Origem ou destino não foram reconhecidos com clareza.",
          reasonCode:
            originGeo.reasonCode ||
            destinationGeo.reasonCode ||
            "geocode_not_found",
          originQueryUsed: originGeo.queryUsed,
          destinationQueryUsed: destinationGeo.queryUsed,
        } satisfies RouteFunctionPayload,
        200,
      );
    }

    const routeResponse = await fetch(
      `${TOMTOM_ROUTING_URL}/${originGeo.coords.lat},${originGeo.coords.lon}:${destinationGeo.coords.lat},${destinationGeo.coords.lon}/json?key=${encodeURIComponent(TOMTOM_API_KEY)}&routeType=fastest&traffic=false&sectionType=importantRoadStretch`,
    );

    if (!routeResponse.ok) {
      console.error("[calculate-route] routing_http_error", {
        status: routeResponse.status,
        origin,
        destination,
        originQueryUsed: originGeo.queryUsed,
        destinationQueryUsed: destinationGeo.queryUsed,
      });

      return jsonResponse(
        {
          distanceKm: null,
          originCoords: originGeo.coords,
          destCoords: destinationGeo.coords,
          routePath: [],
          routeSegments: [],
          reason: "Não deu para calcular a rota deste trecho agora.",
          reasonCode: "routing_http_error",
          originQueryUsed: originGeo.queryUsed,
          destinationQueryUsed: destinationGeo.queryUsed,
        } satisfies RouteFunctionPayload,
        200,
      );
    }

    const routeData = await routeResponse.json();
    const route = routeData?.routes?.[0];
    const routeLengthMeters = route?.summary?.lengthInMeters;

    if (typeof routeLengthMeters !== "number") {
      console.error("[calculate-route] routing_without_valid_route", {
        origin,
        destination,
        routeData,
      });

      return jsonResponse(
        {
          distanceKm: null,
          originCoords: originGeo.coords,
          destCoords: destinationGeo.coords,
          routePath: [],
          routeSegments: [],
          reason: "Ainda não conseguimos estimar a distância deste trecho.",
          reasonCode: "routing_without_valid_route",
          originQueryUsed: originGeo.queryUsed,
          destinationQueryUsed: destinationGeo.queryUsed,
        } satisfies RouteFunctionPayload,
        200,
      );
    }

    const routePath = extractRoutePath(route);
    const routeSegments = extractRouteSegments(route, routePath);

    return jsonResponse(
      {
        distanceKm: Math.round(routeLengthMeters / 1000),
        originCoords: originGeo.coords,
        destCoords: destinationGeo.coords,
        routePath: routePath.length > 1 ? routePath : [],
        routeSegments,
        reason: null,
        reasonCode: null,
        originQueryUsed: originGeo.queryUsed,
        destinationQueryUsed: destinationGeo.queryUsed,
      } satisfies RouteFunctionPayload,
      200,
    );
  } catch (error: unknown) {
    console.error("[calculate-route] unexpected_error", {
      origin,
      destination,
      error,
    });

    return jsonResponse(
      {
        distanceKm: null,
        originCoords: null,
        destCoords: null,
        routePath: [],
        routeSegments: [],
        reason: "Não deu para calcular a rota agora.",
        reasonCode: "unexpected_error",
      } satisfies RouteFunctionPayload,
      200,
    );
  }
});
