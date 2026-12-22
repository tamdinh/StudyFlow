import { useRouter } from "next/navigation";

/** Goes to the user's first page after signing in, and drops what was rendered for a visitor. */
export function useEnter(path = "/dashboard") {
  const router = useRouter();
  return () => {
    router.push(path);
    router.refresh();
  };
}
