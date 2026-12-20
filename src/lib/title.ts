import { useEffect } from "react";

// Name each page in the browser tab and for screen readers, which announce the new
// title after navigation.
export function useDocumentTitle(page: string): void {
  useEffect(() => {
    document.title = page ? `${page} · Project Intel` : "Project Intel";
  }, [page]);
}
