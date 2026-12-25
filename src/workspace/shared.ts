import { toast } from "sonner"
export function report(error: unknown) {
  toast.error(error && typeof error === "object" && "message" in error ? String(error.message) : String(error))
}
