import { createFileRoute } from "@tanstack/react-router";
import { LibraryView } from "@/components/drama/library-view";

export const Route = createFileRoute("/")({ component: LibraryView });
