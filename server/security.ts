import type { RequestHandler } from "express";

export const permissionsPolicy = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "accelerometer=()",
  "gyroscope=()",
  "magnetometer=()",
  "bluetooth=()",
  "usb=()",
  "serial=()",
  "hid=()",
  "midi=()",
  "payment=()",
  "display-capture=()",
  "clipboard-read=()",
  "local-network-access=()",
  "fullscreen=(self)",
  "screen-wake-lock=(self)",
].join(", ");

export const browserBoundary: RequestHandler = (_req, res, next) => {
  res.set({
    "Permissions-Policy": permissionsPolicy,
    "X-DNS-Prefetch-Control": "off",
    "X-Permitted-Cross-Domain-Policies": "none",
  });
  next();
};
export const sameSiteWrites: RequestHandler = (req, res, next) => {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    next();
    return;
  }
  const origin = req.get("origin");
  const allowed = process.env.PUBLIC_ORIGIN;
  let accepted = req.get("sec-fetch-site") !== "cross-site";
  if (origin) {
    try {
      accepted &&=
        new URL(origin).host === req.get("host") || origin === allowed;
    } catch {
      accepted = false;
    }
  }
  if (!accepted) {
    res
      .status(403)
      .json({ error: "This request must come from the reading room." });
    return;
  }
  if (!req.is("application/json")) {
    res.status(415).json({ error: "Only JSON requests are supported." });
    return;
  }
  next();
};
export function clientError(error: Error & { status?: number }) {
  if (error instanceof SyntaxError && error.status === 400)
    return "Invalid JSON request.";
  if (error.status === 404) return "That page could not be found.";
  if (
    /^(This |The comic |Could not |No |Page |Invalid |Private |Unsupported |Password-|Too many |Choose |Reading |Comic |GetComics )/.test(
      error.message,
    ) &&
    !/[A-Z]:\\|\/app\/|\/home\/|\.cache\//.test(error.message)
  )
    return error.message.slice(0, 400);
  return "The comic source or reader is temporarily unavailable. Please try another copy.";
}
