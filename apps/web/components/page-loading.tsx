import { Spinner } from "@/components/ui/spinner";
import { getMessages } from "@/lib/i18n";

/**
 * Says that the next page is on its way: a moving line and a note at the top of the screen. Fades in
 * after a moment, so that a quick page does not flash. Hidden from screen readers, which hear the new
 * page announced, and because it may sit inside a link whose name it must not change.
 */
export function PageLoading() {
  return (
    <span aria-hidden data-page-loading className="page-loading pointer-events-none">
      <span className="page-loading-line fixed inset-x-0 top-0 z-50 h-1 bg-primary" />
      <span className="fixed top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-foreground px-4 py-2 text-base font-bold whitespace-nowrap text-card shadow-lg">
        <Spinner />
        {getMessages().form.loading}
      </span>
    </span>
  );
}
