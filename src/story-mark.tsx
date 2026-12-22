/** A miniature comic page with a ribbon: the reading room's decorative mark. */
export function StoryMark({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 40 46"
      fill="none"
      aria-hidden="true"
    >
      <path d="M7 5h26v35H7z" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M11 10h10v12H11zM25 10h4v12h-4zM11 26h18M11 31h10"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M24 26h6v15l-3-3-3 3V26Z"
        fill="var(--surface)"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M3 10v34h24" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
