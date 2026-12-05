import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { useLocation as useRouterLocation } from "react-router-dom";
import { customerApi } from "../services/customerApi";
import { hasValidStoredAuthToken } from "@core/utils/authStorage";
import { getJSON, setJSON, remove, STORAGE_KEYS } from "@core/utils/storage";
import { useAuth } from "@core/context/AuthContext";

const LocationContext = createContext(undefined);
const STORAGE_KEY = STORAGE_KEYS.LOCATION;
// 30 days — refresh the cached coordinates if a user comes back to a stale tab
// after roughly a month so we don't keep serving locations from a previous
// address indefinitely.
const LOCATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Pages that must open without asking for location (Privacy Policy and the
// public Support page). Customer pages are served at /x and /user/x.
export function isLocationFreePath(pathname = "") {
  const path = String(pathname).replace(/^\/user(?=\/|$)/, "") || "/";
  return path === "/privacy" || path.startsWith("/privacy/") ||
    path === "/support" || path.startsWith("/support/");
}

// Accounts flagged with `useFixedLocation` (test/demo accounts, set in the DB)
// never use live location: the app always uses their first saved address.
const FIXED_LOCATION_KEY = "customer_fixed_location";

function readFixedLocation() {
  if (!hasValidStoredAuthToken("auth_customer")) return null;
  const loc = getJSON(FIXED_LOCATION_KEY, null);
  return loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude) ? loc : null;
}

function fixedLocationFromProfile(profile) {
  if (!profile?.useFixedLocation) return null;
  const addr = (Array.isArray(profile.addresses) ? profile.addresses : []).find(
    (a) => Number.isFinite(a?.location?.lat) && Number.isFinite(a?.location?.lng),
  );
  if (!addr) return null;
  return {
    name: addr.fullAddress || addr.formattedAddress || "",
    time: "12-15 mins",
    city: addr.city || "",
    state: addr.state || "",
    pincode: addr.pincode || "",
    latitude: addr.location.lat,
    longitude: addr.location.lng,
  };
}

