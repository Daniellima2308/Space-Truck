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
};

const TOLLGURU_API_URL = "https://apis.tollguru.com/toll/v2/origin-destination-waypoints";

/**
 * Aplica a quota diária desta função antes de qualquer chamada ao TollGuru.
 * Retorna a resposta 429 quando o limite estoura, ou `null` quando a
 * chamada pode seguir (incluindo fail-open se a checagem falhar).
 */
async function enforceRateLimit(req: Request): Promise<Response | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error("[calculate-toll] rate_limit_env_missing");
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
    console.error("[calculate-toll] rate_limit_get_user_failed", { error });
  }

  const rpcClient: RateLimitRpcClient = {
    rpc: async (fn, args) => {
      const { data, error } = await supabase.rpc(fn, args);
      return { data, error };
    },
  };

  const check = await checkEdgeFunctionRateLimit(
    rpcClient,
    "calculate-toll",
    userId,
  );
  if (check.allowed) return null;

  return new Response(
    JSON.stringify({
      error: buildRateLimitMessage("calculate-toll", check.limit),
      reasonCode: "rate_limit_exceeded",
    }),
    {
      status: 429,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    },
  );
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const TOLLGURU_API_KEY = Deno.env.get("TOLLGURU_API_KEY");
    if (!TOLLGURU_API_KEY) {
      throw new Error("TOLLGURU_API_KEY is not configured");
    }

    const { originLat, originLng, destLat, destLng, axles } = await req.json();

    if (!originLat || !originLng || !destLat || !destLng) {
      return new Response(
        JSON.stringify({ error: "Missing coordinates" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Quota provisória (ver `../_shared/rateLimit.ts`): barra o abuso da anon
    // key antes de gastar TollGuru. Fail-open: se a checagem falhar, o fluxo
    // normal continua.
    const rateLimitResponse = await enforceRateLimit(req);
    if (rateLimitResponse) return rateLimitResponse;

    // Map axle count to TollGuru vehicle type
    const vehicleType = getVehicleType(axles || 3);

    const payload = {
      from: { lat: originLat, lng: originLng },
      to: { lat: destLat, lng: destLng },
      vehicleType,
      departure_time: new Date().toISOString(),
    };

    const response = await fetch(TOLLGURU_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": TOLLGURU_API_KEY,
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(`TollGuru API error [${response.status}]: ${JSON.stringify(data)}`);
    }

    // Extract toll cost from cheapest route
    const routes = data?.routes || data?.route || [];
    const routeList = Array.isArray(routes) ? routes : [routes];
    
    let tollCost = 0;
    if (routeList.length > 0) {
      const route = routeList[0];
      // TollGuru returns costs in summary.hasTolls and costs.tag/cash/etc
      const costs = route?.costs || route?.summary?.costs || {};
      // Prefer cash price, then tag, then minimumTollCost
      tollCost = costs.cash ?? costs.tag ?? costs.minimumTollCost ?? route?.summary?.hasTolls?.minimumTollCost ?? 0;
      
      // If toll info is in a different structure
      if (tollCost === 0 && route?.tolls) {
        tollCost = route.tolls.reduce((sum: number, t: { cashCost?: number; tagCost?: number }) => sum + (t.cashCost ?? t.tagCost ?? 0), 0);
      }
    }

    return new Response(
      JSON.stringify({ tollCost: Math.round(tollCost * 100) / 100 }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    console.error("Error calculating toll:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

function getVehicleType(axles: number): string {
  // TollGuru vehicle types for trucks
  switch (axles) {
    case 2: return "2AxlesTruck";
    case 3: return "3AxlesTruck";
    case 4: return "4AxlesTruck";
    case 5: return "5AxlesTruck";
    case 6: return "6AxlesTruck";
    case 7: return "7AxlesTruck";
    case 9: return "9AxlesTruck";
    default: return "3AxlesTruck";
  }
}
