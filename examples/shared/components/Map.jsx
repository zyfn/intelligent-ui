(props) => {
  const getResult = useComponentResults();
  const parseCoord = (raw, min, max) => {
    if (raw === null || raw === undefined || raw === "") return undefined;
    const n = typeof raw === "number" ? raw : Number(String(raw).trim());
    return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
  };
  const nonEmpty = (raw) => (typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : undefined);
  const safeUrl = (raw) => {
    const s = nonEmpty(raw);
    if (!s) return undefined;
    if (s.startsWith("/")) return !s.startsWith("//") && !s.startsWith("/\\") ? s : undefined;
    return s.startsWith("https://") || s.startsWith("http://") ? s : undefined;
  };

  const rawMarkers = Array.isArray(props.markers) ? props.markers : [];
  const hydratedMarkers = rawMarkers.map((marker) => {
    if (!marker || typeof marker !== "object" || Array.isArray(marker)) return marker;
    const next = Object.assign({}, marker);
    const id = nonEmpty(marker.id);
    if (!id) return next;
    const hasExplicitCoords =
      parseCoord(marker.lat, -90, 90) !== undefined &&
      parseCoord(marker.lng, -180, 180) !== undefined;
    const env = getResult(id, { optional: hasExplicitCoords });
    if (!env || env.status !== "resolved" || !env.state || typeof env.state !== "object" || Array.isArray(env.state)) {
      return next;
    }
    const s = env.state;
    const stateLat = parseCoord(s.lat ?? s.latitude, -90, 90);
    const stateLng = parseCoord(s.lng ?? s.lon ?? s.longitude, -180, 180);
    if (stateLat !== undefined && stateLng !== undefined) {
      next.lat = stateLat;
      next.lng = stateLng;
    }
    const stateTitle = nonEmpty(s.title) ?? nonEmpty(s.name);
    const stateSubtitle = nonEmpty(s.subtitle) ?? nonEmpty(s.address);
    const stateCrs = nonEmpty(s.crs);
    const rawImg = s.imageUrl ?? s.image;
    const stateImage =
      safeUrl(rawImg) ??
      (rawImg && typeof rawImg === "object" && !Array.isArray(rawImg)
        ? safeUrl(rawImg.src) ?? safeUrl(rawImg.url)
        : undefined);
    const rawAction = s.action && typeof s.action === "object" && !Array.isArray(s.action) ? s.action : null;
    const stateUrl =
      safeUrl(s.bookingUrl) ??
      safeUrl(s.url) ??
      (rawAction ? safeUrl(rawAction.url) : undefined);

    if (!nonEmpty(next.title) && stateTitle) next.title = stateTitle;
    if (!nonEmpty(next.subtitle) && stateSubtitle) next.subtitle = stateSubtitle;
    if (!nonEmpty(next.crs) && stateCrs) next.crs = stateCrs;
    if (!safeUrl(next.imageUrl) && !safeUrl(next.image) && stateImage) next.imageUrl = stateImage;
    if (!safeUrl(next.url) && stateUrl) next.url = stateUrl;
    return next;
  });

  return (
    <map
      markers={hydratedMarkers}
      routes={props.routes}
      center={props.center}
      zoom={props.zoom}
      crs={props.crs}
      onMarkerClick={props.onMarkerClick}
    />
  );
}
