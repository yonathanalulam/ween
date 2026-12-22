import { publicHandler } from "../edge/public-handler";
export const onRequest: PagesFunction = (context) =>
  publicHandler(
    context.request,
    (caches as unknown as { default: Cache }).default,
    () => context.next(),
  );
