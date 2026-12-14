import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Clock,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  WifiOff
} from "lucide-react";
import { fetchSafeDropVenues } from "../services/api";
import { buildGoogleMapsEmbedUrl } from "../services/googleMaps";
import { GlassCard, GoldButton, SkeletonLoader, StatusPill, useToast } from "./ui/index.js";

const TYPE_FILTERS = [
  { id: "all", label: "All" },
  { id: "metro", label: "Metro" },
  { id: "railway", label: "Railway" },
  { id: "airport", label: "Airport" },
  { id: "college", label: "College" },
  { id: "mall", label: "Mall" }
];

function normalizeType(venueType = "") {
  const value = String(venueType).toLowerCase();
  if (value === "campus" || value === "university") return "college";
  return value;
}

export default function SafeDropMap({ onSelectVenue }) {
  const toast = useToast();
  const [venues, setVenues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [selectedId, setSelectedId] = useState("");

  const loadVenues = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchSafeDropVenues();
      setVenues(Array.isArray(data) ? data : []);
    } catch (err) {
      setVenues([]);
      setError(err?.detail || "Unable to load Safe-Drop locations. Check your connection and retry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVenues();
  }, [loadVenues]);

  const cities = useMemo(() => {
    const unique = new Set();
    for (const v of venues) {
      if (v.city) unique.add(v.city);
    }
    return ["all", ...Array.from(unique)];
  }, [venues]);

  const filteredVenues = useMemo(() => {
    return venues.filter((v) => {
      const matchesType =
        typeFilter === "all" || normalizeType(v.venue_type) === typeFilter;
      const matchesCity = cityFilter === "all" || v.city === cityFilter;
      return matchesType && matchesCity;
    });
  }, [venues, typeFilter, cityFilter]);

  const mappableVenues = useMemo(
    () => filteredVenues.filter((v) => Number.isFinite(Number(v.lat)) && Number.isFinite(Number(v.lng))),
    [filteredVenues]
  );

  const selectedVenue = useMemo(
    () => filteredVenues.find((v) => v.id === selectedId) || null,
    [filteredVenues, selectedId]
  );

  const handleSelectMeetup = (venue) => {
    setSelectedId(venue.id);
    if (onSelectVenue) {
      onSelectVenue(venue);
    }
    toast.success(
      "Safe-Drop Meetup Selected",
      `${venue.name}${venue.city ? ` (${venue.city})` : ""} set as your safe pickup point.`
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Filters */}
      <GlassCard variant="elevated" padding="md" className="space-y-4 rounded-2xl p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-bold tracking-tight text-[var(--text-primary)]">
                Verified Safe-Drop Locations
              </h2>
              <StatusPill tone="emerald" dot pulse size="xs">
                {filteredVenues.length} Active
              </StatusPill>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Meet safely inside staffed, CCTV-monitored desks at metro stations, railway terminals, airports,
              colleges, and malls.
            </p>
          </div>
          <GoldButton
            variant="outline"
            size="sm"
            onClick={loadVenues}
            loading={loading}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Refresh Map
          </GoldButton>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {TYPE_FILTERS.map((item) => {
            const active = typeFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTypeFilter(item.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[var(--accent-primary)] text-[var(--text-inverse)]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {item.label}
              </button>
            );
          })}

          {cities.length > 2 && (
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              {cities.map((city) => {
                const active = cityFilter === city;
                return (
                  <button
                    key={city}
                    type="button"
                    onClick={() => setCityFilter(city)}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                      active
                        ? "border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]"
                        : "border border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {city === "all" ? "All Cities" : city}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </GlassCard>

      {/* Map + Directory Split */}
      {loading ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <SkeletonLoader variant="card" count={1} className="h-[420px] lg:col-span-2" />
          <SkeletonLoader variant="card" count={2} />
        </div>
      ) : error ? (
        <GlassCard variant="subtle" padding="lg" className="rounded-2xl p-6 text-center">
          <WifiOff className="mx-auto h-9 w-9 text-[var(--accent-gold)]" />
          <h3 className="mt-3 font-display text-sm font-bold text-[var(--text-primary)]">
            Safe-Drop Map Unavailable
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[var(--text-secondary)]">{error}</p>
          <GoldButton
            variant="primary"
            size="sm"
            onClick={loadVenues}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            className="mt-4"
          >
            Retry Loading Venues
          </GoldButton>
        </GlassCard>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Permanent Default Google Maps Embed (<iframe>) */}
          <GlassCard variant="default" padding="none" className="relative overflow-hidden rounded-2xl lg:col-span-2">
            <div className="h-[420px] w-full bg-[var(--bg-surface-2)]">
              <iframe
                title="FYNDER Safe-Drop Google Map"
                src={buildGoogleMapsEmbedUrl({
                  query: selectedVenue ? `${selectedVenue.name}, ${selectedVenue.city || ""}` : undefined,
                  lat: selectedVenue?.lat ?? mappableVenues[0]?.lat ?? 13.0827,
                  lng: selectedVenue?.lng ?? mappableVenues[0]?.lng ?? 80.2707,
                  zoom: selectedVenue ? 15 : 11
                })}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                className="h-full w-full border-0"
                allowFullScreen
              />
            </div>
          </GlassCard>

          {/* Venue Cards List */}
          <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
            {filteredVenues.length === 0 ? (
              <GlassCard variant="subtle" padding="md" className="rounded-2xl p-5 text-center text-xs text-[var(--text-secondary)]">
                No Safe-Drop locations match the current filters.
              </GlassCard>
            ) : (
              filteredVenues.map((venue) => {
                const isSelected = venue.id === selectedId;
                return (
                  <GlassCard
                    key={venue.id}
                    variant={isSelected ? "emerald" : "default"}
                    padding="md"
                    interactive
                    className={`cursor-pointer space-y-2.5 rounded-2xl p-4 ${
                      isSelected ? "ring-1 ring-[var(--accent-gold)]" : ""
                    }`}
                    onClick={() => setSelectedId(venue.id)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-xs font-bold text-[var(--text-primary)]">
                          {venue.name}
                        </h3>
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                          <MapPin className="h-3 w-3 shrink-0 text-[var(--accent-emerald)]" />
                          <span className="truncate">{venue.city || "Verified Location"}</span>
                        </div>
                      </div>
                      <StatusPill tone={isSelected ? "gold" : "emerald"} size="xs">
                        {normalizeType(venue.venue_type)}
                      </StatusPill>
                    </div>

                    {venue.address && (
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {venue.address}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                        <Clock className="h-3 w-3 text-[var(--accent-gold)]" />
                        {venue.operating_hours || "06:00 - 22:00"}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectMeetup(venue);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-emerald)] transition hover:brightness-95"
                      >
                        <Navigation className="h-3 w-3" />
                        Select Meetup
                      </button>
                    </div>
                  </GlassCard>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Safe Pickup Guarantee Note */}
      <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-4 py-3 text-xs text-[var(--text-secondary)]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-emerald)]" />
        <span>
          All Safe-Drop desks support protected pickup handovers and custody receipts. Personal home addresses are
          never shared.
        </span>
      </div>
    </div>
  );
}
