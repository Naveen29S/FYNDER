from __future__ import annotations

import httpx
from fastapi import APIRouter, Query

from app.config import get_settings

router = APIRouter(prefix="/api/v1/maps", tags=["maps"])


def _get_api_key() -> str:
    return (get_settings().GOOGLE_MAPS_API_KEY or "").strip()


@router.get("/status")
async def maps_status() -> dict[str, bool]:
    """Report whether Google Maps REST API key is configured on the server."""
    return {"configured": bool(_get_api_key())}


@router.get("/search")
async def search_places(q: str = Query(..., min_length=2, max_length=200)) -> dict:
    """Proxy Google Places Text Search REST API (or Nominatim fallback if key unset)."""
    api_key = _get_api_key()
    if not api_key:
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                resp = await client.get(
                    "https://nominatim.openstreetmap.org/search",
                    params={"format": "jsonv2", "limit": 6, "q": q.strip()},
                    headers={"User-Agent": "FYNDER-App/2.0"},
                )
                resp.raise_for_status()
                rows = resp.json()
            results = []
            for item in rows if isinstance(rows, list) else []:
                lat = item.get("lat")
                lng = item.get("lon")
                if lat is None or lng is None:
                    continue
                display = str(item.get("display_name") or "")
                parts = [p.strip() for p in display.split(",") if p.strip()]
                results.append(
                    {
                        "place_id": str(item.get("place_id") or ""),
                        "name": parts[0] if parts else q.strip(),
                        "address": ", ".join(parts[:3]),
                        "lat": float(lat),
                        "lng": float(lng),
                    }
                )
            return {"configured": True, "results": results}
        except Exception:
            return {"configured": False, "results": []}

    url = "https://maps.googleapis.com/maps/api/place/textsearch/json"
    params = {"query": q.strip(), "key": api_key}
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            payload = resp.json()
    except Exception:
        return {"configured": True, "results": []}

    results = []
    for item in (payload.get("results") or [])[:6]:
        loc = (item.get("geometry") or {}).get("location") or {}
        lat = loc.get("lat")
        lng = loc.get("lng")
        if lat is None or lng is None:
            continue
        results.append(
            {
                "place_id": item.get("place_id") or "",
                "name": item.get("name") or "",
                "address": item.get("formatted_address") or "",
                "lat": float(lat),
                "lng": float(lng),
            }
        )
    return {"configured": True, "results": results}


@router.get("/reverse")
async def reverse_geocode(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lng: float = Query(..., ge=-180.0, le=180.0),
) -> dict:
    """Proxy Google Geocoding REST API to convert coordinates into an address."""
    api_key = _get_api_key()
    fallback = f"Pinned Location ({lat:.4f}, {lng:.4f})"
    if not api_key:
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                resp = await client.get(
                    "https://nominatim.openstreetmap.org/reverse",
                    params={"format": "jsonv2", "lat": lat, "lon": lng},
                    headers={"User-Agent": "FYNDER-App/2.0"},
                )
                resp.raise_for_status()
                data = resp.json()
            display = str(data.get("display_name") or "")
            parts = [p.strip() for p in display.split(",") if p.strip()]
            address = ", ".join(parts[:3]) if parts else fallback
            return {"configured": True, "address": address, "lat": lat, "lng": lng}
        except Exception:
            return {"configured": False, "address": fallback, "lat": lat, "lng": lng}

    url = "https://maps.googleapis.com/maps/api/geocode/json"
    params = {"latlng": f"{lat},{lng}", "key": api_key}
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            payload = resp.json()
    except Exception:
        return {"configured": True, "address": fallback, "lat": lat, "lng": lng}

    first = (payload.get("results") or [None])[0]
    address = (first or {}).get("formatted_address") or fallback
    return {"configured": True, "address": address, "lat": lat, "lng": lng}
