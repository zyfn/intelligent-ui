(props) => {
  const getResult = useComponentResults();
  const nonEmpty = (raw) => (typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : undefined);
  const safeUrl = (raw) => {
    const s = nonEmpty(raw);
    if (!s) return undefined;
    if (s.startsWith("/")) return !s.startsWith("//") && !s.startsWith("/\\") ? s : undefined;
    return s.startsWith("https://") || s.startsWith("http://") ? s : undefined;
  };

  let src = safeUrl(props.src);
  let alt = nonEmpty(props.alt);
  const id = nonEmpty(props.id);

  if (id) {
    const env = getResult(id);
    if (env.status === "pending") {
      return (
        <loading
          variant="skeleton"
          aspectRatio={typeof props.aspectRatio === "number" && props.aspectRatio > 0 ? props.aspectRatio : 16 / 9}
        />
      );
    }
    if (env.status === "resolved" && env.state && typeof env.state === "object" && !Array.isArray(env.state)) {
      const s = env.state;
      const rawImg = s.imageUrl ?? s.src ?? s.image;
      const hydratedSrc =
        safeUrl(rawImg) ??
        (rawImg && typeof rawImg === "object" && !Array.isArray(rawImg)
          ? safeUrl(rawImg.src) ?? safeUrl(rawImg.url)
          : undefined);
      if (hydratedSrc) src = hydratedSrc;
      if (!alt) alt = nonEmpty(s.alt) ?? nonEmpty(s.title) ?? nonEmpty(s.name);
    } else if (!src) {
      if (props.hideOnFailure) return null;
      if (nonEmpty(props.fallback)) {
        return (
          <image
            src=""
            alt={alt || ""}
            size={props.size}
            aspectRatio={props.aspectRatio}
            fit={props.fit}
            radius={props.radius}
            fallback={props.fallback}
          />
        );
      }
      return null;
    }
  }

  if (!src && !nonEmpty(props.fallback)) return null;

  return (
    <image
      src={src || ""}
      alt={alt || ""}
      size={props.size}
      aspectRatio={props.aspectRatio}
      fit={props.fit}
      radius={props.radius}
      fallback={props.fallback}
      hideOnFailure={props.hideOnFailure}
    />
  );
}
