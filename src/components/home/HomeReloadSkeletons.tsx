/** Placeholders shown during reload while catalog API is in flight — reduces layout jump. */

export function FeaturedProductsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-2 px-3 sm:px-4 lg:grid-cols-4 lg:gap-3" aria-hidden>
      {Array.from({ length: 16 }, (_, i) => (
        <div
          key={i}
          className={`overflow-hidden border border-zinc-200/80 bg-white ${i >= 4 ? "hidden lg:block" : ""}`}
        >
          <div className="aspect-[3/4] w-full animate-pulse bg-zinc-200" />
          <div className="space-y-2 border-t border-zinc-100 p-2.5">
            <div className="h-3 w-4/5 animate-pulse rounded bg-zinc-200" />
            <div className="h-4 w-1/3 animate-pulse rounded bg-zinc-200" />
          </div>
        </div>
      ))}
    </div>
  );
}
