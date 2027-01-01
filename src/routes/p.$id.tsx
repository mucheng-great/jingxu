import { createFileRoute } from "@tanstack/react-router";
import { EditorView } from "@/components/drama/editor-view";

export const Route = createFileRoute("/p/$id")({
  component: function ProjectRoute() {
    const { id } = Route.useParams();
    return <EditorView projectId={id} />;
  },
});