export const LocationProvider = ({ children }) => {
  // Default location (used until we can resolve a better one)
  const [currentLocation, setCurrentLocation] = useState({
    name: "214, Rajshri Palace Colony, Pipliyahana, Indore, Madhya Pradesh 452018, India",
    time: "12-15 mins",
    city: "Indore",
    state: "Madhya Pradesh",
    pincode: "452018",
    latitude: 22.711140989838025,
    longitude: 75.9001552518043,
  });

  // Address list for drawer UI – will be hydrated from profile API.
  const [savedAddresses, setSavedAddresses] = useState([]);

  // Track if user has explicitly provided or allowed location
  const [hasSetLocation, setHasSetLocation] = useState(() => {
    const parsed = getJSON(STORAGE_KEY, null);
    return !!(parsed && (parsed.address || parsed.name));
  });

  const [isFetchingLocation, setIsFetchingLocation] = useState(false);
  const [locationError, setLocationError] = useState(null);

  // Fixed location for flagged accounts (null for everyone else)
  const fixedLocationRef = useRef(readFixedLocation());
  const [isFixedLocation, setIsFixedLocation] = useState(() => !!fixedLocationRef.current);
  const { token: authToken } = useAuth();
  const onLocationFreePage = isLocationFreePath(useRouterLocation().pathname);
  const autoLocationDoneRef = useRef(false);

  // Update the current location.
  // By default this does NOT change saved addresses; only explicit
  // address actions should touch the saved list.
  const updateLocation = (
    newLoc,
    { persist = true, updateSavedHome = false, isFallback = false } = {},
  ) => {
    setCurrentLocation(newLoc);
    if (!isFallback) {
      setHasSetLocation(true);
    }

    if (updateSavedHome) {
      setSavedAddresses((prev) =>
        prev.map((addr) =>
          addr.label === "Home" ? { ...addr, address: newLoc.name } : addr,
        ),
      );
    }

    if (persist) {
      const payload = {
        address: newLoc.name,
        city: newLoc.city,
        state: newLoc.state,
        pincode: newLoc.pincode,
        latitude: newLoc.latitude,
        longitude: newLoc.longitude,
        // Internal app properties
        time: newLoc.time,
      };
      setJSON(STORAGE_KEY, payload, { ttlMs: LOCATION_TTL_MS });
    }
  };

  const addAddress = (newAddress) => {
    setSavedAddresses((prev) => [
      ...prev,
      {
        id: Date.now().toString(),
        label: newAddress.label || "Other",
        address: newAddress.address,
        phone: newAddress.phone || "N/A",
        isCurrent: false,
      },
    ]);
  };

  // Resolve location once using browser geolocation + Google Maps Geocoding.
  // Must be called directly from a user gesture (click/tap) for the browser to show the permission prompt.
  const fetchAndCacheLocation = () =>
    new Promise((resolve) => {
      // Fixed-location accounts: never ask for live location
      if (fixedLocationRef.current) {
        updateLocation(fixedLocationRef.current, { persist: true });
        resolve({ ok: true, location: fixedLocationRef.current });
        return;
      }
      if (
        typeof window === "undefined" ||
        !("navigator" in window) ||
        !navigator.geolocation
      ) {
        resolve({
          ok: false,
          error: "Geolocation is not supported on this device",
        });
        return;
      }

      setIsFetchingLocation(true);
      setLocationError(null);

      const fallbackFromCoords = (latitude, longitude) => ({
        name: `Lat ${Number(latitude).toFixed(5)}, Lng ${Number(longitude).toFixed(5)}`,
        time: "12-15 mins",
        city: currentLocation?.city || "Indore",
        state: currentLocation?.state || "Madhya Pradesh",
        pincode: currentLocation?.pincode || "452018",
        latitude,
        longitude,
      });

      const handleLocationSuccess = async (latitude, longitude) => {
        try {
          // Always succeed with coordinates (needed for delivery fee calculation),
          // even if reverse geocoding fails (key missing / quota / restrictions).
          let liveLocation = fallbackFromCoords(latitude, longitude);

          const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

          if (apiKey) {
            const params = new URLSearchParams({
              latlng: `${latitude},${longitude}`,
              key: apiKey,
            });

            const response = await fetch(
              `https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`,
            );

            if (!response.ok) {
              throw new Error("Failed to fetch address from Google Maps");
            }

            const data = await response.json();

            // Handle Google Geocoding API error responses
            if (data.status === "REQUEST_DENIED") {
              const msg =
                data.error_message ||
                "Geocoding API rejected (check API key restrictions)";
              throw new Error(msg);
            }
            if (data.status === "OVER_QUERY_LIMIT") {
              throw new Error("Geocoding API quota exceeded");
            }
            if (!data.results || data.results.length === 0) {
              throw new Error(
                data.error_message || "No address found for current location",
              );
            }

            const components = data.results[0].address_components || [];

            const getComponent = (types) =>
              components.find((c) => types.every((t) => c.types.includes(t)))
                ?.long_name;

            // Build address from components to match: "214, Rajshri Palace Colony, Pipliyahana, Indore, Madhya Pradesh 452018, India"
            const premise = getComponent(["premise"]);
            const neighborhood = getComponent(["neighborhood"]);
            const sublocality = getComponent([
              "sublocality_level_1",
              "sublocality",
            ]);
            const locality = getComponent(["locality"]);
            const state = getComponent(["administrative_area_level_1"]);
            const pincode = getComponent(["postal_code"]);
            const country = getComponent(["country"]);

            const displayParts = [];
            if (premise) displayParts.push(premise);
            if (neighborhood) displayParts.push(neighborhood);
            if (sublocality && sublocality !== neighborhood)
              displayParts.push(sublocality);
            if (locality) displayParts.push(locality);

            let statePincode = "";
            if (state) statePincode += state;
            if (pincode) statePincode += (statePincode ? " " : "") + pincode;
            if (statePincode) displayParts.push(statePincode);

            if (country) displayParts.push(country);

            const friendlyName =
              displayParts.join(", ") || data.results[0].formatted_address;

            liveLocation = {
              name: friendlyName,
              time: "12-15 mins",
              city: locality || liveLocation.city,
              state: state || liveLocation.state,
              pincode: pincode || liveLocation.pincode,
              latitude: latitude,
              longitude: longitude,
            };
          }

          updateLocation(liveLocation, {
            persist: true,
            updateSavedHome: false,
            isFallback: false,
          });
          resolve({ ok: true, location: liveLocation });
        } catch (err) {
          const loc = fallbackFromCoords(latitude, longitude);
          updateLocation(loc, { persist: true, updateSavedHome: false, isFallback: true });
          resolve({
            ok: true,
            location: loc,
            warning: err?.message || "Unable to fetch address",
          });
        } finally {
          setIsFetchingLocation(false);
        }
      };

      const handleLocationError = (error) => {
        const message = typeof error === 'string' ? error : (error.message || "Location permission denied");
        setLocationError(message);
        setIsFetchingLocation(false);
        resolve({ ok: false, error: message });
      };

      // Native Flutter Bridge
      if (window.Flutter) {
        import("../../../lib/appZetoBridge").then(async (m) => {
          const AppZetoBridge = m.default;
          const coords = await AppZetoBridge.getLocation();
          if (coords && coords.lat && coords.lng) {
            handleLocationSuccess(coords.lat, coords.lng);
          } else {
            handleLocationError("Native location failed");
          }
        }).catch(() => handleLocationError("Bridge not found"));
        return;
      }

      // Standard Browser Geolocation
      navigator.geolocation.getCurrentPosition(
        (position) => handleLocationSuccess(position.coords.latitude, position.coords.longitude),
        handleLocationError,
        {
          enableHighAccuracy: true,
          timeout: 20000,
          maximumAge: 0,
        },
      );
    });

  const refreshAddresses = useCallback(async () => {
    // Skip if user is not logged in – getProfile would 401 and trigger axios reload loop
    if (!hasValidStoredAuthToken("auth_customer")) return;
    try {
      const { data } = await customerApi.getProfile();
      const profile = data?.result ?? data?.data ?? data;
      const raw = Array.isArray(profile?.addresses) ? profile.addresses : [];

      // Apply / clear the fixed location for flagged accounts
      const fixed = fixedLocationFromProfile(profile);
      fixedLocationRef.current = fixed;
      setIsFixedLocation(!!fixed);
      if (fixed) {
        setJSON(FIXED_LOCATION_KEY, fixed);
        updateLocation(fixed, { persist: true });
      } else {
        remove(FIXED_LOCATION_KEY);
      }
      setSavedAddresses(
        raw.map((addr, idx) => ({
          id: addr._id ?? String(idx),
          label:
            (addr.label || "Home").charAt(0).toUpperCase() +
            (addr.label || "home").slice(1),
          address:
            addr.fullAddress ||
            [addr.landmark, addr.city, addr.state, addr.pincode]
              .filter(Boolean)
              .join(", ") ||
            "",
          location:
            addr?.location &&
            typeof addr.location.lat === "number" &&
            typeof addr.location.lng === "number" &&
            Number.isFinite(addr.location.lat) &&
            Number.isFinite(addr.location.lng)
              ? { lat: addr.location.lat, lng: addr.location.lng }
              : null,
          placeId: typeof addr?.placeId === "string" ? addr.placeId : null,
          phone: profile?.phone ?? "",
          isCurrent: idx === 0,
        })),
      );
    } catch {
      // If API fails, keep existing in-memory addresses.
    }
  }, []);

  // Hydrate saved addresses from profile when the app opens and whenever the
  // customer logs in or out (so a fixed-location account applies right after OTP login)
  useEffect(() => {
    if (hasValidStoredAuthToken("auth_customer")) {
      refreshAddresses();
    } else {
      // Logged out: drop the per-account settings
      fixedLocationRef.current = null;
      setIsFixedLocation(false);
      remove(FIXED_LOCATION_KEY);
    }
  }, [refreshAddresses, authToken]);

  // On mount: restore from cache if available for fast render, then auto-fetch live location.
  // Skipped while on the Privacy Policy / Support pages; runs once the user
  // moves to any other page.
  useEffect(() => {
    if (autoLocationDoneRef.current || onLocationFreePage) return;
    autoLocationDoneRef.current = true;
    // Fixed-location accounts: use the saved address, never auto-fetch live location
    if (fixedLocationRef.current) {
      updateLocation(fixedLocationRef.current, { persist: true });
      return;
    }
    const parsed = getJSON(STORAGE_KEY, null);
    const addressName = parsed?.address || parsed?.name;
    
    // Set cached location initially for fast render
    if (parsed && addressName) {
      updateLocation(
        {
          name: addressName,
          time: parsed.time || "12-15 mins",
          city: parsed.city || "Indore",
          state: parsed.state || "Madhya Pradesh",
          pincode: parsed.pincode || "452018",
          latitude: parsed.latitude,
          longitude: parsed.longitude,
        },
        { persist: false, updateSavedHome: false },
      );
    } 

    // Always attempt to fetch live location when the app opens
    fetchAndCacheLocation().catch(() => {
      // If location fetch fails and we have no cache, persist the default
      if (!parsed || !addressName) {
        updateLocation(currentLocation, {
          persist: true,
          updateSavedHome: false,
          isFallback: true
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onLocationFreePage]);

  const locationValue = useMemo(() => ({
    currentLocation,
    savedAddresses,
    hasSetLocation,
    updateLocation,
    addAddress,
    refreshAddresses,
    isFetchingLocation,
    locationError,
    refreshLocation: fetchAndCacheLocation,
    isFixedLocation,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [currentLocation, savedAddresses, hasSetLocation, isFetchingLocation, locationError, refreshAddresses, isFixedLocation]);

  return (
    <LocationContext.Provider value={locationValue}>
      {children}
    </LocationContext.Provider>
  );
};

export const useLocation = () => {
  const context = useContext(LocationContext);
  if (context === undefined) {
    throw new Error("useLocation must be used within a LocationProvider");
  }
  return context;
};
