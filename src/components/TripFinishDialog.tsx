import { useApp } from "@/context/app-context";
import { FinishTripModal } from "@/components/FinishTripModal";
import { getCurrentFreight } from "@/lib/freightStatus";
import { getTripMaxRealKm } from "@/context/mutations/helpers";
import type { Trip } from "@/types";

interface Props {
  trip: Trip;
  onClose: () => void;
}

export function TripFinishDialog({ trip, onClose }: Readonly<Props>) {
  const { data, finishTrip } = useApp();
  const liveTrip = data.trips.find((item) => item.id === trip.id);
  const current = liveTrip ?? trip;
  const vehicle = data.vehicles.find((item) => item.id === current.vehicleId);
  const activeFreight = getCurrentFreight(current);

  return (
    <FinishTripModal
      open
      onClose={onClose}
      minKm={getTripMaxRealKm(current, vehicle?.currentKm || 0)}
      activeFreight={activeFreight ? { origin: activeFreight.origin, destination: activeFreight.destination } : null}
      pendingFreights={current.freights.filter((item) => item.status === "planned")
        .map(({ id, origin, destination }) => ({ id, origin, destination }))}
      onConfirm={async ({ km, allowPendingPlanned }) => {
        if (liveTrip?.status === "finished") return "already_finished";
        if (!liveTrip) return false;
        const result = await finishTrip(trip.id, { arrivalKm: km, allowPendingPlanned });
        if (result.odometerUnconfirmed) return "odometer_unconfirmed";
        if (result.alreadyFinished) return "already_finished" as const;
        if (result.validationMessage) return { validationMessage: result.validationMessage };
        if (result.blocked) return false;
        onClose();
      }}
    />
  );
}
