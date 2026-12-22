import { useState, useEffect, useRef } from "react";
import { browserPageBlob } from "./archive";
import { isNative } from "./native";
import { nativePageSource } from "./native-cache";
type Props = React.ImgHTMLAttributes<HTMLImageElement> & {
  pageURL: string;
  imageRef?: (element: HTMLImageElement | null) => void;
};
export function PageImage({ pageURL, imageRef, loading, ...props }: Props) {
  const nativePage = isNative && pageURL.startsWith("/__offline/");
  const remote = !pageURL.startsWith("/__browser/") && !nativePage;
  const [src, setSrc] = useState<string>();
  const [ratio, setRatio] = useState<number>();
  const ref = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    if (remote) return;
    let cancelled = false;
    let visible = true,
      ownURL: string | undefined;
    const load = () =>
      nativePage
        ? void nativePageSource(pageURL)
            .then((source) => {
              if (!source)
                throw new Error("This page is missing. Resume the download.");
              if (!cancelled) setSrc(source);
            })
            .catch(() => {
              if (!cancelled) ref.current?.dispatchEvent(new Event("error"));
            })
        : void browserPageBlob(pageURL)
            .then((blob) => {
              if (!cancelled && visible && !ownURL) {
                ownURL = URL.createObjectURL(blob);
                setSrc(ownURL);
              }
            })
            .catch(() => {
              if (!cancelled) ref.current?.dispatchEvent(new Event("error"));
            });
    let observer: IntersectionObserver | undefined;
    if (loading === "lazy") {
      observer = new IntersectionObserver(
        (entries) => {
          visible = entries.some((e) => e.isIntersecting);
          if (visible) load();
          else if (ownURL) {
            URL.revokeObjectURL(ownURL);
            ownURL = undefined;
            setSrc(undefined);
          }
        },
        { rootMargin: "1000px" },
      );
      if (ref.current) observer.observe(ref.current);
    } else load();
    return () => {
      cancelled = true;
      observer?.disconnect();
      if (ownURL) URL.revokeObjectURL(ownURL);
    };
  }, [pageURL, remote, loading, nativePage]);
  return (
    <img
      {...props}
      loading={loading}
      ref={(el) => {
        ref.current = el;
        imageRef?.(el);
      }}
      src={remote ? pageURL : src}
      onLoad={(event) => {
        setRatio(
          event.currentTarget.naturalWidth / event.currentTarget.naturalHeight,
        );
        props.onLoad?.(event);
      }}
      style={
        !remote && !src
          ? {
              minHeight: ratio ? undefined : "70vh",
              aspectRatio: ratio ? String(ratio) : "2 / 3",
              ...props.style,
            }
          : props.style
      }
    />
  );
}
